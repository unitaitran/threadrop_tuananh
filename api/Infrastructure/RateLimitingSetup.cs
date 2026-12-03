using System.Globalization;
using System.Net;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace Threadrop.Api.Infrastructure;

public sealed class RateLimitingOptions
{
    public bool Enabled { get; set; } = true;
    public bool TrustForwardedHeaders { get; set; } = true;

    // 1. chat-message: protects LLM/GPU (partitioned per chat {token}, plus broad IP cap)
    public int ChatTokenPermitLimit { get; set; } = 15;
    public int ChatTokenWindowSeconds { get; set; } = 30;
    public int ChatTokenConcurrencyLimit { get; set; } = 1;
    public int ChatIpPermitLimit { get; set; } = 120;
    public int ChatIpWindowSeconds { get; set; } = 60;

    // 2. session-create: protects DB from session flood (POST /api/chat, /api/sales-chat, /api/cart/session)
    public int SessionCreatePermitLimit { get; set; } = 30;
    public int SessionCreateWindowSeconds { get; set; } = 60;

    // 3. checkout-write: protects order creation & exception requests (POST /api/checkout, /api/track/change-request, /api/subscribe)
    public int CheckoutWritePermitLimit { get; set; } = 5;
    public int CheckoutWriteWindowSeconds { get; set; } = 300;

    // 4. order-lookup: prevents brute-force guessing order codes or staff login
    public int OrderLookupPermitLimit { get; set; } = 5;
    public int OrderLookupWindowSeconds { get; set; } = 60;

    // 5. cart-mutation: partitioned per X-Cart-Token (or IP fallback)
    public int CartMutationPermitLimit { get; set; } = 30;
    public int CartMutationWindowSeconds { get; set; } = 60;

    // 6. public-read: broad storefront catalog/quote/events cap per IP
    public int PublicReadPermitLimit { get; set; } = 120;
    public int PublicReadWindowSeconds { get; set; } = 60;
}

public static class RateLimitPolicies
{
    public const string ChatMessage = "chat-message";
    public const string SessionCreate = "session-create";
    public const string CheckoutWrite = "checkout-write";
    public const string OrderLookup = "order-lookup";
    public const string CartMutation = "cart-mutation";
    public const string PublicRead = "public-read";
}

public static class RateLimitingSetup
{
    private static RateLimitingOptions GetOptions(HttpContext http)
    {
        var cfg = http.RequestServices.GetRequiredService<IConfiguration>();
        return cfg.GetSection("RateLimiting").Get<RateLimitingOptions>() ?? new RateLimitingOptions();
    }

    public static IServiceCollection AddThreadropRateLimiting(this IServiceCollection services, IConfiguration _)
    {
        services.Configure<ForwardedHeadersOptions>(fwd =>
        {
            fwd.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
            fwd.ForwardLimit = 2;
            fwd.KnownNetworks.Clear();
            fwd.KnownProxies.Clear();
        });

        services.AddRateLimiter(limiter =>
        {
            limiter.RejectionStatusCode = StatusCodes.Status429TooManyRequests;

            limiter.OnRejected = async (context, ct) =>
            {
                var http = context.HttpContext;
                var opts = GetOptions(http);
                var retryAfterSeconds = 5;
                if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
                {
                    retryAfterSeconds = Math.Max(1, (int)Math.Ceiling(retryAfter.TotalSeconds));
                }

                http.Response.StatusCode = StatusCodes.Status429TooManyRequests;
                http.Response.Headers.RetryAfter = retryAfterSeconds.ToString(CultureInfo.InvariantCulture);

                var log = http.RequestServices.GetService<ILoggerFactory>()?.CreateLogger("Threadrop.RateLimiter");
                log?.LogWarning(
                    "Rate limit exceeded for {CorrelationId} {Method} {Path} (IP={ClientIp}, RetryAfter={RetryAfter}s)",
                    http.Items["CorrelationId"],
                    http.Request.Method,
                    http.Request.Path,
                    ResolveClientIp(http, opts.TrustForwardedHeaders),
                    retryAfterSeconds);

                var pd = new ProblemDetails
                {
                    Status = StatusCodes.Status429TooManyRequests,
                    Title = "RATE_LIMIT_EXCEEDED",
                    Detail = "Too many attempts. Please wait a few seconds and try again.",
                    Instance = http.Request.Path,
                };
                pd.Extensions["retryAfterSeconds"] = retryAfterSeconds;

                await http.Response.WriteAsJsonAsync(pd, pd.GetType(), options: null, contentType: "application/problem+json", ct);
            };

            // 1. chat-message: Per-Chat-Token SlidingWindow limiter (paired with Concurrency + Per-IP in GlobalLimiter)
            limiter.AddPolicy(RateLimitPolicies.ChatMessage, http =>
            {
                var opts = GetOptions(http);
                if (!opts.Enabled) return RateLimitPartition.GetNoLimiter("disabled");
                var ip = ResolveClientIp(http, opts.TrustForwardedHeaders);
                var chatToken = ResolveChatToken(http) ?? $"anon-ip:{ip}";

                return RateLimitPartition.GetSlidingWindowLimiter($"chat-tok:{chatToken}:{opts.ChatTokenPermitLimit}", _ => new SlidingWindowRateLimiterOptions
                {
                    PermitLimit = Math.Max(1, opts.ChatTokenPermitLimit),
                    Window = TimeSpan.FromSeconds(Math.Max(1, opts.ChatTokenWindowSeconds)),
                    SegmentsPerWindow = 3,
                    QueueLimit = 0,
                    AutoReplenishment = true,
                });
            });

            // Global limiter: chains (a) Per-Chat-Token Concurrency=1 and (b) Broad Per-IP SlidingWindow safety net
            limiter.GlobalLimiter = PartitionedRateLimiter.CreateChained(
                PartitionedRateLimiter.Create<HttpContext, string>(http =>
                {
                    var opts = GetOptions(http);
                    if (!opts.Enabled) return RateLimitPartition.GetNoLimiter("disabled");
                    if (IsChatMessageEndpoint(http))
                    {
                        var ip = ResolveClientIp(http, opts.TrustForwardedHeaders);
                        var chatToken = ResolveChatToken(http) ?? $"anon-ip:{ip}";
                        return RateLimitPartition.GetConcurrencyLimiter($"chat-conc:{chatToken}:{opts.ChatTokenConcurrencyLimit}", _ => new ConcurrencyLimiterOptions
                        {
                            PermitLimit = Math.Max(1, opts.ChatTokenConcurrencyLimit),
                            QueueLimit = 0,
                            QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
                        });
                    }
                    return RateLimitPartition.GetNoLimiter("pass-conc");
                }),
                PartitionedRateLimiter.Create<HttpContext, string>(http =>
                {
                    var opts = GetOptions(http);
                    if (!opts.Enabled) return RateLimitPartition.GetNoLimiter("disabled");
                    if (IsChatMessageEndpoint(http))
                    {
                        var ip = ResolveClientIp(http, opts.TrustForwardedHeaders);
                        return RateLimitPartition.GetSlidingWindowLimiter($"chat-ip:{ip}:{opts.ChatIpPermitLimit}", _ => new SlidingWindowRateLimiterOptions
                        {
                            PermitLimit = Math.Max(1, opts.ChatIpPermitLimit),
                            Window = TimeSpan.FromSeconds(Math.Max(1, opts.ChatIpWindowSeconds)),
                            SegmentsPerWindow = 3,
                            QueueLimit = 0,
                            AutoReplenishment = true,
                        });
                    }
                    return RateLimitPartition.GetNoLimiter("pass-ip");
                }));

            // 2. session-create: Per-IP
            limiter.AddPolicy(RateLimitPolicies.SessionCreate, http =>
            {
                var opts = GetOptions(http);
                if (!opts.Enabled) return RateLimitPartition.GetNoLimiter("disabled");
                var ip = ResolveClientIp(http, opts.TrustForwardedHeaders);
                return RateLimitPartition.GetSlidingWindowLimiter($"sess-ip:{ip}:{opts.SessionCreatePermitLimit}", _ => new SlidingWindowRateLimiterOptions
                {
                    PermitLimit = Math.Max(1, opts.SessionCreatePermitLimit),
                    Window = TimeSpan.FromSeconds(Math.Max(1, opts.SessionCreateWindowSeconds)),
                    SegmentsPerWindow = 3,
                    QueueLimit = 0,
                    AutoReplenishment = true,
                });
            });

            // 3. checkout-write: Per X-Cart-Token (if present) or Client IP
            limiter.AddPolicy(RateLimitPolicies.CheckoutWrite, http =>
            {
                var opts = GetOptions(http);
                if (!opts.Enabled) return RateLimitPartition.GetNoLimiter("disabled");
                var ip = ResolveClientIp(http, opts.TrustForwardedHeaders);
                var cartToken = ResolveCartToken(http);
                var key = !string.IsNullOrWhiteSpace(cartToken) ? $"checkout-cart:{cartToken}:{opts.CheckoutWritePermitLimit}" : $"checkout-ip:{ip}:{opts.CheckoutWritePermitLimit}";
                return RateLimitPartition.GetSlidingWindowLimiter(key, _ => new SlidingWindowRateLimiterOptions
                {
                    PermitLimit = Math.Max(1, opts.CheckoutWritePermitLimit),
                    Window = TimeSpan.FromSeconds(Math.Max(1, opts.CheckoutWriteWindowSeconds)),
                    SegmentsPerWindow = 3,
                    QueueLimit = 0,
                    AutoReplenishment = true,
                });
            });

            // 4. order-lookup: Per-IP anti-brute-force
            limiter.AddPolicy(RateLimitPolicies.OrderLookup, http =>
            {
                var opts = GetOptions(http);
                if (!opts.Enabled) return RateLimitPartition.GetNoLimiter("disabled");
                var ip = ResolveClientIp(http, opts.TrustForwardedHeaders);
                return RateLimitPartition.GetSlidingWindowLimiter($"lookup-ip:{ip}:{opts.OrderLookupPermitLimit}", _ => new SlidingWindowRateLimiterOptions
                {
                    PermitLimit = Math.Max(1, opts.OrderLookupPermitLimit),
                    Window = TimeSpan.FromSeconds(Math.Max(1, opts.OrderLookupWindowSeconds)),
                    SegmentsPerWindow = 3,
                    QueueLimit = 0,
                    AutoReplenishment = true,
                });
            });

            // 5. cart-mutation: Per X-Cart-Token or Chat Token (fallback to IP)
            limiter.AddPolicy(RateLimitPolicies.CartMutation, http =>
            {
                var opts = GetOptions(http);
                if (!opts.Enabled) return RateLimitPartition.GetNoLimiter("disabled");
                var cartToken = ResolveCartToken(http) ?? ResolveChatToken(http);
                var key = !string.IsNullOrWhiteSpace(cartToken)
                    ? $"cart-tok:{cartToken}:{opts.CartMutationPermitLimit}"
                    : $"cart-ip:{ResolveClientIp(http, opts.TrustForwardedHeaders)}:{opts.CartMutationPermitLimit}";
                return RateLimitPartition.GetSlidingWindowLimiter(key, _ => new SlidingWindowRateLimiterOptions
                {
                    PermitLimit = Math.Max(1, opts.CartMutationPermitLimit),
                    Window = TimeSpan.FromSeconds(Math.Max(1, opts.CartMutationWindowSeconds)),
                    SegmentsPerWindow = 3,
                    QueueLimit = 0,
                    AutoReplenishment = true,
                });
            });

            // 6. public-read: Per-IP broad cap
            limiter.AddPolicy(RateLimitPolicies.PublicRead, http =>
            {
                var opts = GetOptions(http);
                if (!opts.Enabled) return RateLimitPartition.GetNoLimiter("disabled");
                var ip = ResolveClientIp(http, opts.TrustForwardedHeaders);
                return RateLimitPartition.GetSlidingWindowLimiter($"pub-ip:{ip}:{opts.PublicReadPermitLimit}", _ => new SlidingWindowRateLimiterOptions
                {
                    PermitLimit = Math.Max(1, opts.PublicReadPermitLimit),
                    Window = TimeSpan.FromSeconds(Math.Max(1, opts.PublicReadWindowSeconds)),
                    SegmentsPerWindow = 3,
                    QueueLimit = 0,
                    AutoReplenishment = true,
                });
            });
        });

        return services;
    }

    public static string ResolveClientIp(HttpContext http, bool trustForwarded = true)
    {
        if (trustForwarded)
        {
            var cfIp = http.Request.Headers["CF-Connecting-IP"].FirstOrDefault()?.Trim();
            if (!string.IsNullOrWhiteSpace(cfIp) && IPAddress.TryParse(cfIp, out var parsedCf))
                return parsedCf.ToString();

            var xff = http.Request.Headers["X-Forwarded-For"].FirstOrDefault();
            if (!string.IsNullOrWhiteSpace(xff))
            {
                var first = xff.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).FirstOrDefault();
                if (!string.IsNullOrWhiteSpace(first) && IPAddress.TryParse(first, out var parsedXff))
                    return parsedXff.ToString();
            }
        }

        return http.Connection.RemoteIpAddress?.ToString() ?? "127.0.0.1";
    }

    public static bool IsChatMessageEndpoint(HttpContext http)
    {
        if (!HttpMethods.IsPost(http.Request.Method)) return false;
        var path = http.Request.Path.Value ?? "";
        return (path.StartsWith("/api/chat/", StringComparison.OrdinalIgnoreCase) ||
                path.StartsWith("/api/sales-chat/", StringComparison.OrdinalIgnoreCase)) &&
               (path.EndsWith("/messages", StringComparison.OrdinalIgnoreCase) ||
                path.EndsWith("/size-exchange/lookup", StringComparison.OrdinalIgnoreCase) ||
                path.EndsWith("/support-form", StringComparison.OrdinalIgnoreCase));
    }

    public static string? ResolveChatToken(HttpContext http)
    {
        if (http.Request.RouteValues.TryGetValue("token", out var raw) && raw is not null)
        {
            var tok = raw.ToString()?.Trim();
            if (!string.IsNullOrWhiteSpace(tok) && tok.Length <= 120)
                return tok;
        }
        var path = http.Request.Path.Value;
        if (!string.IsNullOrWhiteSpace(path))
        {
            var segs = path.Split('/', StringSplitOptions.RemoveEmptyEntries);
            if (segs.Length >= 3 && segs[0].Equals("api", StringComparison.OrdinalIgnoreCase) &&
                (segs[1].Equals("chat", StringComparison.OrdinalIgnoreCase) || segs[1].Equals("sales-chat", StringComparison.OrdinalIgnoreCase)))
            {
                var candidate = segs[2].Trim();
                if (!string.IsNullOrWhiteSpace(candidate) && candidate.Length <= 120 && !candidate.Equals("current", StringComparison.OrdinalIgnoreCase))
                    return candidate;
            }
        }
        return null;
    }

    public static string? ResolveCartToken(HttpContext http)
    {
        var tok = http.Request.Headers["X-Cart-Token"].FirstOrDefault()?.Trim();
        return !string.IsNullOrWhiteSpace(tok) && tok.Length <= 120 ? tok : null;
    }
}
