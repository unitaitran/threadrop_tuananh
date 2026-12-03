using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public interface IBlankRepository
{
    Task<List<Blank>> ListAsync(); Task<Blank?> FindAsync(int id); Task<bool> CodeExistsAsync(string code, int id);
    Task<bool> IsUsedAsync(int id); Task RemoveMappingsAsync(int id); void Add(Blank blank); void Remove(Blank blank); Task SaveAsync();
}
public class BlankRepository(AppDb db) : IBlankRepository
{
    public Task<List<Blank>> ListAsync() => db.Blanks.Where(b => b.IsActive).OrderBy(b => b.Kind).ThenBy(b => b.Code).ToListAsync();
    public async Task<Blank?> FindAsync(int id) => await db.Blanks.FindAsync(id);
    public Task<bool> CodeExistsAsync(string code, int id) => db.Blanks.AnyAsync(x => x.Code == code && x.Id != id);
    public Task<bool> IsUsedAsync(int id) => db.Variants.AnyAsync(v => v.BlankId == id);
    public async Task RemoveMappingsAsync(int id) => db.SupplierMappings.RemoveRange(await db.SupplierMappings.Where(m => m.BlankId == id).ToListAsync());
    public void Add(Blank blank) => db.Blanks.Add(blank); public void Remove(Blank blank) => db.Blanks.Remove(blank);
    public async Task SaveAsync() => await db.SaveChangesAsync();
}
