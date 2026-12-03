using System.Security.Claims;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;

namespace Threadrop.Api.Endpoints;

public record ImageIn(string Url, string? Color, string? Alt);
public record VariantIn(int? Id, int? BlankId, string? Color, string? ColorHex, string? Size, string? AgeGroup, string? Sku, decimal Price, bool Printable = true, string? UnavailableReason = null, int? SupplierId = null, string? OptionValuesJson = null, string? ArtworkUrl = null);
public record ArtworkIn(int? Id, string FileUrl, string PrintArea, int Dpi, int Version, bool IsActive);
public record ProductIn(string Name, string? Slug, string Type, string? Collection, string? Description, string? Story, string? Aesthetic,
    bool IsNew, bool IsVisible, List<ImageIn>? Images, List<VariantIn>? Variants, List<ArtworkIn>? Artworks, List<int>? CollectionIds = null, string? OptionsJson = null, List<string>? Tags = null);
public record VisibilityIn(bool IsVisible);
public record BlankIn(string Code, string Name, string Kind, string? Weight, string? Material, string? FitNote, string? SizeChartJson, string? Equivalents);
public record SupplierIn(string Code, string Name, string Integration, int ProductionDays, bool IsActive);
public record MappingIn(int SupplierId, int BlankId, string Color, string Size, string SupplierVariantId, string? SupplierColor, decimal Cost, bool InStock, DateTime? RestockAt, int? ProductId = null);

public static partial class AdminCatalogEndpoints
{
    // Single source of truth for the catalog taxonomy. The operator's official CSV (35 designs)
    // ships Longsleeve garments and the five aesthetic labels below; the whitelist must accept
    // values that are already stored, otherwise saving an unchanged product fails validation.
    public static readonly string[] Types = CatalogPolicy.Types;
    public static readonly string[] Aesthetics = CatalogPolicy.Aesthetics;
    static readonly string[] Kinds = ["Tee", "Hoodie", "Crew"];

    public static string Slugify(string s) => SlugRe().Replace(s.ToLowerInvariant().Trim(), "-").Trim('-');
    [GeneratedRegex("[^a-z0-9]+")] private static partial Regex SlugRe();
    [GeneratedRegex("^#[0-9A-Fa-f]{6}$")] private static partial Regex HexRe();


}
