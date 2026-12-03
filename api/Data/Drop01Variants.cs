using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Data;

/// <summary>Explicit local preparation; never publishes or invents supplier mappings.</summary>
public static class Drop01Variants
{
    public static readonly string[] AdultSizes = ["XS", "S", "M", "L", "XL", "2XL", "3XL"];
    public static readonly string[] YouthSizes = ["S", "M", "L"];
    public static readonly string[] Colors = ["White", "Black"];
    public static Task ApplyAsync(AppDb db, JsonElement catalog, string publicRoot) => db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
    {
        db.ChangeTracker.Clear();
        await PrepareAsync(db, catalog, publicRoot);
    });
    static async Task PrepareAsync(AppDb db, JsonElement catalog, string publicRoot)
    {
        var rows = catalog.GetProperty("products").EnumerateArray().ToList();
        if (rows.Count != 35 || rows.Select(r => r.GetProperty("slug").GetString()).Distinct().Count() != 35)
            throw new InvalidDataException("Expected exactly 35 Drop 01 designs.");
        var slugs = rows.Select(r => r.GetProperty("slug").GetString()!).ToList();
        var products = await db.Products.Include(p => p.Variants).Include(p => p.Images).Where(p => slugs.Contains(p.Slug)).ToListAsync();
        if (products.Count != 35) throw new InvalidDataException("Import all 35 designs before preparing variants.");
        await using var transaction = await db.Database.BeginTransactionAsync();
        foreach (var row in rows)
        {
            var p = products.Single(p => p.Slug == row.GetProperty("slug").GetString());
            // Published/operator-managed variants are not reset by a repeated preparation.
            if (!p.IsPreview) continue;
            if (p.Variants.Count == 0)
            {
                p.OptionsJson = JsonSerializer.Serialize(new object[] {
                    new { name = "Màu", values = Colors, hasImages = true, hexes = new Dictionary<string,string> { ["White"] = "#FFFFFF", ["Black"] = "#0A0A0A" } },
                    new { name = "Style", values = new[] { "Adult", "Youth" } },
                    new { name = "Size", values = AdultSizes },
                });
                foreach (var color in Colors)
                foreach (var style in new[] { "Adult", "Youth" })
                {
                    var code = $"DROP01-{p.Type.ToUpperInvariant()}-{style.ToUpperInvariant()}";
                    var blank = await db.Blanks.SingleOrDefaultAsync(b => b.Code == code);
                    if (blank is null)
                    {
                        blank = new Blank { Code = code, Name = $"Drop 01 {p.Type} · {style}", Kind = p.Type, FitNote = "Supplier, material and measurements not confirmed." };
                        db.Blanks.Add(blank);
                        await db.SaveChangesAsync();
                    }
                    foreach (var size in style == "Adult" ? AdultSizes : YouthSizes)
                        p.Variants.Add(new Variant {
                            Blank = blank, Color = color, ColorHex = color == "White" ? "#FFFFFF" : "#0A0A0A", AgeGroup = style, Size = size,
                            OptionValuesJson = JsonSerializer.Serialize(new Dictionary<string,string> { ["Màu"] = color, ["Style"] = style, ["Size"] = size }),
                            Sku = $"D01-{p.Slug}-{color}-{style}-{size}".ToUpperInvariant(), Price = p.PreviewPrice, Printable = true,
                        });
                }
                // The approved original mockups are white despite the old editorial color label.
                var white = row.GetProperty("image").GetString()!;
                var image = p.Images.FirstOrDefault(i => i.Url == white);
                if (image is not null) image.Color = "White";
                else p.Images.Add(new ProductImage { Url = white, Color = "White", Alt = p.Name + " · White", Sort = 0 });
            }
            var blackUrl = row.GetProperty("image").GetString()!.Replace("_mockup_", "_black_mockup_");
            if (File.Exists(Path.Combine(publicRoot, blackUrl.TrimStart('/').Replace('/', Path.DirectorySeparatorChar))) && !p.Images.Any(i => i.Color == "Black"))
                p.Images.Add(new ProductImage { Url = blackUrl, Color = "Black", Alt = p.Name + " · Black", Sort = p.Images.Count });
        }
        await db.SaveChangesAsync();
        await transaction.CommitAsync();
    }
}
