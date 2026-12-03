using System.Security.Claims;
using Threadrop.Api.Domain;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;

namespace Threadrop.Api.Services;

public class AdminContentService(IAdminContentRepository repo, Audit audit, StorageCleanup cleanup)
{
    public Task<List<Banner>> BannersAsync() => repo.BannersAsync();
    public async Task<Banner> CreateBannerAsync(BannerIn r, ClaimsPrincipal u)
    {
        Validate(r); var b = new Banner { Sort = await repo.NextBannerSortAsync() }; Set(b, r);
        repo.AddBanner(b); await repo.SaveAsync(); audit.Log(u.Actor(), "Banner", b.Id, "Tạo banner", null, string.IsNullOrWhiteSpace(b.Title) ? $"Banner #{b.Id}" : b.Title); await repo.SaveAsync(); return b;
    }
    public async Task<Banner> UpdateBannerAsync(int id, BannerIn r, ClaimsPrincipal u)
    {
        Validate(r); var b = await repo.BannerAsync(id) ?? throw AppException.NotFound("Banner");
        var oldUrls = new[] { b.ImageUrl, b.MobileImageUrl };
        var before = Json.Ser(b); Set(b, r); audit.Log(u.Actor(), "Banner", id, "Sửa banner", before, Json.Ser(b)); await repo.SaveAsync();
        var newUrls = new HashSet<string>(new[] { b.ImageUrl, b.MobileImageUrl }.Where(x => !string.IsNullOrWhiteSpace(x))!, StringComparer.OrdinalIgnoreCase);
        await cleanup.DeleteIfUnusedAsync(oldUrls.Where(x => !string.IsNullOrWhiteSpace(x) && !newUrls.Contains(x!)));
        return b;
    }
    public async Task DeleteBannerAsync(int id, ClaimsPrincipal u)
    {
        var b = await repo.BannerAsync(id) ?? throw AppException.NotFound("Banner");
        var oldUrls = new[] { b.ImageUrl, b.MobileImageUrl };
        repo.RemoveBanner(b);
        audit.Log(u.Actor(), "Banner", id, "Xoá banner", string.IsNullOrWhiteSpace(b.Title) ? $"Banner #{b.Id}" : b.Title); await repo.SaveAsync();
        await cleanup.DeleteIfUnusedAsync(oldUrls);
    }
    public async Task ReorderBannersAsync(ReorderIn r)
    {
        var list = await repo.BannersAsync(); for (var i = 0; i < r.Ids.Count; i++) if (list.FirstOrDefault(b => b.Id == r.Ids[i]) is { } b) b.Sort = i; await repo.SaveAsync();
    }
    public async Task<object> CollectionsAsync() => (await repo.CollectionsAsync()).Select(c => new { c.Id, c.Name, c.Slug, c.Description, c.Story, c.AccentColor, c.DropDate, c.ImageUrl, c.IsVisible, c.ShowOnHome, c.Sort, productIds = c.Products.OrderBy(p => p.Sort).Select(p => p.ProductId) }).ToList();
    public async Task<int> CreateCollectionAsync(CollectionIn r, ClaimsPrincipal u)
    {
        var c = new Collection { Sort = await repo.NextCollectionSortAsync() }; await SetCollectionAsync(c, r); repo.AddCollection(c); await repo.SaveAsync();
        audit.Log(u.Actor(), "Collection", c.Id, "Tạo collection", null, c.Name); await repo.SaveAsync(); return c.Id;
    }
    public async Task<int> UpdateCollectionAsync(int id, CollectionIn r, ClaimsPrincipal u)
    {
        var c = await repo.CollectionAsync(id) ?? throw AppException.NotFound("Collection");
        var oldUrl = c.ImageUrl;
        await SetCollectionAsync(c, r);
        audit.Log(u.Actor(), "Collection", id, "Sửa collection", null, new { c.Name, products = c.Products.Count }); await repo.SaveAsync();
        if (!string.IsNullOrWhiteSpace(oldUrl) && !string.Equals(oldUrl, c.ImageUrl, StringComparison.OrdinalIgnoreCase))
            await cleanup.DeleteIfUnusedAsync([oldUrl]);
        return c.Id;
    }
    public async Task DeleteCollectionAsync(int id, ClaimsPrincipal u)
    {
        var c = await repo.CollectionAsync(id) ?? throw AppException.NotFound("Collection");
        var oldUrl = c.ImageUrl;
        repo.RemoveCollection(c);
        audit.Log(u.Actor(), "Collection", id, "Xoá collection", c.Name); await repo.SaveAsync();
        await cleanup.DeleteIfUnusedAsync([oldUrl]);
    }
    public async Task ReorderCollectionsAsync(ReorderIn r)
    {
        var list = await repo.CollectionsAsync(); for (var i = 0; i < r.Ids.Count; i++) if (list.FirstOrDefault(c => c.Id == r.Ids[i]) is { } c) c.Sort = i; await repo.SaveAsync();
    }
    private static void Validate(BannerIn r)
    {
        var v = new Validator().Max("title", r.Title, 120).Max("text", r.Text, 300).Max("ctaText", r.CtaText, 40).Max("ctaLink", r.CtaLink, 300);
        if (r.StartsAt is not null && r.EndsAt is not null && r.EndsAt <= r.StartsAt) v.Add("endsAt", "Ngày kết thúc phải sau ngày bắt đầu");
        if (!string.IsNullOrWhiteSpace(r.CtaLink) && !r.CtaLink.StartsWith('/') && !r.CtaLink.StartsWith("https://")) v.Add("ctaLink", "Link bắt đầu bằng / hoặc https://"); v.ThrowIfInvalid();
    }
    private static void Set(Banner b, BannerIn r)
    {
        b.Title = r.Title?.Trim() ?? ""; b.Text = r.Text?.Trim() ?? ""; b.Tag = r.Tag?.Trim() ?? ""; b.Kicker = r.Kicker?.Trim() ?? "";
        b.ImageUrl = string.IsNullOrWhiteSpace(r.ImageUrl) ? null : r.ImageUrl; b.MobileImageUrl = string.IsNullOrWhiteSpace(r.MobileImageUrl) ? null : r.MobileImageUrl;
        b.CtaText = r.CtaText?.Trim() ?? ""; b.CtaLink = string.IsNullOrWhiteSpace(r.CtaLink) ? "/shop" : r.CtaLink.Trim();
        b.IsActive = r.IsActive; b.StartsAt = r.StartsAt?.ToUniversalTime(); b.EndsAt = r.EndsAt?.ToUniversalTime(); b.UpdatedAt = DateTime.UtcNow;
    }
    private async Task SetCollectionAsync(Collection c, CollectionIn r)
    {
        new Validator().Req("name", r.Name).Max("name", r.Name, 80).Max("description", r.Description, 500).Max("story", r.Story, 4000)
            .Must(string.IsNullOrWhiteSpace(r.AccentColor) || System.Text.RegularExpressions.Regex.IsMatch(r.AccentColor, "^#[0-9A-Fa-f]{6}$"), "accentColor", "Use #RRGGBB.").ThrowIfInvalid();
        c.Story = r.Story?.Trim() ?? ""; c.AccentColor = string.IsNullOrWhiteSpace(r.AccentColor) ? null : r.AccentColor;
        c.DropDate = r.DropDate?.ToUniversalTime();
        var slug = AdminCatalogEndpoints.Slugify(string.IsNullOrWhiteSpace(r.Slug) ? r.Name : r.Slug);
        if (await repo.SlugExistsAsync(slug, c.Id)) throw new AppException(400, "Validation failed", null, new Dictionary<string, string[]> { ["slug"] = ["Slug đã tồn tại"] });
        c.Name = r.Name.Trim(); c.Slug = slug; c.Description = r.Description?.Trim() ?? ""; c.ImageUrl = string.IsNullOrWhiteSpace(r.ImageUrl) ? null : r.ImageUrl; c.IsVisible = r.IsVisible; c.ShowOnHome = r.ShowOnHome;
        if (r.ProductIds is not null)
        {
            var ids = r.ProductIds.Distinct().ToList(); var valid = await repo.ExistingProductIdsAsync(ids);
            c.Products.RemoveAll(pc => !valid.Contains(pc.ProductId));
            foreach (var pid in valid.Where(pid => !c.Products.Any(pc => pc.ProductId == pid))) c.Products.Add(new ProductCollection { ProductId = pid });
            foreach (var pc in c.Products) pc.Sort = ids.IndexOf(pc.ProductId);
        }
    }
}
