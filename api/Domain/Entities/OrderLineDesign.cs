namespace Threadrop.Api.Domain;

/// <summary>File in của từng dòng đơn: Front / Back / Label.</summary>
public class OrderLineDesign
{
    public int Id { get; set; }
    public int OrderLineId { get; set; }
    public string Placement { get; set; } = "Front"; // Front | Back | Label
    public string FileUrl { get; set; } = "";
    public string FileName { get; set; } = "";
    public string? StorageKey { get; set; }
    public string ContentType { get; set; } = "";
    public long Size { get; set; }
    public int? Dpi { get; set; }
    public string Source { get; set; } = "Upload"; // Upload | Product
    public string UploadedBy { get; set; } = "";
    public DateTime UploadedAt { get; set; } = DateTime.UtcNow;
}
