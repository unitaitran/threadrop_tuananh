using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public interface ISupplierMappingRepository
{
    Task<List<SupplierMapping>> SearchAsync(int? supplierId, int? blankId, int? productId, bool? outOfStock, string? q);
    Task<List<SupplierMapping>> ExportAsync(int? supplierId); Task<SupplierMapping?> FindAsync(int id);
    Task<SupplierMapping?> FindKeyAsync(int supplierId, int blankId, string color, string size, int? productId = null);
    Task<int> ResolveBlankForProductAsync(int productId, string color, string size);
    Task<Product?> FindProductBySlugAsync(string slug);
    Task<List<Product>> ProductsWithVariantsAsync();
    Task<Dictionary<string, Supplier>> SuppliersAsync(); Task<Dictionary<string, Blank>> BlanksAsync();
    void Add(SupplierMapping mapping); void Remove(SupplierMapping mapping); Task SaveAsync();
}
public class SupplierMappingRepository(AppDb db) : ISupplierMappingRepository
{
    public async Task<List<SupplierMapping>> SearchAsync(int? supplierId, int? blankId, int? productId, bool? outOfStock, string? q)
    {
        var query = db.SupplierMappings
            .Include(m => m.Blank)
            .Include(m => m.Supplier)
            .Include(m => m.Product!).ThenInclude(p => p.Images)
            .Include(m => m.Product!).ThenInclude(p => p.Variants)
            .AsQueryable();
        if (supplierId is not null) query = query.Where(m => m.SupplierId == supplierId);
        if (blankId is not null) query = query.Where(m => m.BlankId == blankId);
        if (productId is not null)
        {
            var prodBlankIds = db.Variants.Where(v => v.ProductId == productId).Select(v => v.BlankId).Distinct();
            query = query.Where(m => m.ProductId == productId || (m.ProductId == null && prodBlankIds.Contains(m.BlankId)));
        }
        if (outOfStock == true) query = query.Where(m => !m.InStock);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var t = q.ToLower();
            query = query.Where(m => m.SupplierVariantId.ToLower().Contains(t)
                || m.Color.ToLower().Contains(t)
                || m.SupplierColor.ToLower().Contains(t)
                || (m.Product != null && m.Product.Name.ToLower().Contains(t)));
        }
        return await query.OrderBy(m => m.SupplierId).ThenBy(m => m.ProductId ?? m.BlankId).ThenBy(m => m.Color).ThenBy(m => m.Id).Take(1000).ToListAsync();
    }
    public Task<List<SupplierMapping>> ExportAsync(int? supplierId) => db.SupplierMappings.Include(m => m.Blank).Include(m => m.Product).Include(m => m.Supplier).Where(m => supplierId == null || m.SupplierId == supplierId).OrderBy(m => m.SupplierId).ThenBy(m => m.BlankId).ToListAsync();
    public async Task<SupplierMapping?> FindAsync(int id) => await db.SupplierMappings.FindAsync(id);
    public async Task<SupplierMapping?> FindKeyAsync(int supplierId, int blankId, string color, string size, int? productId = null) =>
        db.SupplierMappings.Local.FirstOrDefault(x => x.SupplierId == supplierId && x.BlankId == blankId && x.ProductId == productId && string.Equals(x.Color, color, StringComparison.OrdinalIgnoreCase) && string.Equals(x.Size, size, StringComparison.OrdinalIgnoreCase))
        ?? await db.SupplierMappings.FirstOrDefaultAsync(x => x.SupplierId == supplierId && x.BlankId == blankId && x.ProductId == productId && x.Color == color && x.Size == size);
    public async Task<int> ResolveBlankForProductAsync(int productId, string color, string size)
    {
        var colorKey = color.Trim().ToLowerInvariant();
        var sizeKey = size.Trim().ToLowerInvariant();
        var candidates = await db.Variants
            .Where(v => v.ProductId == productId && v.Color.ToLower() == colorKey && v.Size.ToLower() == sizeKey)
            .Select(v => v.BlankId).Distinct().Take(2).ToListAsync();
        return candidates.Count == 1 ? candidates[0] : 0;
    }
    public Task<Product?> FindProductBySlugAsync(string slug) => db.Products.Include(p => p.Variants).FirstOrDefaultAsync(p => p.Slug == slug);
    public Task<List<Product>> ProductsWithVariantsAsync() => db.Products.AsNoTracking().Include(p => p.Images).Include(p => p.Variants).ToListAsync();
    public Task<Dictionary<string, Supplier>> SuppliersAsync() => db.Suppliers.ToDictionaryAsync(s => s.Code, StringComparer.OrdinalIgnoreCase);
    public Task<Dictionary<string, Blank>> BlanksAsync() => db.Blanks.ToDictionaryAsync(b => b.Code, StringComparer.OrdinalIgnoreCase);
    public void Add(SupplierMapping mapping) => db.SupplierMappings.Add(mapping); public void Remove(SupplierMapping mapping) => db.SupplierMappings.Remove(mapping);
    public async Task SaveAsync() => await db.SaveChangesAsync();
}
