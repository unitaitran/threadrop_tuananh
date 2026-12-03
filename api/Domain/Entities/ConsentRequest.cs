namespace Threadrop.Api.Domain;

/// <summary>One-time customer confirmation for a proposal that changes price or fulfilment.</summary>
public class ConsentRequest
{
    public int Id { get; set; }
    public int ProposalId { get; set; }
    public Proposal? Proposal { get; set; }
    public string Token { get; set; } = Guid.NewGuid().ToString("N");
    public ConsentStatus Status { get; set; } = ConsentStatus.Pending;
    public DateTime ExpiresAt { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? RespondedAt { get; set; }
    public string? RespondedFrom { get; set; }
}
