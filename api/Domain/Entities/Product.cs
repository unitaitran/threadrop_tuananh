namespace Threadrop.Api.Domain;

public partial class Product
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public string Name { get; set; } = "";
    public string Type { get; set; } = "Tee";       // Tee | Hoodie | Crew
    public string Collection { get; set; } = "";    // Drop 014 · Bred collection
    public string Description { get; set; } = "";
    public string Story { get; set; } = "";         // "About the graphic" heading

    public string? Aesthetic { get; set; }
    public List<string> Tags { get; set; } = new();
    public bool IsNew { get; set; }
    // Previews may have configured variants but are not sellable until explicitly published.
    public bool IsPreview { get; set; }
    public decimal PreviewPrice { get; set; }
    public bool IsVisible { get; set; } = true;
    /// <summary>Archived catalog records remain available to ops and historical orders.</summary>
    public bool IsArchived { get; set; }
    public double Rating { get; set; }
    public int ReviewCount { get; set; }
    public string OptionsJson { get; set; } = "[]";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public List<ProductImage> Images { get; set; } = new();
    public List<Variant> Variants { get; set; } = new();
    public List<Artwork> Artworks { get; set; } = new();
    public List<ProductCollection> Collections { get; set; } = new();
}
