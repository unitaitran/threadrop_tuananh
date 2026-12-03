namespace Threadrop.Api.Domain;

/// <summary>Banner hero trang chủ (nhiều banner, bật/tắt, lịch chạy).</summary>
public class Banner
{
    public int Id { get; set; }
    public string Title { get; set; } = "";
    public string Text { get; set; } = "";
    public string Tag { get; set; } = "";
    public string Kicker { get; set; } = "";
    public string? ImageUrl { get; set; }
    public string? MobileImageUrl { get; set; }
    public string CtaText { get; set; } = "Shop now";
    public string CtaLink { get; set; } = "/shop";
    public bool IsActive { get; set; } = true;
    public int Sort { get; set; }
    public DateTime? StartsAt { get; set; }
    public DateTime? EndsAt { get; set; }
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}
