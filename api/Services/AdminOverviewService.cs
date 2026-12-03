using Threadrop.Api.Domain;
using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public class AdminOverviewService(IAdminOverviewRepository repository)
{
    public async Task<object> MetaAsync()
    {
        var counts = await repository.CountsAsync(); var suppliers = await repository.SuppliersAsync();
        return new { orders = counts.Orders, exceptions = counts.Exceptions, inbox = counts.Inbox, suppliers = suppliers.Select(s => new { s.Id, s.Name, s.Code, s.IsActive }) };
    }
    public Task<List<AuditLog>> AuditAsync(string? entity, string? entityId, int take) => repository.AuditAsync(entity, entityId, take);
}
