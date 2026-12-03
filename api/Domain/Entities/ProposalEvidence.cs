namespace Threadrop.Api.Domain;

/// <summary>Immutable, PII-free evidence captured while generating a proposal.</summary>
public class ProposalEvidence
{
    public long Id { get; set; }
    public int ProposalId { get; set; }
    public Proposal? Proposal { get; set; }
    public string Kind { get; set; } = "validation";
    public string SnapshotJson { get; set; } = "{}";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
