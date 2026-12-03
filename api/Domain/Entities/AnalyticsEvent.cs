namespace Threadrop.Api.Domain;

public class AnalyticsEvent
{
    public long Id { get; set; }
    public string Type { get; set; } = "";          // view_item | add_to_cart | purchase
    public string? Sku { get; set; }
    public string? ProductSlug { get; set; }
    public decimal? Value { get; set; }
    public string? OrderCode { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}
