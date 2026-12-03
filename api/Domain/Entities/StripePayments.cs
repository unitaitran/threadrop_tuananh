namespace Threadrop.Api.Domain;

public enum CheckoutAttemptStatus
{
    Pending,
    Paid,
    Failed,
    Expired
}

public enum StripeEventStatus
{
    Received,
    Processed,
    Failed,
    Ignored
}

public enum PaymentRefundStatus
{
    Requested,
    Pending,
    Succeeded,
    Failed,
    Cancelled
}

public class CheckoutAttempt
{
    public int Id { get; set; }
    public string AttemptKey { get; set; } = Guid.NewGuid().ToString("N");
    public int CartSessionId { get; set; }
    public long CartVersion { get; set; }
    public int? CustomerId { get; set; }
    public string Email { get; set; } = "";
    public long AmountCents { get; set; }
    public string Currency { get; set; } = "usd";
    public string SnapshotJson { get; set; } = "{}";
    public CheckoutAttemptStatus Status { get; set; } = CheckoutAttemptStatus.Pending;
    public string? StripePaymentIntentId { get; set; }
    public string? FailureReason { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime ExpiresAt { get; set; } = DateTime.UtcNow.AddHours(2);
    public DateTime? PaidAt { get; set; }
}

public class StripeEventInbox
{
    public long Id { get; set; }
    public string EventId { get; set; } = "";
    public string Type { get; set; } = "";
    public string? ObjectId { get; set; }
    public StripeEventStatus Status { get; set; } = StripeEventStatus.Received;
    public int Attempts { get; set; }
    public string? LastError { get; set; }
    public DateTime ReceivedAt { get; set; } = DateTime.UtcNow;
    public DateTime? ProcessedAt { get; set; }
}

public class PaymentRefund
{
    public int Id { get; set; }
    public int OrderId { get; set; }
    public Order? Order { get; set; }
    public string StripePaymentIntentId { get; set; } = "";
    public string? StripeRefundId { get; set; }
    public string IdempotencyKey { get; set; } = Guid.NewGuid().ToString("N");
    public long AmountCents { get; set; }
    public string Currency { get; set; } = "usd";
    public PaymentRefundStatus Status { get; set; } = PaymentRefundStatus.Requested;
    public string? Reason { get; set; }
    public string Actor { get; set; } = "";
    public string? FailureReason { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? CompletedAt { get; set; }
}

