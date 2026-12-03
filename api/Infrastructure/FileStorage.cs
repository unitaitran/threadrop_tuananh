using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;

namespace Threadrop.Api.Infrastructure;

public record StoredFile(string Key, string Url, long Size, string ContentType);

/// <summary>Lưu file upload. Local (wwwroot/uploads) cho dev, Cloudflare R2 (S3-compatible) cho production.</summary>
public interface IFileStorage
{
    Task<StoredFile> SaveAsync(Stream content, string fileName, string contentType, string folder = "", CancellationToken ct = default);
    Task<StoredFile> SaveWithKeyAsync(Stream content, string key, string contentType, CancellationToken ct = default);
    Task<bool> ExistsAsync(string key, CancellationToken ct = default);
    Task DeleteAsync(string key, CancellationToken ct = default);
    bool TryGetKey(string? url, out string key);
    string GetPublicUrl(string key);
    string Provider { get; }
}

public class StorageOptions
{
    /// <summary>Local | R2</summary>
    public string Provider { get; set; } = "Local";
    /// <summary>URL gốc của API để ghép URL ảnh local, ví dụ http://localhost:5080</summary>
    public string PublicBaseUrl { get; set; } = "";
    public long MaxBytes { get; set; } = 10 * 1024 * 1024;
    /// <summary>Giữ lại để tương thích cấu hình cũ; giới hạn ảnh mặc định dùng MaxBytes.</summary>
    public long ArtworkMaxBytes { get; set; } = 100 * 1024 * 1024;
    public R2Options R2 { get; set; } = new();
}

public class R2Options
{
    public string AccountId { get; set; } = "";
    public string AccessKeyId { get; set; } = "";
    public string SecretAccessKey { get; set; } = "";
    public string Bucket { get; set; } = "";
    /// <summary>Domain public của bucket: https://pub-xxxx.r2.dev hoặc custom domain https://cdn.threadrop.com</summary>
    public string PublicBaseUrl { get; set; } = "";
    /// <summary>Tuỳ chọn: endpoint S3 riêng (mặc định https://{AccountId}.r2.cloudflarestorage.com)</summary>
    public string? Endpoint { get; set; }
}

public static partial class StorageKeys
{
    [GeneratedRegex(@"^(?:(?<folder>[a-zA-Z0-9_-]+)/)?(?<ym>\d{6})/(?<id>[0-9a-fA-F]{32})(?<ext>\.[a-zA-Z0-9]+)$")]
    private static partial Regex LegacyPathRe();

    [GeneratedRegex(@"^(?<y>\d{4})/(?<m>\d{2})/(?<id>[0-9a-fA-F]{32})(?<ext>\.[a-zA-Z0-9]+)$")]
    private static partial Regex CurrentPathRe();

    public static string NormalizeExtension(string fileName)
    {
        var ext = Path.GetExtension(fileName).ToLowerInvariant();
        return ext == ".jpeg" ? ".jpg" : ext;
    }

    public static string SanitizeFolder(string? folder)
    {
        if (string.IsNullOrWhiteSpace(folder)) return "";
        return string.Join('/', folder.Replace('\\', '/').Split('/', StringSplitOptions.RemoveEmptyEntries)
            .Select(s => new string(s.Where(c => char.IsLetterOrDigit(c) || c is '-' or '_').ToArray()).ToLowerInvariant())
            .Where(s => s.Length > 0));
    }

    /// <summary>Sinh key chuẩn: uploads/{folder}/{yyyy}/{MM}/{guid}.{ext} (hoặc uploads/{yyyy}/{MM}/{guid}.{ext} nếu không có folder)</summary>
    public static string Build(string fileName, string folder = "", DateTime? utcNow = null)
    {
        var ext = NormalizeExtension(fileName);
        var now = utcNow ?? DateTime.UtcNow;
        var safeFolder = SanitizeFolder(folder);
        return string.IsNullOrEmpty(safeFolder)
            ? $"uploads/{now:yyyy}/{now:MM}/{Guid.NewGuid():N}{ext}"
            : $"uploads/{safeFolder}/{now:yyyy}/{now:MM}/{Guid.NewGuid():N}{ext}";
    }

    /// <summary>Sinh key ổn định (deterministic) cho script/endpoint migrate để chạy lại nhiều lần không trùng.</summary>
    public static string BuildDeterministicForMigration(string folder, string relativePathFromUploads, DateTime fileUtcTime)
    {
        var safeFolder = SanitizeFolder(folder);
        var prefix = string.IsNullOrEmpty(safeFolder) ? "uploads" : $"uploads/{safeFolder}";
        var rel = relativePathFromUploads.Replace('\\', '/').TrimStart('/');
        var mCur = CurrentPathRe().Match(rel);
        if (mCur.Success)
        {
            var ext = NormalizeExtension(mCur.Groups["ext"].Value);
            return $"{prefix}/{mCur.Groups["y"].Value}/{mCur.Groups["m"].Value}/{mCur.Groups["id"].Value.ToLowerInvariant()}{ext}";
        }

        var mLeg = LegacyPathRe().Match(rel);
        if (mLeg.Success)
        {
            var ym = mLeg.Groups["ym"].Value;
            var ext = NormalizeExtension(mLeg.Groups["ext"].Value);
            return $"{prefix}/{ym[..4]}/{ym[4..6]}/{mLeg.Groups["id"].Value.ToLowerInvariant()}{ext}";
        }

        var hash = SHA256.HashData(Encoding.UTF8.GetBytes($"{safeFolder}:{rel}".ToLowerInvariant()));
        var guid = new Guid(hash.AsSpan(0, 16)).ToString("N");
        var normExt = NormalizeExtension(rel);
        return $"{prefix}/{fileUtcTime:yyyy}/{fileUtcTime:MM}/{guid}{normExt}";
    }

    public static string NormalizeKey(string key) => key.Replace('\\', '/').Trim().TrimStart('/');
}

/// <summary>Validate file ảnh: chỉ nhận jpg, png, webp, gif (kiểm tra cả đuôi file + magic bytes) và giới hạn MaxBytes.</summary>
public static class ImageUploadValidator
{
    public const string AllowedFormatsText = "jpg, png, webp, gif";

    private static readonly Dictionary<string, string> Allowed = new(StringComparer.OrdinalIgnoreCase)
    {
        [".jpg"] = "image/jpeg",
        [".jpeg"] = "image/jpeg",
        [".png"] = "image/png",
        [".webp"] = "image/webp",
        [".gif"] = "image/gif",
    };

    public static bool TryGetContentType(string fileName, out string contentType)
    {
        var ext = Path.GetExtension(fileName);
        return Allowed.TryGetValue(ext, out contentType!);
    }

    public static async Task<(MemoryStream Data, string ContentType, string SafeFileName)> ValidateAsync(IFormFile file, long maxBytes, CancellationToken ct = default)
    {
        var ext = Path.GetExtension(file.FileName);
        if (!Allowed.TryGetValue(ext, out var expectedCt))
            throw AppException.Bad($"{file.FileName}: chỉ nhận ảnh {AllowedFormatsText}");

        if (file.Length <= 0 || file.Length > maxBytes)
            throw AppException.Bad($"{file.FileName}: kích thước phải từ 1 byte đến {FormatMaxMb(maxBytes)} MB");

        var ms = new MemoryStream((int)Math.Min(file.Length, maxBytes));
        await using (var src = file.OpenReadStream())
            await src.CopyToAsync(ms, ct);

        if (ms.Length == 0 || ms.Length > maxBytes)
        {
            ms.Dispose();
            throw AppException.Bad($"{file.FileName}: kích thước tối đa {FormatMaxMb(maxBytes)} MB");
        }

        if (!MatchesSignature(ms.GetBuffer().AsSpan(0, (int)ms.Length), expectedCt))
        {
            ms.Dispose();
            throw AppException.Bad($"{file.FileName}: nội dung file không đúng định dạng ảnh ({AllowedFormatsText})");
        }

        ms.Position = 0;
        var normExt = ext.Equals(".jpeg", StringComparison.OrdinalIgnoreCase) ? ".jpg" : ext.ToLowerInvariant();
        var baseName = Path.GetFileNameWithoutExtension(file.FileName);
        return (ms, expectedCt, (string.IsNullOrWhiteSpace(baseName) ? "image" : baseName) + normExt);
    }

    public static bool ValidateBytes(ReadOnlySpan<byte> bytes, string fileName, out string contentType)
    {
        if (!TryGetContentType(fileName, out contentType)) return false;
        return MatchesSignature(bytes, contentType);
    }

    private static string FormatMaxMb(long bytes) =>
        bytes % (1024 * 1024) == 0 ? (bytes / 1024 / 1024).ToString() : Math.Round(bytes / 1024.0 / 1024.0, 1).ToString("0.#");

    private static bool MatchesSignature(ReadOnlySpan<byte> b, string contentType) => contentType switch
    {
        "image/jpeg" => b.Length >= 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF,
        "image/png" => b.Length >= 8 && b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47 && b[4] == 0x0D && b[5] == 0x0A && b[6] == 0x1A && b[7] == 0x0A,
        "image/gif" => b.Length >= 6 && b[0] == 'G' && b[1] == 'I' && b[2] == 'F' && b[3] == '8' && (b[4] == '7' || b[4] == '9') && b[5] == 'a',
        "image/webp" => b.Length >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P',
        _ => false,
    };
}

public class LocalFileStorage(IWebHostEnvironment env, StorageOptions opts) : IFileStorage
{
    public string Provider => "Local";

    private string WebRoot => env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot");
    private string UploadsRoot => Path.Combine(WebRoot, "uploads");

    public Task<StoredFile> SaveAsync(Stream content, string fileName, string contentType, string folder = "", CancellationToken ct = default)
        => SaveWithKeyAsync(content, StorageKeys.Build(fileName, folder), contentType, ct);

    public async Task<StoredFile> SaveWithKeyAsync(Stream content, string key, string contentType, CancellationToken ct = default)
    {
        var normKey = StorageKeys.NormalizeKey(key);
        var path = ResolveSafePath(normKey);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        await using var fs = File.Create(path);
        await content.CopyToAsync(fs, ct);
        return new StoredFile(normKey, GetPublicUrl(normKey), fs.Length, contentType);
    }

    public Task<bool> ExistsAsync(string key, CancellationToken ct = default)
    {
        var path = TryResolveSafePath(StorageKeys.NormalizeKey(key));
        return Task.FromResult(path is not null && File.Exists(path));
    }

    public Task DeleteAsync(string key, CancellationToken ct = default)
    {
        var path = TryResolveSafePath(StorageKeys.NormalizeKey(key));
        if (path is not null && File.Exists(path)) File.Delete(path);
        return Task.CompletedTask;
    }

    public string GetPublicUrl(string key)
    {
        var normKey = StorageKeys.NormalizeKey(key);
        var rel = normKey.StartsWith("uploads/", StringComparison.OrdinalIgnoreCase) ? normKey : $"uploads/{normKey}";
        var baseUrl = opts.PublicBaseUrl.TrimEnd('/');
        return string.IsNullOrEmpty(baseUrl) ? $"/{rel}" : $"{baseUrl}/{rel}";
    }

    public bool TryGetKey(string? url, out string key)
    {
        key = "";
        if (string.IsNullOrWhiteSpace(url)) return false;
        var raw = url.Trim();

        string? pathPart = null;
        var baseUrl = opts.PublicBaseUrl.TrimEnd('/');
        if (!string.IsNullOrEmpty(baseUrl) && raw.StartsWith(baseUrl + "/", StringComparison.OrdinalIgnoreCase))
        {
            pathPart = raw[baseUrl.Length..];
        }
        else if (raw.StartsWith("/uploads/", StringComparison.OrdinalIgnoreCase))
        {
            pathPart = raw;
        }
        else if (Uri.TryCreate(raw, UriKind.Absolute, out var uri) && uri.AbsolutePath.StartsWith("/uploads/", StringComparison.OrdinalIgnoreCase))
        {
            if (string.IsNullOrEmpty(baseUrl) || (Uri.TryCreate(baseUrl, UriKind.Absolute, out var bUri) && string.Equals(uri.Host, bUri.Host, StringComparison.OrdinalIgnoreCase) && uri.Port == bUri.Port))
                pathPart = uri.AbsolutePath;
        }

        if (string.IsNullOrWhiteSpace(pathPart)) return false;
        var qIdx = pathPart.IndexOfAny(['?', '#']);
        if (qIdx >= 0) pathPart = pathPart[..qIdx];
        var candidate = pathPart.TrimStart('/');
        if (!candidate.StartsWith("uploads/", StringComparison.OrdinalIgnoreCase) || candidate.Length <= "uploads/".Length) return false;
        if (TryResolveSafePath(candidate) is null) return false;
        key = candidate;
        return true;
    }

    private string ResolveSafePath(string normKey)
        => TryResolveSafePath(normKey) ?? throw AppException.Bad("Storage key không hợp lệ");

    private string? TryResolveSafePath(string normKey)
    {
        if (string.IsNullOrWhiteSpace(normKey)) return null;
        var relInsideUploads = normKey.StartsWith("uploads/", StringComparison.OrdinalIgnoreCase)
            ? normKey["uploads/".Length..]
            : normKey;
        var fullRoot = Path.GetFullPath(UploadsRoot);
        var fullPath = Path.GetFullPath(Path.Combine(fullRoot, relInsideUploads.Replace('/', Path.DirectorySeparatorChar)));
        var rootWithSep = fullRoot.EndsWith(Path.DirectorySeparatorChar) ? fullRoot : fullRoot + Path.DirectorySeparatorChar;
        return fullPath.StartsWith(rootWithSep, StringComparison.OrdinalIgnoreCase) ? fullPath : null;
    }
}

/// <summary>Cloudflare R2 qua S3 API. Ảnh phục vụ qua PublicBaseUrl (r2.dev hoặc custom domain).</summary>
public class R2FileStorage : IFileStorage, IDisposable
{
    public const string ImmutableCacheControl = "public, max-age=31536000, immutable";
    private readonly AmazonS3Client _s3;
    private readonly R2Options _o;
    public string Provider => "R2";

    public R2FileStorage(StorageOptions opts)
    {
        _o = opts.R2;
        if (string.IsNullOrWhiteSpace(_o.Bucket) || string.IsNullOrWhiteSpace(_o.AccessKeyId) || string.IsNullOrWhiteSpace(_o.SecretAccessKey)
            || (string.IsNullOrWhiteSpace(_o.AccountId) && string.IsNullOrWhiteSpace(_o.Endpoint)) || string.IsNullOrWhiteSpace(_o.PublicBaseUrl))
            throw new InvalidOperationException("Storage:R2 chưa cấu hình đủ (AccountId/Endpoint, AccessKeyId, SecretAccessKey, Bucket, PublicBaseUrl).");

        var serviceUrl = string.IsNullOrWhiteSpace(_o.Endpoint)
            ? $"https://{_o.AccountId.Trim()}.r2.cloudflarestorage.com"
            : _o.Endpoint.Trim();

        var cfg = new AmazonS3Config
        {
            ServiceURL = serviceUrl,
            ForcePathStyle = true,
            AuthenticationRegion = "auto",
            // R2 không hỗ trợ checksum CRC mặc định của AWS SDK mới
            RequestChecksumCalculation = RequestChecksumCalculation.WHEN_REQUIRED,
            ResponseChecksumValidation = ResponseChecksumValidation.WHEN_REQUIRED,
        };
        _s3 = new AmazonS3Client(new BasicAWSCredentials(_o.AccessKeyId.Trim(), _o.SecretAccessKey.Trim()), cfg);
    }

    public Task<StoredFile> SaveAsync(Stream content, string fileName, string contentType, string folder = "", CancellationToken ct = default)
        => SaveWithKeyAsync(content, StorageKeys.Build(fileName, folder), contentType, ct);

    public async Task<StoredFile> SaveWithKeyAsync(Stream content, string key, string contentType, CancellationToken ct = default)
    {
        var normKey = StorageKeys.NormalizeKey(key);
        // R2 cần biết độ dài nội dung; copy vào memory (ảnh ≤ MaxBytes).
        using var ms = new MemoryStream();
        await content.CopyToAsync(ms, ct);
        ms.Position = 0;
        var req = new PutObjectRequest
        {
            BucketName = _o.Bucket.Trim(),
            Key = normKey,
            InputStream = ms,
            AutoCloseStream = false,
            ContentType = contentType,
            DisablePayloadSigning = true,
        };
        req.Headers.ContentLength = ms.Length;
        req.Headers.CacheControl = ImmutableCacheControl;

        await _s3.PutObjectAsync(req, ct);
        return new StoredFile(normKey, GetPublicUrl(normKey), ms.Length, contentType);
    }

    public async Task<bool> ExistsAsync(string key, CancellationToken ct = default)
    {
        var normKey = StorageKeys.NormalizeKey(key);
        try
        {
            await _s3.GetObjectMetadataAsync(new GetObjectMetadataRequest { BucketName = _o.Bucket.Trim(), Key = normKey }, ct);
            return true;
        }
        catch (AmazonS3Exception ex) when (ex.StatusCode == HttpStatusCode.NotFound || ex.ErrorCode is "NotFound" or "NoSuchKey")
        {
            return false;
        }
    }

    public Task DeleteAsync(string key, CancellationToken ct = default) =>
        _s3.DeleteObjectAsync(new DeleteObjectRequest { BucketName = _o.Bucket.Trim(), Key = StorageKeys.NormalizeKey(key) }, ct);

    public string GetPublicUrl(string key) => $"{_o.PublicBaseUrl.Trim().TrimEnd('/')}/{StorageKeys.NormalizeKey(key)}";

    public bool TryGetKey(string? url, out string key)
    {
        key = "";
        if (string.IsNullOrWhiteSpace(url)) return false;
        var baseUrl = _o.PublicBaseUrl.Trim().TrimEnd('/');
        if (string.IsNullOrEmpty(baseUrl)) return false;
        var raw = url.Trim();
        if (!raw.StartsWith(baseUrl + "/", StringComparison.OrdinalIgnoreCase)) return false;
        var rest = raw[(baseUrl.Length + 1)..];
        var qIdx = rest.IndexOfAny(['?', '#']);
        if (qIdx >= 0) rest = rest[..qIdx];
        rest = rest.TrimStart('/');
        if (string.IsNullOrWhiteSpace(rest)) return false;
        key = rest;
        return true;
    }

    public void Dispose() => _s3.Dispose();
}

/// <summary>Dọn file trên storage khi xoá/thay ảnh; chỉ xoá nếu không còn bản ghi DB nào tham chiếu URL đó.</summary>
public class StorageCleanup(AppDb db, IFileStorage storage, ILogger<StorageCleanup> log)
{
    public async Task<int> DeleteIfUnusedAsync(IEnumerable<string?> candidateUrls, CancellationToken ct = default)
    {
        var urls = candidateUrls.Where(u => !string.IsNullOrWhiteSpace(u)).Select(u => u!.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        if (urls.Count == 0) return 0;

        var deleted = 0;
        foreach (var url in urls)
        {
            if (!storage.TryGetKey(url, out var key)) continue;
            if (await IsReferencedAsync(url, ct)) continue;
            if (await TryDeleteKeyAsync(key, ct)) deleted++;
        }
        return deleted;
    }

    public async Task<bool> DeleteKeyIfUnusedAsync(string? storageKey, string? url, CancellationToken ct = default)
    {
        if (!string.IsNullOrWhiteSpace(url) && await IsReferencedAsync(url.Trim(), ct)) return false;
        string? key = !string.IsNullOrWhiteSpace(storageKey) ? StorageKeys.NormalizeKey(storageKey) : null;
        if (key is null && !storage.TryGetKey(url, out key)) return false;
        if (!string.IsNullOrWhiteSpace(key) && await db.LineDesigns.AnyAsync(d => d.StorageKey == key, ct)) return false;
        return await TryDeleteKeyAsync(key, ct);
    }

    private async Task<bool> IsReferencedAsync(string url, CancellationToken ct) =>
        await db.ProductImages.AnyAsync(x => x.Url == url, ct)
        || await db.Variants.AnyAsync(x => x.ArtworkUrl == url, ct)
        || await db.Artworks.AnyAsync(x => x.FileUrl == url, ct)
        || await db.LineDesigns.AnyAsync(x => x.FileUrl == url, ct)
        || await db.Banners.AnyAsync(x => x.ImageUrl == url || x.MobileImageUrl == url, ct)
        || await db.Collections.AnyAsync(x => x.ImageUrl == url, ct)
        || await Threadrop.Api.Data.LegacyCatalogMigration.HasReferencedImageAsync(db, url, ct)
        || await db.Settings.AnyAsync(x => x.LogoUrl == url || x.HeroImageUrl == url || x.EditorialImageUrl == url, ct);

    private async Task<bool> TryDeleteKeyAsync(string key, CancellationToken ct)
    {
        try
        {
            await storage.DeleteAsync(key, ct);
            return true;
        }
        catch (Exception ex)
        {
            log.LogWarning(ex, "Không thể xoá file cũ trên {Provider}: {Key}", storage.Provider, key);
            return false;
        }
    }
}

public record MigrationItemResult(string LocalPath, string Key, string Url, string Status, string? Note = null);
public record MigrationReport(
    bool DryRun,
    int ScannedFiles,
    int Uploaded,
    int AlreadyOnR2,
    int DbUpdated,
    int DeletedLocal,
    List<string> Skipped,
    List<string> MissingLocalFiles,
    List<MigrationItemResult> Items);

/// <summary>Migrate toàn bộ ảnh trong api/wwwroot/uploads đang được DB tham chiếu lên Cloudflare R2 theo đúng folder và cập nhật URL trong DB (idempotent).</summary>
public class StorageMigrationService(AppDb db, IFileStorage storage, IWebHostEnvironment env, StorageOptions opts, ILogger<StorageMigrationService> log)
{
    public async Task<MigrationReport> MigrateLocalUploadsToR2Async(bool dryRun = false, bool deleteLocal = false, CancellationToken ct = default)
    {
        if (!string.Equals(storage.Provider, "R2", StringComparison.OrdinalIgnoreCase))
            throw AppException.Bad("Chỉ migrate được khi Storage:Provider = R2.");

        var webRoot = env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot");
        var uploadsRoot = Path.Combine(webRoot, "uploads");
        var skipped = new List<string>();
        var items = new List<MigrationItemResult>();
        var missing = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        // Lập danh mục tất cả file ảnh hợp lệ trong api/wwwroot/uploads
        var localFiles = new Dictionary<string, (string RelPath, string FullPath, string ContentType, DateTime UtcTime)>(StringComparer.OrdinalIgnoreCase);
        int scanned = 0, uploaded = 0, alreadyOnR2 = 0, dbUpdated = 0, deletedLocal = 0;

        if (Directory.Exists(uploadsRoot))
        {
            foreach (var fullPath in Directory.EnumerateFiles(uploadsRoot, "*", SearchOption.AllDirectories).OrderBy(p => p, StringComparer.OrdinalIgnoreCase))
            {
                var name = Path.GetFileName(fullPath);
                if (name.StartsWith('.')) continue;
                scanned++;
                var relPath = Path.GetRelativePath(uploadsRoot, fullPath).Replace('\\', '/');
                var fi = new FileInfo(fullPath);
                if (fi.Length <= 0 || fi.Length > opts.MaxBytes)
                {
                    skipped.Add($"{relPath} (kích thước {fi.Length} bytes vượt giới hạn MaxBytes)");
                    continue;
                }
                var header = new byte[(int)Math.Min(16, fi.Length)];
                await using (var probe = File.OpenRead(fullPath))
                    await probe.ReadExactlyAsync(header, ct);
                if (!ImageUploadValidator.ValidateBytes(header, name, out var contentType))
                {
                    skipped.Add($"{relPath} (không phải ảnh {ImageUploadValidator.AllowedFormatsText})");
                    continue;
                }
                localFiles[$"/uploads/{relPath}"] = (relPath, fullPath, contentType, fi.LastWriteTimeUtc);
            }
        }

        // Tải toàn bộ bảng DB để xác định đúng folder cho từng ảnh (products / banners / collections / brand / artwork)
        var productImages = await db.ProductImages.ToListAsync(ct);
        var artworks = await db.Artworks.ToListAsync(ct);
        var lineDesigns = await db.LineDesigns.ToListAsync(ct);
        var banners = await db.Banners.ToListAsync(ct);
        var collections = await db.Collections.ToListAsync(ct);
        var settings = await db.Settings.ToListAsync(ct);

        var uploadedCache = new Dictionary<(string Folder, string LocalPath), (string Key, string Url)>();
        var migratedFullPaths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        async Task<(bool Changed, string NewUrl, string NewKey)> MigrateUrlAsync(string? currentUrl, string folder)
        {
            if (string.IsNullOrWhiteSpace(currentUrl)) return (false, "", "");
            var raw = currentUrl.Trim();
            if (storage.TryGetKey(raw, out _)) return (false, "", ""); // Đã là URL R2

            var localPath = ExtractLocalUploadsPath(raw);
            if (localPath is null) return (false, "", "");

            if (!localFiles.TryGetValue(localPath, out var file))
            {
                missing.Add(raw);
                return (false, "", "");
            }

            var cacheKey = (folder, localPath);
            if (!uploadedCache.TryGetValue(cacheKey, out var target))
            {
                var key = StorageKeys.BuildDeterministicForMigration(folder, file.RelPath, file.UtcTime);
                var publicUrl = storage.GetPublicUrl(key);
                var exists = await storage.ExistsAsync(key, ct);
                if (exists)
                {
                    alreadyOnR2++;
                    items.Add(new MigrationItemResult(localPath, key, publicUrl, "exists"));
                }
                else
                {
                    if (!dryRun)
                    {
                        await using var fs = File.OpenRead(file.FullPath);
                        await storage.SaveWithKeyAsync(fs, key, file.ContentType, ct);
                    }
                    uploaded++;
                    items.Add(new MigrationItemResult(localPath, key, publicUrl, dryRun ? "would-upload" : "uploaded"));
                }
                target = (key, publicUrl);
                uploadedCache[cacheKey] = target;
                migratedFullPaths.Add(file.FullPath);
            }

            if (string.Equals(raw, target.Url, StringComparison.Ordinal)) return (false, "", "");
            return (true, target.Url, target.Key);
        }

        foreach (var im in productImages)
        {
            var r = await MigrateUrlAsync(im.Url, "products");
            if (r.Changed) { if (!dryRun) im.Url = r.NewUrl; dbUpdated++; }
        }
        foreach (var art in artworks)
        {
            var r = await MigrateUrlAsync(art.FileUrl, "artwork");
            if (r.Changed) { if (!dryRun) art.FileUrl = r.NewUrl; dbUpdated++; }
        }
        foreach (var d in lineDesigns)
        {
            var r = await MigrateUrlAsync(d.FileUrl, "artwork");
            if (r.Changed) { if (!dryRun) { d.FileUrl = r.NewUrl; if (d.Source == "Upload") d.StorageKey = r.NewKey; } dbUpdated++; }
        }
        foreach (var b in banners)
        {
            var r1 = await MigrateUrlAsync(b.ImageUrl, "banners");
            if (r1.Changed) { if (!dryRun) b.ImageUrl = r1.NewUrl; dbUpdated++; }
            var r2 = await MigrateUrlAsync(b.MobileImageUrl, "banners");
            if (r2.Changed) { if (!dryRun) b.MobileImageUrl = r2.NewUrl; dbUpdated++; }
        }
        foreach (var c in collections)
        {
            var r = await MigrateUrlAsync(c.ImageUrl, "collections");
            if (r.Changed) { if (!dryRun) c.ImageUrl = r.NewUrl; dbUpdated++; }
        }
        foreach (var s in settings)
        {
            var r1 = await MigrateUrlAsync(s.LogoUrl, "brand");
            if (r1.Changed) { if (!dryRun) s.LogoUrl = r1.NewUrl; dbUpdated++; }
            var r2 = await MigrateUrlAsync(s.HeroImageUrl, "banners");
            if (r2.Changed) { if (!dryRun) s.HeroImageUrl = r2.NewUrl; dbUpdated++; }
            var r3 = await MigrateUrlAsync(s.EditorialImageUrl, "banners");
            if (r3.Changed) { if (!dryRun) s.EditorialImageUrl = r3.NewUrl; dbUpdated++; }
        }

        // Ghi nhận các file local mồ côi (không được bản ghi DB nào dùng) để không đẩy rác lên R2
        foreach (var (_, file) in localFiles)
        {
            if (!migratedFullPaths.Contains(file.FullPath))
                skipped.Add($"{file.RelPath} (không được DB tham chiếu — bỏ qua)");
        }

        if (!dryRun && dbUpdated > 0) await db.SaveChangesAsync(ct);

        if (!dryRun && deleteLocal)
        {
            foreach (var fullPath in migratedFullPaths)
            {
                try
                {
                    if (File.Exists(fullPath)) { File.Delete(fullPath); deletedLocal++; }
                }
                catch (Exception ex) { log.LogWarning(ex, "Không xoá được file local sau migrate: {Path}", fullPath); }
            }
        }

        return new MigrationReport(dryRun, scanned, uploaded, alreadyOnR2, dbUpdated, deletedLocal, skipped, missing.OrderBy(x => x).ToList(), items);
    }

    private static string? ExtractLocalUploadsPath(string url)
    {
        string path;
        if (url.StartsWith("/uploads/", StringComparison.OrdinalIgnoreCase))
        {
            path = url;
        }
        else if (Uri.TryCreate(url, UriKind.Absolute, out var uri) && uri.AbsolutePath.StartsWith("/uploads/", StringComparison.OrdinalIgnoreCase))
        {
            path = uri.AbsolutePath;
        }
        else
        {
            return null;
        }

        var qIdx = path.IndexOfAny(['?', '#']);
        if (qIdx >= 0) path = path[..qIdx];
        return Uri.UnescapeDataString(path);
    }
}
