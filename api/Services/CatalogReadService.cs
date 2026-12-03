using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;

namespace Threadrop.Api.Services;

/// <summary>Public editorial read model. Preview publication never creates commerce eligibility.</summary>
public class CatalogReadService(AppDb db, VariantEligibility eligibility)
{
    public async Task<object> ReadAsync()
    {
        var collections = await db.Collections.AsNoTracking().Where(c => c.IsVisible).OrderBy(c => c.Sort).ThenBy(c => c.Id).ToListAsync();
        var collectionIds = collections.Select(c => c.Id).ToHashSet();
        var products = await db.Products.AsNoTrackingWithIdentityResolution()
            .Where(p => !p.IsArchived && (p.IsVisible || p.IsPreview && p.Collections.Any(pc => pc.Collection!.IsVisible)) && Threadrop.Api.Domain.CatalogPolicy.Types.Contains(p.Type))
            .Include(p => p.Images).Include(p => p.Collections).Include(p => p.Variants).ThenInclude(v => v.Blank)
            .AsSplitQuery().OrderBy(p => p.Id).ToListAsync();
        var problems = await eligibility.ProblemsAsync(products.Where(p => !p.IsPreview).SelectMany(p => p.Variants));
        var cards = products.Where(p => p.IsPreview || p.Variants.Any(v => problems[v.Id] is null)
            || p.Variants.Any(v => v.Sku.StartsWith("D01-"))).Select(p =>
        {
            var eligible = p.IsPreview ? [] : p.Variants.Where(v => problems[v.Id] is null).ToList();
            var memberships = p.Collections.Where(pc => collectionIds.Contains(pc.CollectionId))
                .OrderBy(pc => collections.FindIndex(c => c.Id == pc.CollectionId)).Select(pc => collections.Single(c => c.Id == pc.CollectionId)).ToList();
            var images = p.Images.OrderBy(i => i.Sort).ToList();
            var displayVariants = p.IsPreview || eligible.Count == 0 ? p.Variants : eligible;
            var colors = displayVariants.Count == 0
                ? images.Where(i => !string.IsNullOrWhiteSpace(i.Color)).Select(i => new { name = i.Color!, hex = i.Color!.Equals("White", StringComparison.OrdinalIgnoreCase) ? "#FFFFFF" : "#0A0A0A" }).DistinctBy(c => c.name).ToList()
                : displayVariants.Select(v => new { name = v.Color, hex = v.ColorHex }).DistinctBy(c => c.name).ToList();
            var firstColorName = colors.FirstOrDefault()?.name;
            var primaryImage = (firstColorName is not null
                ? images.FirstOrDefault(i => string.Equals(i.Color, firstColorName, StringComparison.OrdinalIgnoreCase))?.Url
                : null) ?? images.FirstOrDefault()?.Url ?? "";
            return new
            {
                p.Slug, p.Name, p.Type, p.Description, p.IsNew, p.IsPreview,
                aesthetic = AdminCatalogEndpoints.Slugify(p.Aesthetic ?? ""),
                collection = memberships.FirstOrDefault()?.Slug ?? "",
                collectionSlugs = memberships.Select(c => c.Slug),
                collectionName = memberships.FirstOrDefault()?.Name ?? p.Collection,
                priceFrom = p.IsPreview ? p.PreviewPrice : displayVariants.Select(v => v.Price).DefaultIfEmpty(0).Min(),
                image = primaryImage,
                imagesByColor = images.Where(i => !string.IsNullOrWhiteSpace(i.Color)).DistinctBy(i => i.Color).ToDictionary(i => i.Color!, i => i.Url),
                colors, sizes = (p.IsPreview ? p.Variants : eligible).Select(v => v.Size).Distinct().OrderBy(Sizes.Key),
                sizeOptions = displayVariants.GroupBy(v => v.AgeGroup).OrderBy(g => g.Key).Select(g => new { style = g.Key, sizes = g.Select(v => v.Size).Distinct().OrderBy(Sizes.Key) }),
                bestSeller = false, featured = false,
                commerceSlug = !p.IsPreview ? p.Slug : null,
                orderable = eligible.Count > 0,
            };
        }).ToList();
        return new
        {
            latestCollection = collections.FirstOrDefault()?.Slug ?? "",
            aesthetics = AdminCatalogEndpoints.Aesthetics.Select(name => new { name, slug = AdminCatalogEndpoints.Slugify(name), description = "" }),
            collections = collections.Select(c => new
            {
                c.Slug, c.Name, c.Story,
                aesthetic = cards.FirstOrDefault(p => p.collectionSlugs.Contains(c.Slug))?.aesthetic ?? "",
                accent = c.AccentColor ?? "", image = c.ImageUrl ?? "",
                note = cards.Any(p => p.IsPreview && p.collectionSlugs.Contains(c.Slug)) ? "Preview only — sizes and supplier details not confirmed" : "",
            }),
            products = cards,
        };
    }
}
