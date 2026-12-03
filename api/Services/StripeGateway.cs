using Stripe;
using Threadrop.Api.Infrastructure;

namespace Threadrop.Api.Services;

public class StripeOptions
{
    public string PublishableKey { get; set; } = "";
    public string SecretKey { get; set; } = "";
    public string WebhookSecret { get; set; } = "";
}

public record StripePaymentIntentResult(
    string Id,
    string ClientSecret,
    string Status,
    long AmountReceivedCents,
    string Currency,
    string? CardLast4,
    string? LastErrorMessage,
    Dictionary<string, string> Metadata);

public record StripeRefundResult(
    string Id,
    string Status,
    long AmountCents,
    string? FailureReason,
    string? PaymentIntentId);

public record StripeWebhookEvent(
    string EventId,
    string Type,
    string? ObjectId,
    StripePaymentIntentResult? PaymentIntent,
    StripeRefundResult? Refund);

public interface IStripeGateway
{
    Task<StripePaymentIntentResult> CreatePaymentIntentAsync(
        long amountCents,
        string currency,
        string receiptEmail,
        string attemptKey,
        string idempotencyKey,
        CancellationToken ct = default);

    Task<StripePaymentIntentResult> GetPaymentIntentAsync(string paymentIntentId, CancellationToken ct = default);

    Task<StripeRefundResult> CreateRefundAsync(
        string paymentIntentId,
        long amountCents,
        string? reason,
        string idempotencyKey,
        Dictionary<string, string> metadata,
        CancellationToken ct = default);

    StripeWebhookEvent ParseWebhookEvent(string payload, string signatureHeader);
}

public sealed class StripeGateway(StripeOptions options) : IStripeGateway
{
    private StripeClient CreateClient()
    {
        if (string.IsNullOrWhiteSpace(options.SecretKey))
            throw new AppException(503, "Stripe is not configured", "Missing Stripe:SecretKey in server configuration.");
        return new StripeClient(options.SecretKey.Trim());
    }

    public async Task<StripePaymentIntentResult> CreatePaymentIntentAsync(
        long amountCents,
        string currency,
        string receiptEmail,
        string attemptKey,
        string idempotencyKey,
        CancellationToken ct = default)
    {
        try
        {
            var service = new PaymentIntentService(CreateClient());
            var pi = await service.CreateAsync(new PaymentIntentCreateOptions
            {
                Amount = amountCents,
                Currency = currency,
                AutomaticPaymentMethods = new PaymentIntentAutomaticPaymentMethodsOptions
                {
                    Enabled = true,
                },
                ReceiptEmail = receiptEmail,
                Description = $"Threadrop checkout {attemptKey}",
                Metadata = new Dictionary<string, string>
                {
                    ["attemptKey"] = attemptKey,
                },
            }, new RequestOptions
            {
                IdempotencyKey = idempotencyKey,
            }, ct);
            return MapPaymentIntent(pi);
        }
        catch (StripeException ex)
        {
            throw MapStripeException(ex);
        }
    }

    public async Task<StripePaymentIntentResult> GetPaymentIntentAsync(string paymentIntentId, CancellationToken ct = default)
    {
        try
        {
            var service = new PaymentIntentService(CreateClient());
            var pi = await service.GetAsync(paymentIntentId, new PaymentIntentGetOptions
            {
                Expand = ["latest_charge"],
            }, cancellationToken: ct);
            return MapPaymentIntent(pi);
        }
        catch (StripeException ex)
        {
            throw MapStripeException(ex);
        }
    }

    public async Task<StripeRefundResult> CreateRefundAsync(
        string paymentIntentId,
        long amountCents,
        string? reason,
        string idempotencyKey,
        Dictionary<string, string> metadata,
        CancellationToken ct = default)
    {
        try
        {
            var service = new RefundService(CreateClient());
            var refund = await service.CreateAsync(new RefundCreateOptions
            {
                PaymentIntent = paymentIntentId,
                Amount = amountCents,
                Reason = "requested_by_customer",
                Metadata = metadata,
            }, new RequestOptions
            {
                IdempotencyKey = idempotencyKey,
            }, ct);
            return MapRefund(refund);
        }
        catch (StripeException ex)
        {
            throw MapStripeException(ex);
        }
    }

    public StripeWebhookEvent ParseWebhookEvent(string payload, string signatureHeader)
    {
        if (string.IsNullOrWhiteSpace(options.WebhookSecret))
            throw new AppException(503, "Stripe webhook secret is not configured");
        if (string.IsNullOrWhiteSpace(signatureHeader))
            throw AppException.Bad("Missing Stripe-Signature header");

        Event stripeEvent;
        try
        {
            stripeEvent = EventUtility.ConstructEvent(
                payload,
                signatureHeader,
                options.WebhookSecret.Trim(),
                throwOnApiVersionMismatch: false);
        }
        catch (StripeException ex)
        {
            throw AppException.Bad("Invalid Stripe webhook signature", ex.StripeError?.Message ?? ex.Message);
        }

        StripePaymentIntentResult? pi = null;
        StripeRefundResult? refund = null;
        string? objectId = null;

        if (stripeEvent.Data.Object is PaymentIntent intent)
        {
            pi = MapPaymentIntent(intent);
            objectId = intent.Id;
        }
        else if (stripeEvent.Data.Object is Refund r)
        {
            refund = MapRefund(r);
            objectId = r.Id;
        }
        else if (stripeEvent.Data.Object is Charge charge)
        {
            objectId = charge.Id;
            var latest = charge.Refunds?.Data?.OrderByDescending(x => x.Created).FirstOrDefault();
            if (latest is not null) refund = MapRefund(latest);
        }

        return new StripeWebhookEvent(stripeEvent.Id, stripeEvent.Type, objectId, pi, refund);
    }

    private static StripePaymentIntentResult MapPaymentIntent(PaymentIntent pi)
    {
        var last4 = pi.LatestCharge?.PaymentMethodDetails?.Card?.Last4;
        var err = pi.LastPaymentError?.Message;
        var metadata = pi.Metadata is null
            ? new Dictionary<string, string>()
            : new Dictionary<string, string>(pi.Metadata, StringComparer.OrdinalIgnoreCase);
        return new StripePaymentIntentResult(
            pi.Id,
            pi.ClientSecret ?? "",
            pi.Status ?? "",
            pi.AmountReceived > 0 ? pi.AmountReceived : pi.Amount,
            pi.Currency ?? "usd",
            last4,
            err,
            metadata);
    }

    private static StripeRefundResult MapRefund(Refund r) =>
        new(r.Id, r.Status ?? "", r.Amount, r.FailureReason, r.PaymentIntentId);

    private static AppException MapStripeException(StripeException ex)
    {
        var status = (int)ex.HttpStatusCode;
        var msg = ex.StripeError?.Message ?? ex.Message;
        if (status == 402 || string.Equals(ex.StripeError?.Type, "card_error", StringComparison.OrdinalIgnoreCase))
            return new AppException(402, "Payment declined", msg);
        if (status is >= 400 and < 500)
            return new AppException(400, "Stripe request error", msg);
        return new AppException(502, "Payment provider error", msg);
    }
}
