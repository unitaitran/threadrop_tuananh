using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public interface ISupplierWebhookRepository
{
    Task<Order?> FindOrderAsync(string code);
    Task SaveAsync();
}
public class SupplierWebhookRepository(AppDb db) : ISupplierWebhookRepository
{
    public Task<Order?> FindOrderAsync(string code) => db.Orders.Include(x => x.Exceptions).Include(x => x.Lines).FirstOrDefaultAsync(x => x.Code == code);
    public async Task SaveAsync() => await db.SaveChangesAsync();
}
