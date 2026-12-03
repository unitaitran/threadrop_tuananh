using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public interface IAdminProductRepository
{
    Task<List<Product>> ListAsync(string? q, string? type, bool? visible);
    Task<Product?> FindAsync(int id);
    Task<List<int>> UsedVariantsAsync(Product product);
    Task<List<int>> BlankIdsAsync(); Task<Dictionary<int, Blank>> BlanksAsync();
    Task<Blank> EnsureDefaultBlankAsync(string type);
    Task<HashSet<int>> SupplierIdsAsync();
    Task<bool> SlugExistsAsync(string slug, int id); Task<bool> SkuExistsAsync(string sku, int id);
    Task LoadCollectionsAsync(Product product); Task<List<int>> CollectionIdsAsync(List<int> ids);
    Task EnsureMappingsAsync(Product product, IEnumerable<(int SupplierId, int BlankId, string Color, string Size, string BlankCode)> keys);
    void Add(Product product); void Remove(Product product); Task SaveAsync();
}
public class AdminProductRepository(AppDb db) : IAdminProductRepository
{
    public async Task<List<Product>> ListAsync(string? q, string? type, bool? visible)
    {
        var query = db.Products
            .Include(p => p.Images)
            .Include(p => p.Variants)
            .Include(p => p.Collections)
            .ThenInclude(pc => pc.Collection)
            .AsQueryable();
        if (!string.IsNullOrWhiteSpace(q)) { var t = q.ToLower(); query = query.Where(p => p.Name.ToLower().Contains(t) || p.Variants.Any(v => v.Sku.ToLower().Contains(t))); }
        if (!string.IsNullOrWhiteSpace(type)) query = query.Where(p => p.Type == type);
        if (visible is not null) query = query.Where(p => p.IsVisible == visible);
        return await query.OrderByDescending(p => p.CreatedAt).ToListAsync();
    }
    public Task<Product?> FindAsync(int id) => db.Products.Include(x => x.Images).Include(x => x.Variants).Include(x => x.Artworks).Include(x => x.Collections).FirstOrDefaultAsync(x => x.Id == id);
    public Task<List<int>> UsedVariantsAsync(Product product) { var ids = product.Variants.Select(v => v.Id).ToList(); return db.OrderLines.Where(l => ids.Contains(l.VariantId)).Select(l => l.VariantId).Distinct().ToListAsync(); }
    public Task<List<int>> BlankIdsAsync() => db.Blanks.Where(b => b.IsActive).Select(b => b.Id).ToListAsync();
    public Task<Dictionary<int, Blank>> BlanksAsync() => db.Blanks.ToDictionaryAsync(b => b.Id);
    public async Task<Blank> EnsureDefaultBlankAsync(string type)
    {
        var kind = type;
        var existing = await db.Blanks.FirstOrDefaultAsync(b => b.Kind == kind && b.IsActive);
        if (existing is not null) return existing;
        var code = kind switch { "Hoodie" => "STD-HOOD", "Crew" => "STD-CREW", _ => "STD-TEE" };
        var blank = new Blank { Code = code, Name = $"Standard {kind}", Kind = kind, SizeChartJson = "{}" };
        db.Blanks.Add(blank);
        await db.SaveChangesAsync();
        return blank;
    }
    public async Task<HashSet<int>> SupplierIdsAsync() => (await db.Suppliers.Select(s => s.Id).ToListAsync()).ToHashSet();
    public Task<bool> SlugExistsAsync(string slug, int id) => db.Products.AnyAsync(x => x.Slug == slug && x.Id != id);
    public Task<bool> SkuExistsAsync(string sku, int id) => db.Variants.AnyAsync(y => y.Sku == sku && y.Id != id);
    public Task LoadCollectionsAsync(Product product) => db.Entry(product).Collection(x => x.Collections).LoadAsync();
    public Task<List<int>> CollectionIdsAsync(List<int> ids) => db.Collections.Where(c => ids.Contains(c.Id)).Select(c => c.Id).ToListAsync();
    public async Task EnsureMappingsAsync(Product product, IEnumerable<(int SupplierId, int BlankId, string Color, string Size, string BlankCode)> keys)
    {
        var items = keys
            .Where(k => k.SupplierId > 0 && k.BlankId > 0 && !string.IsNullOrWhiteSpace(k.Color) && !string.IsNullOrWhiteSpace(k.Size))
            .Distinct()
            .ToList();
        if (items.Count == 0) return;

        var sids = items.Select(i => i.SupplierId).Distinct().ToList();
        var bids = items.Select(i => i.BlankId).Distinct().ToList();
        var existing = (await db.SupplierMappings
                .Where(m => sids.Contains(m.SupplierId) && bids.Contains(m.BlankId))
                .Select(m => new { m.SupplierId, m.BlankId, m.ProductId, m.Color, m.Size })
                .ToListAsync())
            .Select(m => (m.SupplierId, m.BlankId, m.ProductId, m.Color.ToUpperInvariant(), m.Size.ToUpperInvariant()))
            .ToHashSet();

        foreach (var (sid, bid, color, size, blankCode) in items)
        {
            var pid = product.Id > 0 ? (int?)product.Id : null;
            if (existing.Contains((sid, bid, pid, color.ToUpperInvariant(), size.ToUpperInvariant()))
                || existing.Contains((sid, bid, null, color.ToUpperInvariant(), size.ToUpperInvariant()))) continue;
            db.SupplierMappings.Add(new SupplierMapping
            {
                SupplierId = sid,
                BlankId = bid,
                Product = product,
                Color = color,
                Size = size,
                SupplierVariantId = $"AUTO-{blankCode}-{color.Replace(" ", "").ToUpperInvariant()}-{size.ToUpperInvariant()}",
                SupplierColor = color,
                Cost = 9.80m,
                InStock = true,
            });
        }
    }
    public void Add(Product product) => db.Products.Add(product); public void Remove(Product product) => db.Products.Remove(product);
    public async Task SaveAsync() => await db.SaveChangesAsync();
}
