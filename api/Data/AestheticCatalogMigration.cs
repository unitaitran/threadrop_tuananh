using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace Threadrop.Api.Data;

/// <summary>Additive upgrade for EnsureCreated databases. Legacy tables/columns and order references are retained.</summary>
public static class AestheticCatalogMigration
{
    public static async Task ApplyAsync(AppDb db)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        var columns = new (string Table, string Name, string Definition)[]
        {
            ("Products", "Aesthetic", "text NULL"),
            ("Products", "Tags", "text NOT NULL DEFAULT '[]'"),
            ("Products", "IsPreview", db.Database.IsSqlite() ? "INTEGER NOT NULL DEFAULT 0" : "boolean NOT NULL DEFAULT false"),
            ("Products", "IsArchived", db.Database.IsSqlite() ? "INTEGER NOT NULL DEFAULT 0" : "boolean NOT NULL DEFAULT false"),
            ("Products", "PreviewPrice", db.Database.IsSqlite() ? "REAL NOT NULL DEFAULT 0" : "numeric NOT NULL DEFAULT 0"),
            ("Blanks", "IsActive", db.Database.IsSqlite() ? "INTEGER NOT NULL DEFAULT 1" : "boolean NOT NULL DEFAULT true"),
            ("Collections", "Story", "text NOT NULL DEFAULT ''"),
            ("Collections", "AccentColor", "text NULL"),
            ("Collections", "DropDate", db.Database.IsSqlite() ? "TEXT NULL" : "timestamp with time zone NULL"),
        };
        foreach (var (table, name, definition) in columns)
        {
            await using var cmd = db.Database.GetDbConnection().CreateCommand();
            cmd.Transaction = tx.GetDbTransaction();
            cmd.CommandText = db.Database.IsSqlite()
                ? $"SELECT 1 FROM pragma_table_info('{table}') WHERE name = '{name}'"
                : $"SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = '{table}' AND column_name = '{name}'";
            if (await cmd.ExecuteScalarAsync() is null)
            {
                await using var alter = db.Database.GetDbConnection().CreateCommand();
                alter.Transaction = tx.GetDbTransaction();
                // Identifiers and definitions come only from the fixed internal list above.
                alter.CommandText = $"ALTER TABLE \"{table}\" ADD COLUMN \"{name}\" {definition}";
                await alter.ExecuteNonQueryAsync();
            }
        }
        // Save original flags once so rollback restores the exact pre-upgrade state.
        await db.Database.ExecuteSqlRawAsync("""
            CREATE TABLE IF NOT EXISTS "AestheticCatalogBackup" ("Kind" text NOT NULL, "Id" integer NOT NULL, "Flag" integer NOT NULL, PRIMARY KEY ("Kind", "Id"));
            INSERT INTO "AestheticCatalogBackup" ("Kind", "Id", "Flag")
                SELECT 'product', "Id", CASE WHEN "IsVisible" THEN 1 ELSE 0 END FROM "Products" WHERE "Type" = 'Sneakers'
                ON CONFLICT ("Kind", "Id") DO NOTHING;
            INSERT INTO "AestheticCatalogBackup" ("Kind", "Id", "Flag")
                SELECT 'blank', "Id", CASE WHEN "IsActive" THEN 1 ELSE 0 END FROM "Blanks" WHERE "Kind" = 'Sneaker'
                ON CONFLICT ("Kind", "Id") DO NOTHING;
            UPDATE "Products" SET "IsVisible" = false WHERE "Type" = 'Sneakers';
            UPDATE "Blanks" SET "IsActive" = false WHERE "Kind" = 'Sneaker';
            """);
        // Retire the old print-on-demand editorial seed copy; admin-edited titles are left untouched.
        await db.Database.ExecuteSqlRawAsync(
            "UPDATE \"Settings\" SET \"EditorialTitle\" = {0} WHERE \"EditorialTitle\" = {1}",
            "style isn’t a rulebook — it’s how you show up.",
            "why we print after you order — and why it takes four days.");
        await tx.CommitAsync();
    }
}
