using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Domain;

namespace Threadrop.Api.Data;

/// <summary>Read-only mapping retained solely to protect pre-rebrand artwork from cleanup.</summary>
public class LegacyCatalogImage
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string? ImageUrl { get; set; }
    public bool ShowOnHome { get; set; } = true;
    public int Sort { get; set; }
}

public static class LegacyCatalogMigration
{
    public static void Configure(ModelBuilder model)
    {
        model.Entity<LegacyCatalogImage>().ToTable("Sneakers");
        model.Entity<LegacyCatalogImage>().HasIndex(x => x.Name).HasDatabaseName("IX_Sneakers_Name").IsUnique();
    }

    public static Task<bool> HasReferencedImageAsync(AppDb db, string url, CancellationToken ct) =>
        db.Set<LegacyCatalogImage>().AnyAsync(x => x.ImageUrl == url, ct);
}
