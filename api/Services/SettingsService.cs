using System.Security.Claims;
using Threadrop.Api.Domain;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public class SettingsService(ISettingsRepository repository, Audit audit, StorageCleanup cleanup)
{
    public Task<ShopSettings> GetAsync() => repository.GetAsync();
    public async Task<ShopSettings> UpdateAsync(ShopSettings r, ClaimsPrincipal user)
    {

            var v = new Validator().Req("shopName", r.ShopName).Max("shopName", r.ShopName, 60).Req("contactEmail", r.ContactEmail).Email("contactEmail", r.ContactEmail)
                .Range("freeShippingThreshold", r.FreeShippingThreshold, 0, 10000).Range("standardShippingFee", r.StandardShippingFee, 0, 1000)
                .Range("expressShippingFee", r.ExpressShippingFee, 0, 1000).Range("taxRate", r.TaxRate, 0, 0.3m)
                .Must(r.EditWindowMinutes is >= 0 and <= 1440, "editWindowMinutes", "0–1440 phút")
                .Must(r.StandardDaysMin <= r.StandardDaysMax && r.StandardDaysMin >= 1, "standardDaysMin", "Khoảng ngày không hợp lệ")
                .Must(r.ExpressDaysMin <= r.ExpressDaysMax && r.ExpressDaysMin >= 1, "expressDaysMin", "Khoảng ngày không hợp lệ")
                .Must(r.LateAfterDays is >= 1 and <= 60, "lateAfterDays", "1–60 ngày")
                .Max("announcementText", r.AnnouncementText, 160).Max("heroTitle", r.HeroTitle, 120);
            if (Json.De<Dictionary<string, decimal>?>(r.StateTaxJson, null) is null && !string.IsNullOrWhiteSpace(r.StateTaxJson) && r.StateTaxJson != "{}") v.Add("stateTaxJson", "JSON dạng {\"CA\":0.0725}");
            v.ThrowIfInvalid();
            var s = await repository.GetAsync();
            var oldUrls = new[] { s.LogoUrl, s.HeroImageUrl, s.EditorialImageUrl };
            var before = Json.Ser(s);
            repository.CopyValues(s, r);
            s.Id = 1; s.UpdatedAt = DateTime.UtcNow;
            audit.Log(user.Actor(), "Settings", 1, "Cập nhật cài đặt", before, Json.Ser(s));
            await repository.SaveAsync();
            var newUrls = new HashSet<string>(new[] { s.LogoUrl, s.HeroImageUrl, s.EditorialImageUrl }.Where(u => !string.IsNullOrWhiteSpace(u))!, StringComparer.OrdinalIgnoreCase);
            await cleanup.DeleteIfUnusedAsync(oldUrls.Where(u => !string.IsNullOrWhiteSpace(u) && !newUrls.Contains(u!)));
            return s;
    }
}
