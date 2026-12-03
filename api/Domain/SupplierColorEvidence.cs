namespace Threadrop.Api.Domain;

/// <summary>Conflicting catalog aliases are evidence to review, not a color to guess.</summary>
public static class SupplierColorEvidence
{
    public static List<string> Normalize(IEnumerable<string> colors) => colors.Select(c => c.Trim())
        .Where(c => c.Length > 0).Distinct(StringComparer.OrdinalIgnoreCase).Order(StringComparer.OrdinalIgnoreCase).ToList();
    public static string? Unique(IEnumerable<string> colors)
    {
        var known = Normalize(colors);
        return known.Count == 1 ? known[0] : null;
    }
}
