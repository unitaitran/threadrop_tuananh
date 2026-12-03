namespace Threadrop.Api.Domain;

public class ChatMessage
{
    public int Id { get; set; }
    public int ConversationId { get; set; }
    public Sender Sender { get; set; }
    public string? SenderName { get; set; }
    public string Body { get; set; } = "";
    public double? Confidence { get; set; }
    public string? Intent { get; set; }
    /// <summary>JSON thẻ yêu cầu đổi (để khách xác nhận).</summary>
    public string? CardJson { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
