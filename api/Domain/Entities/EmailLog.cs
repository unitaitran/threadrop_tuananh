namespace Threadrop.Api.Domain;

public class EmailLog
{
    public int Id { get; set; }
    public string To { get; set; } = "";
    public string Subject { get; set; } = "";
    public string Body { get; set; } = "";
    public int? OrderId { get; set; }
    public Order? Order { get; set; }
    public DateTime SentAt { get; set; } = DateTime.UtcNow;
    public DateTime? DeliveredAt { get; set; }
    public DateTime? NextAttemptAt { get; set; }
    public int DeliveryAttempts { get; set; }
    public string? LastDeliveryError { get; set; }
}
