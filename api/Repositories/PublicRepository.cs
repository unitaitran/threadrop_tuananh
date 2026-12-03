using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;

namespace Threadrop.Api.Repositories;

public interface IPublicRepository
{
    Task<ShopSettings> GetSettingsAsync();
    Task<List<Variant>> GetVisibleVariantsAsync();
    Task<List<Product>> GetPreviewProductsAsync();
    Task AddEventAsync(AnalyticsEvent item);
    Task SubscribeAsync(string email);
}
public class PublicRepository(AppDb db) : IPublicRepository
{
    public Task<ShopSettings> GetSettingsAsync() => db.Settings.AsNoTracking().FirstAsync();
    public Task<List<Variant>> GetVisibleVariantsAsync() => db.Variants.AsNoTracking().Include(v => v.Product)
        .Where(v => v.Printable && v.Product!.IsVisible && !v.Product.IsArchived).ToListAsync();
    public Task<List<Product>> GetPreviewProductsAsync() => db.Products.AsNoTracking().Where(p => p.IsPreview && !p.IsArchived).ToListAsync();
    public async Task AddEventAsync(AnalyticsEvent item) { db.Events.Add(item); await db.SaveChangesAsync(); }
    public async Task SubscribeAsync(string email)
    {
        if (!await db.Subscribers.AnyAsync(s => s.Email == email)) { db.Subscribers.Add(new Subscriber { Email = email }); await db.SaveChangesAsync(); }
    }
}
