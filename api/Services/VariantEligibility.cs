using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;

namespace Threadrop.Api.Services;

/// <summary>Single commerce rule for a variant offered by any storefront or agent flow.</summary>
public class VariantEligibility(AppDb db)
{
    public const int MaxQuantityPerVariant = 20;

    public static string Message(string code) => code switch
    {
        "PRODUCT_UNAVAILABLE" => "This product is no longer available",
        "BLANK_UNAVAILABLE" => "This garment style is unavailable",
        "SUPPLIER_MAPPING_MISSING" => "This size and color cannot currently be produced",
        _ => "This variant is unavailable",
    };
    public async Task<string?> ProblemAsync(Variant variant, int quantity, CancellationToken ct = default)
    {
        var problems = await ProblemsAsync([variant], new Dictionary<int, int> { [variant.Id] = quantity }, ct);
        return problems[variant.Id];
    }

    public async Task<HashSet<int>> OrderableVariantIdsAsync(IEnumerable<Variant> variants, CancellationToken ct = default)
    {
        var problems = await ProblemsAsync(variants, ct: ct);
        return problems.Where(problem => problem.Value is null).Select(problem => problem.Key).ToHashSet();
    }

    public async Task<Dictionary<int, string?>> ProblemsAsync(IEnumerable<Variant> source, IReadOnlyDictionary<int, int>? quantities = null, CancellationToken ct = default)
    {
        var variants = source.ToList();
        var supplierIds = variants.Where(v => v.SupplierId.HasValue).Select(v => v.SupplierId!.Value).Distinct().ToList();
        var blankIds = variants.Select(v => v.BlankId).Distinct().ToList();
        var activeBlanks = (await db.Blanks.AsNoTracking().Where(b => blankIds.Contains(b.Id) && b.IsActive).Select(b => b.Id).ToListAsync(ct)).ToHashSet();
        var activeSuppliers = supplierIds.Count == 0
            ? new HashSet<int>()
            : (await db.Suppliers.AsNoTracking().Where(s => supplierIds.Contains(s.Id) && s.IsActive).Select(s => s.Id).ToListAsync(ct)).ToHashSet();
        var mappings = await db.SupplierMappings.AsNoTracking()
            .Where(m => supplierIds.Contains(m.SupplierId) && blankIds.Contains(m.BlankId))
            .ToListAsync(ct);
        var result = new Dictionary<int, string?>();
        foreach (var v in variants)
        {
            var qty = quantities?.GetValueOrDefault(v.Id) ?? 1;
            string? problem = null;
            if (v.Product is null || v.Product.IsPreview || !v.Product.IsVisible || v.Product.IsArchived) problem = "PRODUCT_UNAVAILABLE";
            else if (!activeBlanks.Contains(v.BlankId)) problem = "BLANK_UNAVAILABLE";
            else if (!v.Printable || qty is < 1 or > MaxQuantityPerVariant) problem = "VARIANT_UNAVAILABLE";
            else if (v.SupplierId is not int sid || sid <= 0 || !activeSuppliers.Contains(sid)) problem = "SUPPLIER_MAPPING_MISSING";
            else
            {
                var mapping = mappings.FirstOrDefault(m => m.SupplierId == sid && m.BlankId == v.BlankId && m.Color == v.Color && m.Size == v.Size);
                if (mapping is not { SupplierVariantId.Length: > 0, SupplierColor.Length: > 0 }) problem = "SUPPLIER_MAPPING_MISSING";
                else if (!mapping.InStock) problem = "VARIANT_UNAVAILABLE";
            }
            result[v.Id] = problem;
        }
        return result;
    }
}
