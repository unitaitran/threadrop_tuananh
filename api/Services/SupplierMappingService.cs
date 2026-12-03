using System.Security.Claims;
using System.Text;
using Threadrop.Api.Domain;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public class SupplierMappingService(ISupplierMappingRepository repo, Audit audit)
{
    public async Task<object> SearchAsync(int? supplierId, int? blankId, int? productId, bool? outOfStock, string? q)
    {
        var mappings = await repo.SearchAsync(supplierId, blankId, productId, outOfStock, q);
        var products = await repo.ProductsWithVariantsAsync();
        return mappings.Select(m =>
        {
            var prod = m.Product
                ?? products.FirstOrDefault(p => p.Variants.Any(v => v.BlankId == m.BlankId && string.Equals(v.Color, m.Color, StringComparison.OrdinalIgnoreCase) && string.Equals(v.Size, m.Size, StringComparison.OrdinalIgnoreCase)));
            var variant = prod?.Variants.FirstOrDefault(v => v.BlankId == m.BlankId && string.Equals(v.Color, m.Color, StringComparison.OrdinalIgnoreCase) && string.Equals(v.Size, m.Size, StringComparison.OrdinalIgnoreCase));
            var image = variant is null ? null : prod?.Images
                .Where(i => string.Equals(i.Color, m.Color, StringComparison.OrdinalIgnoreCase))
                .OrderBy(i => i.Sort).ThenBy(i => i.Id).Select(i => i.Url).FirstOrDefault();
            return new
            {
                m.Id,
                m.SupplierId,
                supplier = m.Supplier!.Name,
                m.BlankId,
                blank = m.Blank!.Code,
                productId = prod?.Id ?? m.ProductId,
                productName = prod?.Name ?? m.Blank.Name,
                productSlug = prod?.Slug,
                productType = prod?.Type ?? m.Blank.Kind,
                productCollection = prod?.Collection,
                productImage = image,
                productPrice = variant?.Price,
                productSku = variant?.Sku,
                variantMatched = variant is not null,
                m.Color,
                m.Size,
                m.SupplierVariantId,
                m.SupplierColor,
                m.Cost,
                m.InStock,
                m.RestockAt
            };
        });
    }
    public async Task<int> CreateAsync(MappingIn r, ClaimsPrincipal user)
    {
        Validate(r);
        var blankId = r.BlankId > 0 ? r.BlankId : (r.ProductId is int pid && pid > 0 ? await repo.ResolveBlankForProductAsync(pid, r.Color, r.Size) : 0);
        if (blankId <= 0) throw AppException.Bad("Chưa khớp variant: cần đúng một phôi cho màu/size đã chọn");
        if (await repo.FindKeyAsync(r.SupplierId, blankId, r.Color, r.Size, r.ProductId) is not null) throw AppException.Conflict("Liên kết này đã tồn tại");
        var m = new SupplierMapping(); Set(m, r, blankId); repo.Add(m); await repo.SaveAsync(); audit.Log(user.Actor(), "SupplierMapping", m.Id, "Tạo liên kết sản phẩm", null, Json.Ser(r)); await repo.SaveAsync(); return m.Id;
    }
    public async Task UpdateAsync(int id, MappingIn r, ClaimsPrincipal user)
    {
        Validate(r); var m = await repo.FindAsync(id) ?? throw AppException.NotFound("Mapping");
        var blankId = r.BlankId > 0 ? r.BlankId : m.BlankId;
        var before = new { m.SupplierVariantId, m.SupplierColor, m.Cost, m.InStock }; Set(m, r, blankId);
        audit.Log(user.Actor(), "SupplierMapping", id, "Sửa liên kết sản phẩm", before, new { m.SupplierVariantId, m.SupplierColor, m.Cost, m.InStock }); await repo.SaveAsync();
    }
    public async Task DeleteAsync(int id) { var m = await repo.FindAsync(id) ?? throw AppException.NotFound("Mapping"); repo.Remove(m); await repo.SaveAsync(); }
    public async Task<byte[]> ExportAsync(int? supplierId)
    {
        var list = await repo.ExportAsync(supplierId); var sb = new StringBuilder("supplier_code,blank_code,product_slug,color,size,supplier_variant_id,supplier_color,cost,in_stock\n");
        foreach (var m in list) sb.AppendLine(string.Join(',', new[] { m.Supplier!.Code, m.Blank!.Code, m.Product?.Slug ?? "", m.Color, m.Size, m.SupplierVariantId, m.SupplierColor, m.Cost.ToString("0.00"), m.InStock ? "1" : "0" }.Select(Csv.Esc)));
        return Encoding.UTF8.GetBytes(sb.ToString());
    }
    public async Task<object> ImportAsync(string text, ClaimsPrincipal user)
    {
        var rows = Csv.Parse(text); if (rows.Count < 2) throw AppException.Bad("File CSV rỗng");
        var head = rows[0].Select(h => h.Trim().ToLowerInvariant()).ToList();
        int OptCol(string n) => head.IndexOf(n);
        int Col(string n) => head.IndexOf(n) is var i and >= 0 ? i : throw AppException.Bad($"Thiếu cột {n}");
        int cs = Col("supplier_code"), cb = OptCol("blank_code"), cp = OptCol("product_slug"), cc = Col("color"), cz = Col("size"), cv = Col("supplier_variant_id"), csc = Col("supplier_color"), cco = Col("cost"), cst = Col("in_stock");
        if (cb < 0 && cp < 0) throw AppException.Bad("Cần cột product_slug hoặc blank_code");
        var sups = await repo.SuppliersAsync(); var blanks = await repo.BlanksAsync(); int created = 0, updated = 0; var errors = new List<string>();
        for (var i = 1; i < rows.Count; i++)
        {
            var r = rows[i]; string F(int c) => c >= 0 && c < r.Length ? r[c].Trim().TrimStart('\'') : "";
            if (!sups.TryGetValue(F(cs), out var s)) { errors.Add($"Dòng {i + 1}: xưởng {F(cs)} không tồn tại"); continue; }
            string color = F(cc), size = F(cz);
            if (color.Length == 0 || size.Length == 0 || F(cv).Length == 0) { errors.Add($"Dòng {i + 1}: thiếu màu/size/variant"); continue; }
            if (!decimal.TryParse(F(cco), System.Globalization.NumberStyles.Number, System.Globalization.CultureInfo.InvariantCulture, out var cost) || cost < 0) { errors.Add($"Dòng {i + 1}: giá vốn sai"); continue; }
            int blankId = 0; int? pid = null;
            if (cp >= 0 && !string.IsNullOrWhiteSpace(F(cp)))
            {
                var prod = await repo.FindProductBySlugAsync(F(cp));
                if (prod is null) { errors.Add($"Dòng {i + 1}: sản phẩm {F(cp)} không tồn tại"); continue; }
                pid = prod.Id;
                blankId = await repo.ResolveBlankForProductAsync(prod.Id, color, size);
                if (blankId <= 0) { errors.Add($"Dòng {i + 1}: chưa khớp variant, cần đúng một phôi cho màu/size"); continue; }
            }
            else if (cb >= 0 && blanks.TryGetValue(F(cb), out var b))
            {
                blankId = b.Id;
            }
            else
            {
                errors.Add($"Dòng {i + 1}: sản phẩm {(cp >= 0 ? F(cp) : F(cb))} không tồn tại");
                continue;
            }
            var m = await repo.FindKeyAsync(s.Id, blankId, color, size, pid);
            if (m is null) { m = new SupplierMapping { SupplierId = s.Id, BlankId = blankId, ProductId = pid, Color = color, Size = size }; repo.Add(m); created++; } else updated++;
            m.SupplierVariantId = F(cv); m.SupplierColor = F(csc); m.Cost = cost; m.InStock = F(cst) is "1" or "true" or "yes";
        }
        audit.Log(user.Actor(), "SupplierMapping", "*", "Import CSV", null, new { created, updated, errors = errors.Count }); await repo.SaveAsync(); return new { created, updated, errors };
    }
    private static void Validate(MappingIn r) => new Validator().Req("color", r.Color).Req("size", r.Size).Req("supplierVariantId", r.SupplierVariantId).Range("cost", r.Cost, 0, 10000).ThrowIfInvalid();
    private static void Set(SupplierMapping m, MappingIn r, int blankId)
    {
        m.SupplierId = r.SupplierId; m.BlankId = blankId;
        if (r.ProductId is > 0) m.ProductId = r.ProductId;
        m.Color = r.Color.Trim(); m.Size = r.Size.Trim(); m.SupplierVariantId = r.SupplierVariantId.Trim();
        m.SupplierColor = r.SupplierColor?.Trim() ?? ""; m.Cost = r.Cost; m.InStock = r.InStock; m.RestockAt = r.RestockAt?.ToUniversalTime();
    }
}
