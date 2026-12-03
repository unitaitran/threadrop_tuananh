namespace Threadrop.Api.Domain;

/// <summary>Phôi gốc: kiểu, chất liệu, bảng size, ghi chú form.</summary>
public class Blank
{
    public int Id { get; set; }
    public string Code { get; set; } = "";          // BC3001
    public string Name { get; set; } = "";          // Bella+Canvas 3001
    public string Kind { get; set; } = "Tee";       // Tee | Hoodie | Crew
    public bool IsActive { get; set; } = true;
    public string Weight { get; set; } = "";        // 6.1 oz
    public string Material { get; set; } = "";
    public string FitNote { get; set; } = "";
    /// <summary>JSON: { "columns": ["Chest","Length"], "rows": [{ "size":"S", "ageGroup":"Adult", "values":["19″","27″"] }] }</summary>
    public string SizeChartJson { get; set; } = "{}";
    /// <summary>Phôi tương đương (admin duyệt), dùng cho đề xuất đổi phôi. Danh sách Code cách nhau dấu phẩy.</summary>
    public string Equivalents { get; set; } = "";
}
