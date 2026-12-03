namespace Threadrop.Api.Domain;

public class Order
{
    public int Id { get; set; }
    public string Code { get; set; } = "";
    public int? CustomerId { get; set; }
    public string Email { get; set; } = "";
    public string FirstName { get; set; } = "";
    public string LastName { get; set; } = "";
    public string Address1 { get; set; } = "";
    public string City { get; set; } = "";
    public string State { get; set; } = "";
    public string Zip { get; set; } = "";
    public string Country { get; set; } = "US";
    public bool AddressVerified { get; set; }
    public string ShippingMethod { get; set; } = "Standard";
    public decimal Subtotal { get; set; }
    public decimal Discount { get; set; }
    public string? DiscountCode { get; set; }
    public decimal ShippingFee { get; set; }
    public decimal Tax { get; set; }
    public decimal Total { get; set; }
    public OrderStatus Status { get; set; }
    public int? SupplierId { get; set; }
    public Supplier? Supplier { get; set; }
    public string? Carrier { get; set; }
    public string? TrackingNumber { get; set; }
    public string? TrackingUrl { get; set; }
    public DateTime? ShipmentAddedAt { get; set; }
    public string Channel { get; set; } = "web";
    public string? Note { get; set; }
    /// <summary>Ghi chú nội bộ của nhân viên (không hiện cho khách).</summary>
    public string? StaffNote { get; set; }
    public string? PaymentRef { get; set; }
    public string? CardLast4 { get; set; }
    public int? CheckoutAttemptId { get; set; }
    public string? SplitKey { get; set; }
    public long? AmountChargedCents { get; set; }
    public long RefundedCents { get; set; }
    public DateTime PlacedAt { get; set; } = DateTime.UtcNow;
    public DateTime EditableUntil { get; set; }
    public DateTime? SentAt { get; set; }
    public DateTime? ShippedAt { get; set; }
    public DateTime? DeliveredAt { get; set; }
    public List<OrderLine> Lines { get; set; } = new();
    public List<OrderException> Exceptions { get; set; } = new();
    public long Version { get; set; }

    public string CustomerName => $"{FirstName} {LastName}".Trim();
}
