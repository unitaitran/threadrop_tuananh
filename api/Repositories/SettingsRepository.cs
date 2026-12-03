using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public interface ISettingsRepository
{
    Task<ShopSettings> GetAsync();
    void CopyValues(ShopSettings target, ShopSettings source);
    Task SaveAsync();
}
public class SettingsRepository(AppDb db) : ISettingsRepository
{
    public Task<ShopSettings> GetAsync() => db.Settings.FirstAsync();
    public void CopyValues(ShopSettings target, ShopSettings source) => db.Entry(target).CurrentValues.SetValues(source);
    public async Task SaveAsync() => await db.SaveChangesAsync();
}
