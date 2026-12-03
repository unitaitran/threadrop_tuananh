namespace Threadrop.Api.Domain;

public class CartSession
{
    public int Id { get; set; }
    public string Token { get; set; } = Guid.NewGuid().ToString("N");
    public int? CustomerId { get; set; }
    public string LinesJson { get; set; } = "[]";
    public long Version { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

public class CartConfirmation
{
    public int Id { get; set; }
    public int CartSessionId { get; set; }
    public string Nonce { get; set; } = Guid.NewGuid().ToString("N");
    public int VariantId { get; set; }
    public int Quantity { get; set; }
    public decimal UnitPrice { get; set; }
    public long CartVersion { get; set; }
    public DateTime ExpiresAt { get; set; }
    public DateTime? ConsumedAt { get; set; }
    public string? IdempotencyKey { get; set; }
}
