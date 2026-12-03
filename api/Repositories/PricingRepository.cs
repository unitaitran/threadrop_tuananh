using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;

namespace Threadrop.Api.Repositories;

public interface IPricingRepository
{
    Task<ShopSettings?> GetSettingsAsync();
    Task<Dictionary<int, Variant>> GetVariantsAsync(List<int> ids);
    Task<DiscountCode?> GetActiveDiscountAsync(string code);
}
public class PricingRepository(AppDb db) : IPricingRepository
{
    public Task<ShopSettings?> GetSettingsAsync() => db.Settings.FirstOrDefaultAsync();
    public Task<Dictionary<int, Variant>> GetVariantsAsync(List<int> ids) => db.Variants.Include(v => v.Product!).ThenInclude(p => p.Images).Include(v => v.Blank)
        .Where(v => ids.Contains(v.Id)).ToDictionaryAsync(v => v.Id);
    public Task<DiscountCode?> GetActiveDiscountAsync(string code) => db.DiscountCodes.FirstOrDefaultAsync(d => d.Code == code && d.IsActive);
}
