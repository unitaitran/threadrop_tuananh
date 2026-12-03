using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;

namespace Threadrop.Api.Endpoints;

public record LoginIn(string Email, string Password);
public record RegisterIn(string Email, string Password, string Name);
public record TrackIn(string Code, string Email);
public record ChangeRequestIn(string Code, string Email, string Field, int? LineId, string? To, AddressInput? Address, string? Note);
public record RespondConsentIn(bool Approved, string? Source = null);
public record EventIn(string Type, string? Sku, string? ProductSlug, decimal? Value);
public record SubscribeIn(string Email);

public static class Dto
{
    public static object User(User u) => new { u.Id, u.Email, u.Name, role = u.Role.ToString() };

    public static string Subtitle(Product p)
    {
        var colors = p.Variants.Where(v => v.Printable).Select(v => v.Color).Distinct().ToList();
        var ages = p.Variants.Select(v => v.AgeGroup).Distinct().OrderBy(a => a).ToList();

        var c = colors.Count == 1 ? colors[0] : $"{colors.Count} colors";
        return $"{c} · {(ages.Count > 1 ? "Youth & Adult" : ages.FirstOrDefault() ?? "Adult")}";
    }

    public static object Card(Product p)
    {
        var printable = p.Variants.Where(v => v.Printable).ToList();
        var mainBlank = printable.GroupBy(v => v.BlankId).OrderBy(g => g.Min(v => v.Price)).FirstOrDefault()?.Key;
        var firstColor = printable.Where(v => v.BlankId == mainBlank).Select(v => v.Color).FirstOrDefault();
        var quick = p.Variants
            .Where(v => v.BlankId == mainBlank && v.Color == firstColor && v.AgeGroup == "Adult")
            .GroupBy(v => v.Size.Trim(), StringComparer.OrdinalIgnoreCase)
            .OrderBy(g => Sizes.Key(g.Key))
            .Select(g =>
            {
                var v = g.OrderByDescending(x => x.Printable).First();
                return new { v.Id, v.Size, available = g.Any(x => x.Printable) };
            })
            .ToList();
        var imgs = p.Images.OrderBy(i => i.Sort).ToList();
        return new
        {
            p.Id,
            p.Slug,
            p.Name,
            p.Type,
            p.Collection,
            p.Aesthetic, p.Tags,
            p.IsNew,
            p.IsVisible, p.IsArchived, p.IsPreview,
            priceFrom = p.IsPreview ? p.PreviewPrice : printable.Select(v => v.Price).DefaultIfEmpty(0).Min(),
            subtitle = p.IsPreview ? "Preview — not available to order" : Subtitle(p),
            colors = printable.GroupBy(v => v.Color).Select(g => new { name = g.Key, hex = g.First().ColorHex }),
            image = imgs.FirstOrDefault()?.Url,
            image2 = imgs.Skip(1).FirstOrDefault()?.Url,
            mockColor = printable.FirstOrDefault()?.ColorHex ?? "#0A0A0A",
            quickAdd = quick,
        };
    }

    public static object ProductDetail(Product p) => new
    {
        p.Id,
        p.Slug,
        p.Name,
        p.Type,
        p.Collection,
        p.Description,
        p.Story,
        p.Aesthetic, p.Tags,
        p.IsNew,
        p.Rating,
        p.ReviewCount,
        options = System.Text.Json.JsonDocument.Parse(string.IsNullOrWhiteSpace(p.OptionsJson) ? "[]" : p.OptionsJson).RootElement,
        images = p.Images.OrderBy(i => i.Sort).Select(i => new { i.Id, i.Url, i.Color, i.Alt }),
        blanks = p.Variants.Where(v => v.Blank is not null).GroupBy(v => v.BlankId).Select(g =>
        {
            var b = g.First().Blank!;
            return new
            {
                b.Id,
                b.Code,
                b.Name,
                b.Kind,
                b.Weight,
                b.Material,
                b.FitNote,
                sizeChart = System.Text.Json.JsonDocument.Parse(
                    string.IsNullOrWhiteSpace(b.SizeChartJson) ? "{}" : b.SizeChartJson).RootElement,
                priceFrom = g.Min(v => v.Price),
            };
        }).OrderBy(b => b.priceFrom),
        variants = p.Variants.OrderBy(v => Sizes.Key(v.Size)).Select(v => new
        {
            v.Id, v.BlankId, v.SupplierId, v.Color, v.ColorHex, v.Size, v.AgeGroup,
            optionValues = System.Text.Json.JsonDocument.Parse(string.IsNullOrWhiteSpace(v.OptionValuesJson) ? "{}" : v.OptionValuesJson).RootElement,
            v.Sku, v.Price, v.Printable, v.UnavailableReason,
        }),
    };
}

public static class PublicEndpoints
{
    public record SupplierWebhook(string OrderCode, string Event, string? Carrier, string? TrackingNumber, string? Error);

}
