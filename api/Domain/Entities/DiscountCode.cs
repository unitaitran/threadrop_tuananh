namespace Threadrop.Api.Domain;

public class DiscountCode
{
    public int Id { get; set; }
    public string Code { get; set; } = "";
    public decimal PercentOff { get; set; }
    public decimal AmountOff { get; set; }
    public decimal MinSubtotal { get; set; }
    public bool IsActive { get; set; } = true;
}
