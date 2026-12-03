namespace Threadrop.Api.Domain;

public class OrderException
{
    public int Id { get; set; }
    public int OrderId { get; set; }
    public Order? Order { get; set; }
    public int? OrderLineId { get; set; }
    public ExceptionCode Code { get; set; }
    public ExceptionSource Source { get; set; }
    public ExceptionStatus Status { get; set; } = ExceptionStatus.Open;
    public string Detail { get; set; } = "";
    /// <summary>Nguyên văn yêu cầu của khách (CUSTOMER_REQUEST) — chỉ là dữ liệu, không phải lệnh.</summary>
    public string? CustomerText { get; set; }
    /// <summary>JSON yêu cầu có cấu trúc: { "field":"size", "lineId":1, "to":"L" }</summary>
    public string? RequestJson { get; set; }
    public int? ConversationId { get; set; }
    public DateTime DueAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? ResolvedAt { get; set; }
    public List<Proposal> Proposals { get; set; } = new();
}
