using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;

namespace Threadrop.Api.Repositories;

public interface IAdminContentRepository
{
    Task<List<Banner>> BannersAsync();
    Task<Banner?> BannerAsync(int id);
    Task<int> NextBannerSortAsync();
    void AddBanner(Banner banner);
    void RemoveBanner(Banner banner);
    Task<List<Collection>> CollectionsAsync();
    Task<Collection?> CollectionAsync(int id);
    Task<int> NextCollectionSortAsync();
    Task<bool> SlugExistsAsync(string slug, int id);
    Task<List<int>> ExistingProductIdsAsync(List<int> ids);
    void AddCollection(Collection collection);
    void RemoveCollection(Collection collection);
    Task SaveAsync();
}
public class AdminContentRepository(AppDb db) : IAdminContentRepository
{
    public Task<List<Banner>> BannersAsync() => db.Banners.OrderBy(b => b.Sort).ToListAsync();
    public async Task<Banner?> BannerAsync(int id) => await db.Banners.FindAsync(id);
    public async Task<int> NextBannerSortAsync() => (await db.Banners.MaxAsync(x => (int?)x.Sort) ?? 0) + 1;
    public void AddBanner(Banner banner) => db.Banners.Add(banner);
    public void RemoveBanner(Banner banner) => db.Banners.Remove(banner);
    public Task<List<Collection>> CollectionsAsync() => db.Collections.Include(c => c.Products).OrderBy(c => c.Sort).ToListAsync();
    public Task<Collection?> CollectionAsync(int id) => db.Collections.Include(c => c.Products).FirstOrDefaultAsync(c => c.Id == id);
    public async Task<int> NextCollectionSortAsync() => (await db.Collections.MaxAsync(x => (int?)x.Sort) ?? 0) + 1;
    public Task<bool> SlugExistsAsync(string slug, int id) => db.Collections.AnyAsync(x => x.Slug == slug && x.Id != id);
    public Task<List<int>> ExistingProductIdsAsync(List<int> ids) => db.Products.Where(p => ids.Contains(p.Id)).Select(p => p.Id).ToListAsync();
    public void AddCollection(Collection collection) => db.Collections.Add(collection);
    public void RemoveCollection(Collection collection) => db.Collections.Remove(collection);
    public async Task SaveAsync() => await db.SaveChangesAsync();
}
