namespace Threadrop.Api.Domain;

public class Artwork
{
    public int Id { get; set; }
    public int ProductId { get; set; }
    public string FileUrl { get; set; } = "";
    public string PrintArea { get; set; } = "Front";
    public int Dpi { get; set; } = 300;
    public int Version { get; set; } = 1;
    public bool IsActive { get; set; } = true;
}
