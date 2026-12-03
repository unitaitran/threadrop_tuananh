namespace Threadrop.Api.Domain;

public class Conversation
{
    public int Id { get; set; }
    public string PublicToken { get; set; } = Guid.NewGuid().ToString("N");
    public int? CustomerId { get; set; }
    public string? CustomerName { get; set; }
    public string? CustomerEmail { get; set; }
    public string? NotificationEmail { get; set; }
    public int? OrderId { get; set; }
    public Order? Order { get; set; }
    public bool OrderVerified { get; set; }
    public string? ProductSlug { get; set; }
    public ConversationStatus Status { get; set; } = ConversationStatus.Bot;
    public string? AssignedTo { get; set; }
    public string? BotSummary { get; set; }
    public string? HandoffReason { get; set; }
    public int UnreadForStaff { get; set; }
    /// <summary>JSON trạng thái hội thoại của bot (intent đang chờ, yêu cầu đổi nháp...).</summary>
    public string StateJson { get; set; } = "{}";
    public string SalesStateJson { get; set; } = "null";
    public string PageContextJson { get; set; } = "{}";
    public string SizeStateJson { get; set; } = "null";
    public string DiscoveryStateJson { get; set; } = "null";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime LastMessageAt { get; set; } = DateTime.UtcNow;
    public List<ChatMessage> Messages { get; set; } = new();
}
