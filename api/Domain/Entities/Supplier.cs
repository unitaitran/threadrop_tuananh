namespace Threadrop.Api.Domain;

public class Supplier
{
    public int Id { get; set; }
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";          // Printful TX
    public string Integration { get; set; } = "File"; // Api | File
    public int ProductionDays { get; set; } = 4;
    public bool IsActive { get; set; } = true;
}
