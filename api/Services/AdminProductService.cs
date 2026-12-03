using System.Security.Claims;
using System.Text.RegularExpressions;
using Threadrop.Api.Domain;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public partial class AdminProductService(IAdminProductRepository repository, Audit audit, StorageCleanup cleanup)
{
    private static readonly string[] Types = AdminCatalogEndpoints.Types;
    private static readonly string[] Aesthetics = AdminCatalogEndpoints.Aesthetics;
    [GeneratedRegex("^#[0-9A-Fa-f]{6}$")] private static partial Regex HexRe();
    public async Task<object> ListAsync(string? q, string? type, bool? visible) => (await repository.ListAsync(q, type, visible)).Select(p =>
    {
        var collections = p.Collections
            .Select(pc => pc.Collection)
            .OfType<Collection>()
            .OrderBy(c => c.Sort)
            .ThenBy(c => c.Name)
            .Select(c => c.Name)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        if (collections.Count == 0 && !string.IsNullOrWhiteSpace(p.Collection))
            collections.Add(p.Collection);

        return new
        {
            p.Id, p.Slug, p.Name, p.Type, p.Collection, collections, p.Aesthetic, p.Tags, p.IsNew, p.IsVisible, p.IsArchived, p.IsPreview,
            image = p.Images.OrderBy(i => i.Sort).FirstOrDefault()?.Url,
            variants = p.Variants.Count, printable = p.Variants.Count(v => v.Printable),
            priceFrom = p.IsPreview ? p.PreviewPrice : p.Variants.Select(v => v.Price).DefaultIfEmpty(0).Min(), mockColor = p.Variants.FirstOrDefault()?.ColorHex,
        };
    });
    public async Task<object> GetAsync(int id)
    {
        var p = await repository.FindAsync(id) ?? throw AppException.NotFound("Product"); var used = await repository.UsedVariantsAsync(p);
        return new { p.Id, p.Slug, p.Name, p.Type, p.Collection, p.Description, p.Story, p.Aesthetic, p.Tags, p.IsNew, p.IsVisible, p.IsArchived, p.IsPreview, p.PreviewPrice, p.OptionsJson,
            images = p.Images.OrderBy(i => i.Sort).Select(i => new { i.Url, i.Color, i.Alt }),
            variants = p.Variants.OrderBy(v => v.BlankId).ThenBy(v => v.Color).ThenBy(v => v.Id).Select(v => new { v.Id, v.BlankId, v.SupplierId, v.Color, v.ColorHex, v.Size, v.AgeGroup, v.OptionValuesJson, v.ArtworkUrl, v.Sku, v.Price, v.Printable, v.UnavailableReason, inOrders = used.Contains(v.Id) }),
            artworks = p.Artworks.OrderByDescending(a => a.Version).Select(a => new { a.Id, a.FileUrl, a.PrintArea, a.Dpi, a.Version, a.IsActive }), collectionIds = p.Collections.Select(c => c.CollectionId) };
    }
    public async Task<Product> CreateAsync(ProductIn r, ClaimsPrincipal user)
    {
        var p = new Product(); await Apply(p, r); repository.Add(p); await repository.SaveAsync();
        audit.Log(user.Actor(), "Product", p.Id, "Tạo sản phẩm", null, new { p.Name, variants = p.Variants.Count }); await repository.SaveAsync(); return p;
    }
    public async Task<Product> UpdateAsync(int id, ProductIn r, ClaimsPrincipal user)
    {
        var p = await repository.FindAsync(id) ?? throw AppException.NotFound("Product");
        if (p.IsPreview && r.IsVisible) throw AppException.Bad("Cần phát hành Preview", "Lưu thay đổi trước, sau đó dùng nút Phát hành để xác nhận chuyển thành sản phẩm thật.");
        var oldUrls = p.Images.Select(i => i.Url)
            .Concat(p.Artworks.Select(a => a.FileUrl))
            .Concat(p.Variants.Where(v => !string.IsNullOrWhiteSpace(v.ArtworkUrl)).Select(v => v.ArtworkUrl!))
            .ToList();
        var before = new { p.Name, p.IsVisible, variants = p.Variants.Count, images = p.Images.Count };
        await Apply(p, r);
        if (p.IsPreview && p.Variants.Count > 0) p.PreviewPrice = p.Variants.Min(v => v.Price);
        audit.Log(user.Actor(), "Product", p.Id, "Sửa sản phẩm", before, new { p.Name, p.IsVisible, variants = p.Variants.Count, images = p.Images.Count }); await repository.SaveAsync();
        var newUrls = new HashSet<string>(
            p.Images.Select(i => i.Url)
                .Concat(p.Artworks.Select(a => a.FileUrl))
                .Concat(p.Variants.Where(v => !string.IsNullOrWhiteSpace(v.ArtworkUrl)).Select(v => v.ArtworkUrl!)),
            StringComparer.OrdinalIgnoreCase);
        await cleanup.DeleteIfUnusedAsync(oldUrls.Where(u => !newUrls.Contains(u)));
        return p;
    }
    public async Task PublishAsync(int id, ClaimsPrincipal user)
    {
        var p = await repository.FindAsync(id) ?? throw AppException.NotFound("Product");
        if (!p.IsPreview) return;
        if (!Types.Contains(p.Type) || p.IsArchived || string.IsNullOrWhiteSpace(p.Name)
            || p.Images.Count == 0 || p.Variants.Count == 0 || p.Variants.Any(v => v.Price <= 0))
            throw AppException.Bad("Chưa thể phát hành", "Cần tên, ảnh và biến thể có giá hợp lệ.");
        audit.Log(user.Actor(), "Product", id, "Phát hành Preview", new { p.IsPreview, p.IsVisible }, new { IsPreview = false, IsVisible = true });
        p.IsPreview = false; p.IsVisible = true;
        await repository.SaveAsync();
    }
    public async Task SetVisibilityAsync(int id, VisibilityIn r, ClaimsPrincipal user)
    {
        var p = await repository.FindAsync(id) ?? throw AppException.NotFound("Product");
        if (p.IsPreview) throw AppException.Bad("Preview chưa mở bán", "Size và supplier chưa được xác nhận; không thể bật bán preview.");
        audit.Log(user.Actor(), "Product", id, r.IsVisible ? "Hiện sản phẩm" : "Ẩn sản phẩm", p.IsVisible, r.IsVisible);
        if (r.IsVisible && !Types.Contains(p.Type)) throw AppException.Bad("This item is retired from the catalog.");
        p.IsVisible = r.IsVisible; await repository.SaveAsync();
    }
    public async Task DeleteAsync(int id, ClaimsPrincipal user)
    {
        var p = await repository.FindAsync(id) ?? throw AppException.NotFound("Product");
        if ((await repository.UsedVariantsAsync(p)).Count > 0) throw AppException.Conflict("Sản phẩm đã có trong đơn", "Hãy ẩn sản phẩm thay vì xoá.");
        if (p.IsPreview) throw AppException.Bad("Preview chỉ đọc", "Cập nhật preview bằng script import catalog; không tạo variant khi size/supplier còn TBD.");
        var oldUrls = p.Images.Select(i => i.Url)
            .Concat(p.Artworks.Select(a => a.FileUrl))
            .Concat(p.Variants.Where(v => !string.IsNullOrWhiteSpace(v.ArtworkUrl)).Select(v => v.ArtworkUrl!))
            .ToList();
        repository.Remove(p); audit.Log(user.Actor(), "Product", id, "Xoá sản phẩm", p.Name); await repository.SaveAsync();
        await cleanup.DeleteIfUnusedAsync(oldUrls);
    }

    async Task Apply(Product p, ProductIn r)
    {
        var v = new Validator().Req("name", r.Name).Max("name", r.Name, 120).Must(Types.Contains(r.Type), "type", string.Join(" / ", Types))
            .Max("description", r.Description, 4000).Max("story", r.Story, 300);
        if (p.Id == 0 || !string.IsNullOrWhiteSpace(r.Aesthetic))
            v.Must(Aesthetics.Contains(r.Aesthetic), "aesthetic", $"Choose {string.Join(", ", Aesthetics.Take(Aesthetics.Length - 1))} or {Aesthetics[^1]}.");
        if (r.Tags is { Count: > 20 } || r.Tags?.Any(t => string.IsNullOrWhiteSpace(t) || t.Length > 60) == true)
            v.Add("tags", "Use up to 20 tags, each 1–60 characters.");
        foreach (var art in r.Artworks ?? new())
            v.Must(art.PrintArea is "Front" or "Back" or "Label", "artworks", "Use Front, Back or Label.");
        v.ThrowIfInvalid();
        var variants = r.Variants ?? new();
        var blankIds = await repository.BlankIdsAsync();
        var supplierIds = await repository.SupplierIdsAsync();
        foreach (var x in variants.Where(x => x.BlankId is > 0 && !blankIds.Contains(x.BlankId.Value)))
            v.Add("variants", "Phôi đã ngừng bán hoặc không tồn tại. Hãy chọn phôi đang hoạt động.");
        v.ThrowIfInvalid();
        Blank? fallbackBlank = null;
        if (variants.Any(x => x.BlankId is null or <= 0 || !blankIds.Contains(x.BlankId.Value)))
        {
            fallbackBlank = await repository.EnsureDefaultBlankAsync(r.Type);
            if (!blankIds.Contains(fallbackBlank.Id)) blankIds.Add(fallbackBlank.Id);
        }

        string NormOptJson(string? raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "{}";
            var map = Json.De<Dictionary<string, string>?>(raw, null);
            return map is null ? "{}" : Json.Ser(map.Where(kv => !string.IsNullOrWhiteSpace(kv.Key) && !string.IsNullOrWhiteSpace(kv.Value)).ToDictionary(kv => kv.Key.Trim(), kv => kv.Value.Trim()));
        }

        var seenKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        for (var i = 0; i < variants.Count; i++)
        {
            var x = variants[i];
            var optMap = Json.De<Dictionary<string, string>?>(x.OptionValuesJson, null) ?? new();
            var color = string.IsNullOrWhiteSpace(x.Color) ? (optMap.Values.FirstOrDefault() ?? "Mặc định") : x.Color.Trim();
            var size = string.IsNullOrWhiteSpace(x.Size) ? (optMap.Values.Skip(1).FirstOrDefault() ?? "Standard") : x.Size.Trim();
            var hex = string.IsNullOrWhiteSpace(x.ColorHex) ? "#0A0A0A" : x.ColorHex.Trim();
            var hasYouthOpt = optMap.Values.Any(val => val.Equals("Youth", StringComparison.OrdinalIgnoreCase) || val.Equals("Trẻ em", StringComparison.OrdinalIgnoreCase));
            var age = hasYouthOpt ? "Youth" : (x.AgeGroup is "Adult" or "Youth" ? x.AgeGroup : "Adult");
            if (!HexRe().IsMatch(hex)) v.Add($"variants[{i}].colorHex", "Mã màu dạng #RRGGBB");
            if (x.SupplierId is int sid && sid > 0 && !supplierIds.Contains(sid)) v.Add($"variants[{i}].supplierId", "Xưởng in không tồn tại");
            if (x.Price <= 0 || x.Price > 10000) v.Add($"variants[{i}].price", "Giá phải > 0");
            var bid = x.BlankId is > 0 && blankIds.Contains(x.BlankId.Value) ? x.BlankId.Value : (fallbackBlank?.Id ?? 0);
            var key = optMap.Count > 0
                ? $"{bid}|{string.Join('|', optMap.OrderBy(kv => kv.Key, StringComparer.OrdinalIgnoreCase).Select(kv => $"{kv.Key}={kv.Value}"))}"
                : $"{bid}|{color}|{size}|{age}";
            if (!seenKeys.Add(key)) v.Add("variants", $"Trùng biến thể: {color}/{size}");
        }
        if (r.IsVisible && !variants.Any(x => x.Printable)) v.Add("isVisible", "Cần ít nhất 1 biến thể in được để hiện sản phẩm");
        v.ThrowIfInvalid();

        var slug = AdminCatalogEndpoints.Slugify(string.IsNullOrWhiteSpace(r.Slug) ? r.Name : r.Slug);
        if (await repository.SlugExistsAsync(slug, p.Id)) slug += "-" + Guid.NewGuid().ToString("N")[..4];
        p.Name = r.Name.Trim(); p.Slug = slug; p.Type = r.Type; p.Collection = r.Collection?.Trim() ?? ""; p.Description = r.Description?.Trim() ?? "";
        p.Story = r.Story?.Trim() ?? ""; p.Aesthetic = string.IsNullOrWhiteSpace(r.Aesthetic) ? null : r.Aesthetic;
        p.Tags = (r.Tags ?? p.Tags).Select(t => t.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        p.IsNew = r.IsNew; p.IsVisible = r.IsVisible;
        if (r.OptionsJson is not null)
        {
            try { System.Text.Json.JsonDocument.Parse(string.IsNullOrWhiteSpace(r.OptionsJson) ? "[]" : r.OptionsJson); p.OptionsJson = string.IsNullOrWhiteSpace(r.OptionsJson) ? "[]" : r.OptionsJson; }
            catch { p.OptionsJson = "[]"; }
        }

        if (r.CollectionIds is not null)
        {
            if (p.Id > 0) await repository.LoadCollectionsAsync(p);
            var valid = await repository.CollectionIdsAsync(r.CollectionIds);
            p.Collections.RemoveAll(pc => !valid.Contains(pc.CollectionId));
            foreach (var cid in valid.Where(cid => !p.Collections.Any(pc => pc.CollectionId == cid))) p.Collections.Add(new ProductCollection { CollectionId = cid });
        }

        p.Images.Clear();
        var sort = 0;
        foreach (var im in r.Images ?? new()) if (!string.IsNullOrWhiteSpace(im.Url)) p.Images.Add(new ProductImage { Url = im.Url.Trim(), Color = string.IsNullOrWhiteSpace(im.Color) ? null : im.Color, Alt = im.Alt ?? "", Sort = sort++ });

        // Biến thể: upsert theo Id; biến thể đã nằm trong đơn thì không xoá, chỉ tắt "in được"
        var keepIds = variants.Where(x => x.Id is > 0).Select(x => x.Id!.Value).ToHashSet();
        var used = p.Id == 0 ? new List<int>() : await repository.UsedVariantsAsync(p);
        foreach (var old in p.Variants.Where(x => !keepIds.Contains(x.Id)).ToList())
        {
            if (used.Contains(old.Id)) { old.Printable = false; old.UnavailableReason = "Ngừng bán"; }
            else p.Variants.Remove(old);
        }
        var blanks = await repository.BlanksAsync();
        var skus = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var x in variants)
        {
            var e = x.Id is > 0 ? p.Variants.FirstOrDefault(y => y.Id == x.Id) : null;
            if (e is null) { e = new Variant(); p.Variants.Add(e); }
            var optJson = NormOptJson(x.OptionValuesJson);
            var optMap = Json.De<Dictionary<string, string>>(optJson, new());
            var bid = x.BlankId is > 0 && blanks.ContainsKey(x.BlankId.Value) ? x.BlankId.Value : fallbackBlank!.Id;
            e.BlankId = bid;
            e.SupplierId = x.SupplierId is > 0 ? x.SupplierId : null;
            e.OptionValuesJson = optJson;
            e.ArtworkUrl = string.IsNullOrWhiteSpace(x.ArtworkUrl) ? null : x.ArtworkUrl.Trim();
            e.Color = string.IsNullOrWhiteSpace(x.Color) ? (optMap.Values.FirstOrDefault() ?? "Mặc định") : x.Color.Trim();
            e.ColorHex = (string.IsNullOrWhiteSpace(x.ColorHex) ? "#0A0A0A" : x.ColorHex.Trim()).ToUpperInvariant();
            e.Size = string.IsNullOrWhiteSpace(x.Size) ? (optMap.Values.Skip(1).FirstOrDefault() ?? "Standard") : x.Size.Trim();
            var isYouthOpt = optMap.Values.Any(val => val.Equals("Youth", StringComparison.OrdinalIgnoreCase) || val.Equals("Trẻ em", StringComparison.OrdinalIgnoreCase));
            e.AgeGroup = isYouthOpt ? "Youth" : (x.AgeGroup is "Adult" or "Youth" ? x.AgeGroup : "Adult");
            e.Price = x.Price; e.Printable = x.Printable; e.UnavailableReason = x.Printable ? null : x.UnavailableReason;
            var sku = string.IsNullOrWhiteSpace(x.Sku) ? AutoSku(p, blanks[e.BlankId], e) : x.Sku.Trim().ToUpperInvariant();
            if (!skus.Add(sku) || await repository.SkuExistsAsync(sku, e.Id)) sku = sku + "-" + Guid.NewGuid().ToString("N")[..3].ToUpperInvariant();
            e.Sku = sku;
        }

        await repository.EnsureMappingsAsync(
            p,
            p.Variants
                .Where(x => x.Printable && x.SupplierId is int sid && sid > 0)
                .Select(x => (x.SupplierId!.Value, x.BlankId, x.Color, x.Size, blanks[x.BlankId].Code)));

        var keepArt = (r.Artworks ?? new()).Where(a => a.Id is > 0).Select(a => a.Id!.Value).ToHashSet();
        foreach (var old in p.Artworks.Where(a => !keepArt.Contains(a.Id)).ToList()) p.Artworks.Remove(old);
        foreach (var a in r.Artworks ?? new())
        {
            if (string.IsNullOrWhiteSpace(a.FileUrl)) continue;
            var e = a.Id is > 0 ? p.Artworks.FirstOrDefault(y => y.Id == a.Id) : null;
            if (e is null) { e = new Artwork(); p.Artworks.Add(e); }
            e.FileUrl = a.FileUrl.Trim(); e.PrintArea = a.PrintArea; e.Dpi = a.Dpi; e.Version = a.Version; e.IsActive = a.IsActive;
        }
    }

    static string AutoSku(Product p, Blank b, Variant v)
    {
        string Abbr(string s, int n) => new string(s.Where(char.IsLetterOrDigit).Take(n).ToArray()).ToUpperInvariant();
        var kind = b.Kind switch { "Hoodie" => "HOOD", "Crew" => "CREW", _ => "TEE" };
        var name = Abbr(p.Name.Split(' ').FirstOrDefault() ?? p.Name, 4);
        return $"{kind}-{name}-{Abbr(v.Color, 3)}-{v.Size.ToUpperInvariant()}";
    }
}
