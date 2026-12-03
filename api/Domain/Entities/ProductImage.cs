namespace Threadrop.Api.Domain;

public class ProductImage
{
    public int Id { get; set; }
    public int ProductId { get; set; }
    public string Url { get; set; } = "";
    public string? Color { get; set; }
    public string Alt { get; set; } = "";
    public int Sort { get; set; }
}
