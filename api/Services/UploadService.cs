using System.Diagnostics;
using System.Security.Claims;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public class UploadService(IFileStorage storage, StorageOptions options, IHttpClientFactory http, IUploadRepository repository, Audit audit, StorageCleanup cleanup, StorageMigrationService migrator)
{
    private static readonly byte[] HealthcheckPng = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=");

    public async Task<List<StoredFile>> UploadAsync(IFormCollection form, ClaimsPrincipal user, CancellationToken ct = default)
    {
        var folder = form["folder"].FirstOrDefault() ?? "products";
        if (folder is not ("products" or "banners" or "collections" or "brand" or "artwork"))
            throw AppException.Bad("folder phải là products, banners, collections, brand hoặc artwork");
        if (form.Files.Count == 0) throw AppException.Bad("Chưa chọn file");
        if (form.Files.Count > 20) throw AppException.Bad("Tối đa 20 file một lần");
        var result = new List<StoredFile>();
        foreach (var f in form.Files)
        {
            var (data, contentType, safeName) = await ImageUploadValidator.ValidateAsync(f, options.MaxBytes, ct);
            await using (data)
                result.Add(await storage.SaveAsync(data, safeName, contentType, folder, ct));
        }
        audit.Log(user.Actor(), "Upload", folder, $"Upload {result.Count} file ({storage.Provider})", null, result.Select(r => r.Url));
        await repository.SaveAsync();
        return result;
    }

    public async Task<object> DeleteUnusedAsync(string url, CancellationToken ct = default)
    {
        var deleted = await cleanup.DeleteIfUnusedAsync([url], ct);
        return new { deleted = deleted > 0 };
    }

    public object Info() => new
    {
        provider = storage.Provider,
        maxBytes = options.MaxBytes,
        bucket = storage.Provider == "R2" ? options.R2.Bucket : null,
        publicBaseUrl = storage.Provider == "R2" ? options.R2.PublicBaseUrl : options.PublicBaseUrl,
    };

    public async Task<object> CheckAsync(CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();
        StoredFile? f = null;
        try
        {
            using var ms = new MemoryStream(HealthcheckPng, writable: false);
            f = await storage.SaveAsync(ms, "healthcheck.png", "image/png", "healthcheck", ct);
            var write = sw.ElapsedMilliseconds;
            bool publicOk;
            string? publicError = null;
            try
            {
                var res = await http.CreateClient().GetAsync(f.Url, ct);
                publicOk = res.IsSuccessStatusCode;
                if (!publicOk) publicError = $"URL public trả {(int)res.StatusCode} — kiểm tra bucket đã bật Public access (r2.dev) hoặc custom domain, và PublicBaseUrl đúng.";
            }
            catch (Exception e) { publicOk = false; publicError = "Không mở được URL public: " + e.Message; }
            await storage.DeleteAsync(f.Key, ct);
            return new { ok = publicOk, provider = storage.Provider, writeMs = write, url = f.Url, publicOk, publicError };
        }
        catch (Exception e)
        {
            if (f is not null) { try { await storage.DeleteAsync(f.Key, ct); } catch { } }
            return new { ok = false, provider = storage.Provider, error = e.GetType().Name + ": " + e.Message, url = f?.Url };
        }
    }

    public async Task<MigrationReport> MigrateToR2Async(ClaimsPrincipal user, bool dryRun = false, bool deleteLocal = false, CancellationToken ct = default)
    {
        var report = await migrator.MigrateLocalUploadsToR2Async(dryRun, deleteLocal, ct);
        if (!dryRun)
        {
            audit.Log(user.Actor(), "Storage", "migrate-to-r2", $"Migrate ảnh lên R2 ({report.Uploaded} mới, {report.AlreadyOnR2} đã có, {report.DbUpdated} DB)", null, new { report.Uploaded, report.AlreadyOnR2, report.DbUpdated, report.DeletedLocal });
            await repository.SaveAsync();
        }
        return report;
    }
}
