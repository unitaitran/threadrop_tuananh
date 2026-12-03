using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;

namespace Threadrop.Api.Repositories;

public interface IStorefrontContentRepository
{
    Task<List<Banner>> GetActiveBannersAsync(DateTime now);
    Task<List<Collection>> GetHomeCollectionsAsync();
    Task<List<Collection>> GetVisibleCollectionsAsync();
}

public class StorefrontContentRepository(AppDb db) : IStorefrontContentRepository
{
    public Task<List<Banner>> GetActiveBannersAsync(DateTime now) => db.Banners.AsNoTracking()
        .Where(b => b.IsActive && (b.StartsAt == null || b.StartsAt <= now) && (b.EndsAt == null || b.EndsAt > now))
        .OrderBy(b => b.Sort).ToListAsync();

    public Task<List<Collection>> GetHomeCollectionsAsync() => db.Collections.AsNoTracking()
        .Where(c => c.IsVisible && c.ShowOnHome).OrderBy(c => c.Sort)
        .Include(c => c.Products).ThenInclude(pc => pc.Product!).ThenInclude(p => p.Images)
        .Include(c => c.Products).ThenInclude(pc => pc.Product!).ThenInclude(p => p.Variants)
        .AsSplitQuery().ToListAsync();

    public Task<List<Collection>> GetVisibleCollectionsAsync() => db.Collections.AsNoTracking()
        .Where(c => c.IsVisible).OrderBy(c => c.Sort)
        .Include(c => c.Products).ThenInclude(pc => pc.Product).ToListAsync();

}
