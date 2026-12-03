using Threadrop.Api.Endpoints;
using Threadrop.Api.Repositories;

namespace Threadrop.Api.Services;

public class StorefrontContentService(IStorefrontContentRepository repository)
{
    public async Task<object> GetHomeAsync()
    {
        var banners = await repository.GetActiveBannersAsync(DateTime.UtcNow);
        var cols = await repository.GetHomeCollectionsAsync();

        return new
        {
            banners = banners.Select(b => new { b.Id, b.Title, b.Text, b.Tag, b.Kicker, b.ImageUrl, b.MobileImageUrl, b.CtaText, b.CtaLink }),
            collections = cols.Select(c => new
            {
                c.Id, c.Name, c.Slug, c.Description, c.Story, c.AccentColor, c.DropDate, c.ImageUrl,
                products = c.Products.Where(pc => !pc.Product!.IsArchived && (pc.Product.IsVisible || pc.Product.IsPreview)).OrderBy(pc => pc.Sort).Take(8).Select(pc => Dto.Card(pc.Product!)),
            }).Where(c => c.products.Any()),

        };
    }

    public async Task<object> GetCollectionsAsync() => (await repository.GetVisibleCollectionsAsync())
        .Select(c => new { c.Id, c.Name, c.Slug, c.Description, c.Story, c.AccentColor, c.DropDate, c.ImageUrl, count = c.Products.Count(pc => !pc.Product!.IsArchived && (pc.Product.IsVisible || pc.Product.IsPreview)) }).ToList();
}
