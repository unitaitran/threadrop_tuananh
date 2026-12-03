using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public interface IAdminOrderMutationRepository
{
    Task<Order?> FindAsync(int id, bool withLines = false, bool withExceptions = false, bool withDesigns = false);
    Task<OrderLineDesign?> FindDesignAsync(int id, int lineId); Task<List<int>> ApprovableIdsAsync();
    Task<ShopSettings> SettingsAsync(); Task<bool> SupplierActiveAsync(int id); Task<Variant> VariantAsync(int id); Task<Variant?> ReplacementAsync(int id, int productId);
    void Clear(); Task SaveAsync();
}
public class AdminOrderMutationRepository(AppDb db) : IAdminOrderMutationRepository
{
    public Task<Order?> FindAsync(int id, bool withLines = false, bool withExceptions = false, bool withDesigns = false)
    {
        IQueryable<Order> q = db.Orders;
        if (withDesigns) q = q.Include(x => x.Lines).ThenInclude(l => l.Designs); else if (withLines) q = q.Include(x => x.Lines);
        if (withExceptions) q = q.Include(x => x.Exceptions); return q.FirstOrDefaultAsync(x => x.Id == id);
    }
    public Task<OrderLineDesign?> FindDesignAsync(int id, int lineId) => db.LineDesigns.FirstOrDefaultAsync(x => x.Id == id && x.OrderLineId == lineId);
    public Task<List<int>> ApprovableIdsAsync() => db.Orders.Where(o => o.Status == OrderStatus.NeedReview && !o.Exceptions.Any(e => e.Status == ExceptionStatus.Open)).Select(o => o.Id).ToListAsync();
    public Task<ShopSettings> SettingsAsync() => db.Settings.FirstAsync();
    public Task<bool> SupplierActiveAsync(int id) => db.Suppliers.AnyAsync(s => s.Id == id && s.IsActive);
    public Task<Variant> VariantAsync(int id) => db.Variants.FirstAsync(x => x.Id == id);
    public Task<Variant?> ReplacementAsync(int id, int productId) => db.Variants.Include(x => x.Blank).FirstOrDefaultAsync(x => x.Id == id && x.ProductId == productId && x.Printable);
    public void Clear() => db.ChangeTracker.Clear(); public async Task SaveAsync() => await db.SaveChangesAsync();
}
