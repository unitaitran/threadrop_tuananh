namespace Threadrop.Api.Domain;

/// <summary>Sản phẩm / phôi + màu + size → mã biến thể tại từng xưởng, giá vốn, tồn kho.</summary>
public class SupplierMapping
{
    public int Id { get; set; }
    public int SupplierId { get; set; }
    public Supplier? Supplier { get; set; }
    public int BlankId { get; set; }
    public Blank? Blank { get; set; }
    public int? ProductId { get; set; }
    public Product? Product { get; set; }
    public string Color { get; set; } = "";
    public string Size { get; set; } = "";
    public string SupplierVariantId { get; set; } = "";
    public string SupplierColor { get; set; } = "";
    public decimal Cost { get; set; }
    public bool InStock { get; set; } = true;
    public DateTime? RestockAt { get; set; }
}
