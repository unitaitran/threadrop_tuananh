namespace Threadrop.Api.Domain;

/// <summary>
/// Danh mục do xưởng công bố (độc lập với <see cref="SupplierMapping"/>): phôi + màu + size → mã biến thể,
/// tên màu và giá vốn tại xưởng. Là nguồn đối chiếu duy nhất để đề xuất tạo map cho SKU_UNMAPPED.
/// </summary>
public class SupplierCatalogItem
{
    public int Id { get; set; }
    public int SupplierId { get; set; }
    public Supplier? Supplier { get; set; }
    public int BlankId { get; set; }
    public string Color { get; set; } = "";
    public string Size { get; set; } = "";
    public string SupplierVariantId { get; set; } = "";
    public string SupplierColor { get; set; } = "";
    public decimal Cost { get; set; }
    public bool InStock { get; set; } = true;
}
