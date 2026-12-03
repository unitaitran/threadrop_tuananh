namespace Threadrop.Api.Domain;

public class Variant
{
    public int Id { get; set; }
    public int ProductId { get; set; }
    public Product? Product { get; set; }
    public int BlankId { get; set; }
    public Blank? Blank { get; set; }
    public int? SupplierId { get; set; }
    public Supplier? Supplier { get; set; }
    public string Color { get; set; } = "";
    public string ColorHex { get; set; } = "#0A0A0A";
    public string Size { get; set; } = "";
    public string AgeGroup { get; set; } = "Adult"; // Adult | Youth
    public string OptionValuesJson { get; set; } = "{}";
    public string? ArtworkUrl { get; set; }
    public string Sku { get; set; } = "";
    public decimal Price { get; set; }
    public bool Printable { get; set; } = true;
    public string? UnavailableReason { get; set; }
}
