using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Domain;

namespace Threadrop.Api.Data;

/// <summary>Offline, transactional preview import. Never creates variants or touches order/print data.</summary>
public static class PreviewCatalogImport
{
    public static Task ApplyAsync(AppDb db, JsonElement catalog) => db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
    {
        db.ChangeTracker.Clear();
        await ImportAsync(db, catalog);
    });

    static async Task ImportAsync(AppDb db, JsonElement catalog)
    {
        var designs = catalog.GetProperty("products").EnumerateArray().ToList();
        var groups = catalog.GetProperty("collections").EnumerateArray().ToList();
        if (designs.Count != 35 || groups.Count != 5 || designs.Select(p => Text(p, "slug")).Distinct().Count() != 35)
            throw new InvalidDataException("Expected 35 unique previews in 5 collections.");
        if (designs.Any(p => !p.GetProperty("isPreview").GetBoolean() || p.GetProperty("commerceSlug").ValueKind != JsonValueKind.Null || p.GetProperty("sizes").GetArrayLength() != 0))
            throw new InvalidDataException("Preview import must not include commerce mappings or sizes.");
        await using var transaction = await db.Database.BeginTransactionAsync();
        var products = await db.Products.Include(p => p.Images).Include(p => p.Collections).Include(p => p.Variants).ToListAsync();
        var collections = await db.Collections.ToListAsync();
        foreach (var row in groups)
        {
            var slug = Text(row, "slug");
            var collection = collections.SingleOrDefault(c => c.Slug == slug);
            if (collection is null) { collection = new Collection { Slug = slug }; db.Collections.Add(collection); collections.Add(collection); }
            collection.Name = Text(row, "name"); collection.Story = Text(row, "story");
            collection.Description = collection.Story; collection.AccentColor = Text(row, "accent");
            collection.ImageUrl = Text(row, "image"); collection.IsVisible = true; collection.ShowOnHome = true;
            collection.Sort = groups.FindIndex(c => Text(c, "slug") == slug);
        }
        foreach (var row in designs)
        {
            var slug = Text(row, "slug");
            var product = products.SingleOrDefault(p => p.Slug == slug);
            if (product is not null && (!product.IsPreview || product.Variants.Count != 0))
                throw new InvalidDataException($"Refusing to overwrite commerce product {slug}.");
            if (product is null) { product = new Product { Slug = slug }; db.Products.Add(product); }
            product.Name = Text(row, "name"); product.Type = Text(row, "type");
            product.Collection = Text(row, "collectionName"); product.Description = Text(row, "description");
            product.Aesthetic = Text(row, "aestheticName");
            product.Tags = row.GetProperty("tags").EnumerateArray().Select(t => t.GetString()!).ToList();
            product.IsPreview = true; product.PreviewPrice = row.GetProperty("priceFrom").GetDecimal();
            product.IsVisible = false; product.IsNew = true;
            var collection = collections.Single(c => c.Slug == Text(row, "collection"));
            if (!product.Collections.Any(pc => pc.Collection == collection || collection.Id != 0 && pc.CollectionId == collection.Id))
                product.Collections.Add(new ProductCollection { Collection = collection });
            var image = Text(row, "image");
            var existingImage = product.Images.FirstOrDefault();
            if (existingImage is null) { existingImage = new ProductImage(); product.Images.Add(existingImage); }
            existingImage.Url = image; existingImage.Alt = product.Name + " · technical mockup, not a photograph";
            existingImage.Color = row.GetProperty("colors")[0].GetProperty("name").GetString();
        }
        // Archive only known previous Threadrop drops; retain IDs, variants, mappings and historical order references.
        var legacy = products.Where(p => !p.IsPreview && (p.Name.StartsWith("Threadrop Still Alive Electric") || p.Name.StartsWith("Threadrop Hustle"))).ToList();
        foreach (var product in legacy) { product.IsVisible = false; product.IsArchived = true; }
        var legacyCollections = legacy.SelectMany(p => p.Collections).Select(pc => pc.CollectionId).ToHashSet();
        var sharedCollections = products.Except(legacy).SelectMany(p => p.Collections).Select(pc => pc.CollectionId).ToHashSet();
        var importedSlugs = groups.Select(c => Text(c, "slug")).ToHashSet();
        // A legacy link does not own publication of a shared or imported collection.
        foreach (var collection in collections.Where(c => legacyCollections.Contains(c.Id)
            && !sharedCollections.Contains(c.Id) && !importedSlugs.Contains(c.Slug)))
        { collection.IsVisible = false; collection.ShowOnHome = false; }
        await db.SaveChangesAsync();
        await transaction.CommitAsync();
    }
    static string Text(JsonElement element, string name) => element.GetProperty(name).GetString() ?? throw new InvalidDataException(name);
}
