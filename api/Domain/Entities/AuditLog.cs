namespace Threadrop.Api.Domain;

public class AuditLog
{
    public long Id { get; set; }
    public string Actor { get; set; } = "";
    public string Entity { get; set; } = "";
    public string EntityId { get; set; } = "";
    public string Action { get; set; } = "";
    public string? Before { get; set; }
    public string? After { get; set; }
    public DateTime At { get; set; } = DateTime.UtcNow;
}
