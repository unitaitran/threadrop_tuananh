namespace Threadrop.Api.Domain;

public class Proposal
{
    public int Id { get; set; }
    public int ExceptionId { get; set; }
    public OrderException? Exception { get; set; }
    public int Rank { get; set; }
    public string Title { get; set; } = "";
    /// <summary>JSON: [{ "field":"blank", "label":"Phôi", "lineId":1, "from":"Gildan 18500", "to":"Independent SS4500", "value":"123" }]</summary>
    public string ChangesJson { get; set; } = "[]";
    public string Reason { get; set; } = "";
    public double Confidence { get; set; }
    public decimal CostDelta { get; set; }
    public decimal PriceDelta { get; set; }
    public bool NeedsCustomerConsent { get; set; }
    public string GroupKey { get; set; } = "";
    public string CustomerMessage { get; set; } = "";
    public ProposalDecision Decision { get; set; } = ProposalDecision.Pending;
    public string? DecidedBy { get; set; }
    public DateTime? DecidedAt { get; set; }
    public string? RejectReason { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public long Version { get; set; }
    public List<ProposalEvidence> Evidence { get; set; } = new();
    public List<ConsentRequest> ConsentRequests { get; set; } = new();
}
