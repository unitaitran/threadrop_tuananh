using Threadrop.Api.Repositories;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.IdentityModel.Tokens;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;

namespace Threadrop.Api.Infrastructure;

/// <summary>Lỗi nghiệp vụ → ProblemDetails.</summary>
public class AppException(int status, string title, string? detail = null, IDictionary<string, string[]>? errors = null) : Exception(title)
{
    public int Status { get; } = status;
    public string Title { get; } = title;
    public string? Detail { get; } = detail;
    public IDictionary<string, string[]>? Errors { get; } = errors;

    public static AppException NotFound(string what) => new(404, $"{what} not found");
    public static AppException Bad(string title, string? detail = null) => new(400, title, detail);
    public static AppException Conflict(string title, string? detail = null) => new(409, title, detail);
}

public class AppExceptionHandler(ILogger<AppExceptionHandler> log) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext ctx, Exception ex, CancellationToken ct)
    {
        ProblemDetails pd;
        if (ex is AppException ae)
        {
            log.LogWarning("Request {CorrelationId} {Path} rejected: {Title} ({Status})",
                ctx.Items["CorrelationId"], ctx.Request.Path, ae.Title, ae.Status);
            pd = ae.Errors is null
                ? new ProblemDetails { Status = ae.Status, Title = ae.Title, Detail = ae.Detail }
                : new ValidationProblemDetails(ae.Errors) { Status = ae.Status, Title = ae.Title, Detail = ae.Detail };
        }
        else if (ex is BadHttpRequestException bre)
        {
            pd = new ProblemDetails { Status = 400, Title = "Invalid request", Detail = bre.Message };
        }
        else
        {
            log.LogError(ex, "Unhandled error");
            pd = new ProblemDetails { Status = 500, Title = "Unexpected error" };
        }
        pd.Instance = ctx.Request.Path;
        ctx.Response.StatusCode = pd.Status ?? 500;
        await ctx.Response.WriteAsJsonAsync(pd, pd.GetType(), options: null, contentType: "application/problem+json", ct);
        return true;
    }
}

/// <summary>Gom lỗi validate rồi ném một lần dưới dạng ValidationProblemDetails.</summary>
public class Validator
{
    private readonly Dictionary<string, List<string>> _e = new();
    public Validator Req(string field, string? v, string? msg = null) { if (string.IsNullOrWhiteSpace(v)) Add(field, msg ?? "Required"); return this; }
    public Validator Max(string field, string? v, int max) { if (v is { } s && s.Length > max) Add(field, $"Max {max} characters"); return this; }
    public Validator Email(string field, string? v)
    {
        if (!string.IsNullOrWhiteSpace(v) && !System.Text.RegularExpressions.Regex.IsMatch(v, @"^[^@\s]+@[^@\s]+\.[^@\s]+$")) Add(field, "Invalid email");
        return this;
    }
    public Validator Range(string field, decimal v, decimal min, decimal max) { if (v < min || v > max) Add(field, $"Must be between {min} and {max}"); return this; }
    public Validator Must(bool ok, string field, string msg) { if (!ok) Add(field, msg); return this; }
    public void Add(string field, string msg) { if (!_e.TryGetValue(field, out var l)) _e[field] = l = new(); l.Add(msg); }
    public void ThrowIfInvalid()
    {
        if (_e.Count > 0) throw new AppException(400, "Validation failed", null, _e.ToDictionary(k => k.Key, v => v.Value.ToArray()));
    }
}

public class JwtOptions
{
    public string Issuer { get; set; } = "threadrop";
    public string Audience { get; set; } = "threadrop";
    public string Key { get; set; } = "";
    public int ExpiresHours { get; set; } = 12;
}

public class JwtService(JwtOptions o)
{
    public string Issue(User u)
    {
        var claims = new[]
        {
            new Claim(ClaimTypes.NameIdentifier, u.Id.ToString()),
            new Claim(ClaimTypes.Email, u.Email),
            new Claim(ClaimTypes.Name, u.Name),
            new Claim(ClaimTypes.Role, u.Role.ToString()),
        };
        var creds = new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(o.Key)), SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(o.Issuer, o.Audience, claims, expires: DateTime.UtcNow.AddHours(o.ExpiresHours), signingCredentials: creds);
        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}

public static class Policies
{
    public const string Staff = "Staff";             // Admin, Listing, Fulfill, Ops, Support
    public const string Catalog = "Catalog";         // Admin, Listing, Ops
    public const string Fulfillment = "Fulfillment"; // Admin, Fulfill, Ops
    public const string OpsOrAdmin = "OpsOrAdmin";   // Admin, Ops
    public const string Admin = "Admin";             // Admin
}

public static class UserExt
{
    public static string Actor(this ClaimsPrincipal u) => u.FindFirstValue(ClaimTypes.Email) ?? "system";
    public static string DisplayName(this ClaimsPrincipal u) => u.FindFirstValue(ClaimTypes.Name) ?? "Staff";
    public static int? UserId(this ClaimsPrincipal u) => int.TryParse(u.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;
    public static bool Is(this ClaimsPrincipal u, Role r) => u.IsInRole(r.ToString());
    public static ClaimsPrincipal? AsCustomer(this ClaimsPrincipal u) =>
        u.Identity?.IsAuthenticated == true && u.Is(Role.Customer) ? u : null;
}

public static class Json
{
    public static readonly JsonSerializerOptions Opts = new(JsonSerializerDefaults.Web);
    public static string Ser<T>(T v) => JsonSerializer.Serialize(v, Opts);
    public static T De<T>(string? s, T fallback)
    {
        if (string.IsNullOrWhiteSpace(s)) return fallback;
        try { return JsonSerializer.Deserialize<T>(s, Opts) ?? fallback; } catch { return fallback; }
    }
}

public class Audit(ILogRepository logs)
{
    /// <summary>Ghi log ai đổi gì, lúc nào, trước/sau. Không SaveChanges — để caller lưu cùng giao dịch.</summary>
    public void Log(string actor, string entity, object id, string action, object? before = null, object? after = null)
    {
        logs.AddAudit(new AuditLog
        {
            Actor = actor, Entity = entity, EntityId = id.ToString() ?? "", Action = action,
            Before = before is null ? null : before as string ?? Json.Ser(before),
            After = after is null ? null : after as string ?? Json.Ser(after),
        });
    }
}

public class SmtpOptions
{
    public string Host { get; set; } = "";
    public int Port { get; set; } = 587;
    public string Username { get; set; } = "";
    public string Password { get; set; } = "";
    public string From { get; set; } = "";
    public bool EnableSsl { get; set; } = true;
    public string SupportInbox { get; set; } = "";
}

public interface IEmailSender { void Queue(string to, string subject, string body, int? orderId = null, Order? order = null); }

/// <summary>Records mail in the same save as the event that produced it.</summary>
public class LogEmailSender(ILogRepository logs, ILogger<LogEmailSender> log, IConfiguration cfg) : IEmailSender
{
    public void Queue(string to, string subject, string body, int? orderId = null, Order? order = null)
    {
        if (!System.Net.Mail.MailAddress.TryCreate(to, out var address)) return;
        logs.AddEmail(new EmailLog
        {
            To = address.Address, Subject = subject, Body = body, OrderId = orderId, Order = order,
            NextAttemptAt = string.IsNullOrWhiteSpace(cfg["Smtp:Host"]) ? null : DateTime.UtcNow,
        });
        log.LogInformation("Email recorded: {Subject}", subject);
    }
}

/// <summary>Đọc file .env đơn giản (KEY=VALUE, bỏ dòng # và dấu nháy). Không ghi đè biến đã có.</summary>
public static class DotEnv
{
    public static void Load(params string[] paths)
    {
        foreach (var path in paths)
        {
            if (!File.Exists(path)) continue;
            foreach (var raw in File.ReadAllLines(path))
            {
                var line = raw.Trim();
                if (line.Length == 0 || line.StartsWith('#')) continue;
                var i = line.IndexOf('=');
                if (i <= 0) continue;
                var key = line[..i].Trim();
                var val = line[(i + 1)..].Trim().Trim('"', '\'');
                if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable(key)) && val.Length > 0)
                    Environment.SetEnvironmentVariable(key, val);
            }
        }
    }
}

public static class Money
{
    public static decimal R(decimal v) => Math.Round(v, 2, MidpointRounding.AwayFromZero);
}

public static class Sizes
{
    static readonly string[] Order = ["YXS", "YS", "YM", "YL", "YXL", "XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL"];
    /// <summary>Khoá sắp xếp size: Youth → Adult, giày theo số.</summary>
    public static double Key(string s)
    {
        var i = Array.IndexOf(Order, s.ToUpperInvariant());
        if (i >= 0) return i;
        return 100 + (double.TryParse(s, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out var d) ? d : 0);
    }
}
