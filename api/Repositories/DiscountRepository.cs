using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;

namespace Threadrop.Api.Repositories;

public interface IDiscountRepository
{
    Task<List<DiscountCode>> ListAsync();
    Task<DiscountCode?> FindAsync(int id);
    Task<bool> CodeExistsAsync(string code);
    void Add(DiscountCode discount);
    void Remove(DiscountCode discount);
    Task SaveAsync();
}
public class DiscountRepository(AppDb db) : IDiscountRepository
{
    public Task<List<DiscountCode>> ListAsync() => db.DiscountCodes.OrderBy(d => d.Code).ToListAsync();
    public async Task<DiscountCode?> FindAsync(int id) => await db.DiscountCodes.FindAsync(id);
    public Task<bool> CodeExistsAsync(string code) => db.DiscountCodes.AnyAsync(d => d.Code == code);
    public void Add(DiscountCode discount) => db.DiscountCodes.Add(discount);
    public void Remove(DiscountCode discount) => db.DiscountCodes.Remove(discount);
    public async Task SaveAsync() => await db.SaveChangesAsync();
}
