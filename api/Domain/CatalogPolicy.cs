using System.Text.Json;

namespace Threadrop.Api.Domain;

/// <summary>Shared with the web forms; legacy Crew remains valid without inventing a new price.</summary>
public static class CatalogPolicy
{
    private sealed record Policy(string[] Aesthetics, string[] Types, Dictionary<string, decimal> BasePrices);
    private static readonly Policy Data = Load();
    public static readonly string[] Aesthetics = Data.Aesthetics;
    public static readonly string[] Types = Data.Types;
    public static decimal? BasePrice(string type) => Data.BasePrices.TryGetValue(type, out var price) ? price : null;
    private static Policy Load()
    {
        using var stream = typeof(CatalogPolicy).Assembly.GetManifestResourceStream("Threadrop.CatalogPolicy")
            ?? throw new InvalidOperationException("Missing shared catalog policy.");
        return JsonSerializer.Deserialize<Policy>(stream, new JsonSerializerOptions { PropertyNameCaseInsensitive = true })!;
    }
}
