namespace Threadrop.Api.Domain;

/// <summary>Một bản ghi duy nhất (Id = 1) chứa cấu hình shop.</summary>
public class ShopSettings
{
    public int Id { get; set; } = 1;
    public string ShopName { get; set; } = "Threadrop";
    public string? LogoUrl { get; set; }
    public string ContactEmail { get; set; } = "help@threadrop.local";
    public string ContactPhone { get; set; } = "";
    public string Address { get; set; } = "";
    public string Instagram { get; set; } = "";
    public string TikTok { get; set; } = "";
    public string AnnouncementText { get; set; } = "Free US shipping over $75 · Printed to order in 3–5 days";
    public string HeroTag { get; set; } = "New drop";
    public string HeroKicker { get; set; } = "DROP 014 · NOV 14";
    public string HeroTitle { get; set; } = "concrete season,\nprinted on demand.";
    public string HeroText { get; set; } = "";
    public string? HeroImageUrl { get; set; }
    public string HeroCta { get; set; } = "Shop the drop";
    public string? EditorialImageUrl { get; set; }
    public string EditorialLabel { get; set; } = "Journal 07";
    public string EditorialTitle { get; set; } = "";
    public decimal FreeShippingThreshold { get; set; } = 75m;
    public decimal StandardShippingFee { get; set; } = 6m;
    public decimal ExpressShippingFee { get; set; } = 12m;
    public int StandardDaysMin { get; set; } = 7;
    public int StandardDaysMax { get; set; } = 11;
    public int ExpressDaysMin { get; set; } = 5;
    public int ExpressDaysMax { get; set; } = 6;
    public decimal TaxRate { get; set; } = 0.075m;
    /// <summary>JSON { "OH": 0.075, "CA": 0.0725 } — ghi đè thuế theo bang.</summary>
    public string StateTaxJson { get; set; } = "{}";
    public int EditWindowMinutes { get; set; } = 120;
    public int LateAfterDays { get; set; } = 5;
    public bool ChatEnabled { get; set; } = true;
    /// <summary>JSON nhãn trạng thái hiển thị cho khách: { "NeedReview": "In review", ... }</summary>
    public string StatusLabelsJson { get; set; } = "{}";
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}
