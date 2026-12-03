using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public interface ILifecycleRepository
{
    Task<List<Order>> DueOrdersAsync(DateTime now, CancellationToken cancellationToken);
    Task SaveAsync(CancellationToken cancellationToken);
}
public class LifecycleRepository(AppDb db) : ILifecycleRepository
{
    public Task<List<Order>> DueOrdersAsync(DateTime now, CancellationToken ct) => db.Orders
        .Include(o => o.Lines)
        .Include(o => o.Exceptions)
        .Where(o => o.Status == OrderStatus.NeedReview && o.EditableUntil <= now && !o.Exceptions.Any(e => e.Status == ExceptionStatus.Open))
        .ToListAsync(ct);
    public async Task SaveAsync(CancellationToken ct) => await db.SaveChangesAsync(ct);
}
