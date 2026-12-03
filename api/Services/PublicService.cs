using Threadrop.Api.Domain;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;

namespace Threadrop.Api.Services;

public class PublicService(IPublicRepository repository, StripeOptions stripe)
{
    public async Task<object> GetSettingsAsync()
    {
        var s = await repository.GetSettingsAsync();
        return new { s.ShopName, s.LogoUrl, s.ContactEmail, s.ContactPhone, s.Address, s.Instagram, s.TikTok, s.AnnouncementText,
            s.HeroTag, s.HeroKicker, s.HeroTitle, s.HeroText, s.HeroImageUrl, s.HeroCta, s.EditorialImageUrl, s.EditorialLabel, s.EditorialTitle,
            s.FreeShippingThreshold, s.EditWindowMinutes, s.ChatEnabled, stripePublishableKey = stripe.PublishableKey ?? "", statusLabels = Json.De(s.StatusLabelsJson, new Dictionary<string, string>()) };
    }
    public async Task<object> GetFiltersAsync()
    {
        var vs = await repository.GetVisibleVariantsAsync();
        var previews = await repository.GetPreviewProductsAsync();
        var products = vs.Select(v => v.Product!).Concat(previews).DistinctBy(p => p.Id).ToList();

        return new { types = products.Select(p => p.Type).Distinct(StringComparer.OrdinalIgnoreCase).OrderBy(x => x),
            colors = vs.GroupBy(v => v.Color.Trim(), StringComparer.OrdinalIgnoreCase).Select(x => new { name = x.First().Color.Trim(), hex = x.First().ColorHex }).OrderBy(x => x.name),
            sizes = vs.Select(v => v.Size.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).OrderBy(Sizes.Key),
            aesthetics = products.Select(p => p.Aesthetic).Where(a => a != null).Distinct().OrderBy(a => a),
            tags = products.SelectMany(p => p.Tags).Distinct(StringComparer.OrdinalIgnoreCase).OrderBy(t => t) };
    }
    public async Task AddEventAsync(EventIn e)
    {
        if (e.Type is not ("view_item" or "add_to_cart" or "begin_checkout")) throw AppException.Bad("Unknown event type");
        await repository.AddEventAsync(new AnalyticsEvent { Type = e.Type, Sku = e.Sku, ProductSlug = e.ProductSlug, Value = e.Value });
    }
    public async Task SubscribeAsync(SubscribeIn r)
    {
        new Validator().Req("email", r.Email).Email("email", r.Email).ThrowIfInvalid();
        await repository.SubscribeAsync(r.Email.Trim().ToLower());
    }
}
