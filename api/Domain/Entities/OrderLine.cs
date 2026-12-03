namespace Threadrop.Api.Domain;

public class OrderLine
{
    public int Id { get; set; }
    public int OrderId { get; set; }
    public int VariantId { get; set; }
    public Variant? Variant { get; set; }
    public string ProductName { get; set; } = "";
    public string Sku { get; set; } = "";
    /// <summary>Phôi sản xuất thực tế (mặc định = phôi của biến thể; đổi khi duyệt đề xuất đổi phôi tương đương).</summary>
    public int BlankId { get; set; }
    public string BlankName { get; set; } = "";
    public int? SupplierId { get; set; }
    public string? SupplierName { get; set; }
    public string Color { get; set; } = "";
    public string Size { get; set; } = "";
    public int Qty { get; set; }
    public decimal UnitPrice { get; set; }
    public List<OrderLineDesign> Designs { get; set; } = new();
}
