using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public interface IOrderTrackingRepository
{
    Task<Order?> FindOrderAsync(string code);
    Task<Variant> FindVariantAsync(int id);
    Task<Variant> FindVariantWithProductAsync(int id);
    Task<bool> HasChangeOptionAsync(Variant current, string field, string? value);
    Task<List<Variant>> SiblingsAsync(Variant current);
    Task<ShopSettings> SettingsAsync();
    Task<ConsentRequest?> ConsentByTokenAsync(string token);
    Task SaveAsync();
}
public class OrderTrackingRepository(AppDb db) : IOrderTrackingRepository
{
    public Task<Order?> FindOrderAsync(string code) => db.Orders.Include(x => x.Lines).Include(x => x.Exceptions).FirstOrDefaultAsync(x => x.Code == code);
    public Task<Variant> FindVariantAsync(int id) => db.Variants.FirstAsync(x => x.Id == id);
    public Task<Variant> FindVariantWithProductAsync(int id) => db.Variants.Include(v => v.Product).ThenInclude(p => p!.Images).FirstAsync(v => v.Id == id);
    public Task<bool> HasChangeOptionAsync(Variant cur, string field, string? value) => db.Variants.AnyAsync(x => x.ProductId == cur.ProductId && x.BlankId == cur.BlankId && x.AgeGroup == cur.AgeGroup && x.Printable && (field == "size" ? x.Size == value && x.Color == cur.Color : x.Color == value && x.Size == cur.Size));
    public Task<List<Variant>> SiblingsAsync(Variant cur) => db.Variants.Where(v => v.ProductId == cur.ProductId && v.BlankId == cur.BlankId && v.Printable).ToListAsync();
    public Task<ShopSettings> SettingsAsync() => db.Settings.FirstAsync();
    public Task<ConsentRequest?> ConsentByTokenAsync(string token) => db.ConsentRequests
        .Include(c => c.Proposal!).ThenInclude(p => p.Exception!).ThenInclude(e => e.Order)
        .FirstOrDefaultAsync(c => c.Token == token);
    public async Task SaveAsync() => await db.SaveChangesAsync();
}
