using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;

namespace Threadrop.Api.Repositories;

public record ProductFilter(string? Collection, string? Type, string? Color, string? Size, string? Age, string? Aesthetic, string? Query, bool? IsNew);
public interface IProductRepository
{
    Task<List<Product>> SearchAsync(ProductFilter filter);
    Task<Product?> FindVisibleAsync(string slug);
}
public class ProductRepository(AppDb db) : IProductRepository
{
    public async Task<List<Product>> SearchAsync(ProductFilter f)
    {
        var query = db.Products.AsNoTracking().Include(p => p.Images).Include(p => p.Variants).ThenInclude(v => v.Blank).Where(p => p.IsVisible && !p.IsArchived);
        if (!string.IsNullOrWhiteSpace(f.Collection)) query = query.Where(p => p.Collections.Any(c => c.Collection!.Slug == f.Collection && c.Collection.IsVisible));
        if (!string.IsNullOrWhiteSpace(f.Type)) query = query.Where(p => p.Type == f.Type);
        if (f.IsNew == true) query = query.Where(p => p.IsNew);
        if (!string.IsNullOrWhiteSpace(f.Color)) query = query.Where(p => p.Variants.Any(v => v.Printable && v.Color == f.Color));
        if (!string.IsNullOrWhiteSpace(f.Size)) query = query.Where(p => p.Variants.Any(v => v.Printable && v.Size == f.Size));
        if (!string.IsNullOrWhiteSpace(f.Age)) query = query.Where(p => p.Variants.Any(v => v.Printable && v.AgeGroup == f.Age));
        if (!string.IsNullOrWhiteSpace(f.Aesthetic)) query = query.Where(p => p.Aesthetic == f.Aesthetic);
        if (!string.IsNullOrWhiteSpace(f.Query)) { var t = f.Query.Trim().ToLower(); query = query.Where(p => p.Name.ToLower().Contains(t) || p.Collection.ToLower().Contains(t) || p.Aesthetic != null && p.Aesthetic.ToLower().Contains(t)); }
        return await query.ToListAsync();
    }
    public Task<Product?> FindVisibleAsync(string slug) => db.Products.AsNoTrackingWithIdentityResolution().Include(x => x.Images).Include(x => x.Variants).ThenInclude(v => v.Blank)
        .FirstOrDefaultAsync(x => x.Slug == slug && x.IsVisible && !x.IsArchived);
}
