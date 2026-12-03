namespace Threadrop.Api.Domain;

/// <summary>Collection hiển thị trên storefront (thủ công: chọn sản phẩm).</summary>
public class Collection
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Slug { get; set; } = "";
    public string Description { get; set; } = "";
    public string Story { get; set; } = "";
    public string? AccentColor { get; set; }
    public DateTime? DropDate { get; set; }
    public string? ImageUrl { get; set; }
    public bool IsVisible { get; set; } = true;
    public bool ShowOnHome { get; set; }
    public int Sort { get; set; }
    public List<ProductCollection> Products { get; set; } = new();
}
