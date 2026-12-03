using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public record AdminCounts(int Orders, int Exceptions, int Inbox);
public interface IAdminOverviewRepository
{
    Task<AdminCounts> CountsAsync(); Task<List<Supplier>> SuppliersAsync();
    Task<List<AuditLog>> AuditAsync(string? entity, string? entityId, int take);
}
public class AdminOverviewRepository(AppDb db) : IAdminOverviewRepository
{
    public async Task<AdminCounts> CountsAsync() => new(await db.Orders.CountAsync(), await db.Exceptions.CountAsync(e => e.Status == ExceptionStatus.Open), await db.Conversations.CountAsync(c => c.Status == ConversationStatus.NeedsHuman));
    public Task<List<Supplier>> SuppliersAsync() => db.Suppliers.OrderBy(s => s.Id).ToListAsync();
    public Task<List<AuditLog>> AuditAsync(string? entity, string? entityId, int take)
    {
        var q = db.AuditLogs.AsQueryable();
        if (!string.IsNullOrWhiteSpace(entity)) q = q.Where(a => a.Entity == entity);
        if (!string.IsNullOrWhiteSpace(entityId)) q = q.Where(a => a.EntityId == entityId);
        return q.OrderByDescending(a => a.At).Take(Math.Clamp(take, 1, 500)).ToListAsync();
    }
}
