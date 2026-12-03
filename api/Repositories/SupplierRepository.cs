using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public record SupplierCount(int SupplierId, int Count, int OutOfStock);
public interface ISupplierRepository
{
    Task<List<Supplier>> ListAsync(); Task<List<SupplierCount>> CountsAsync(); Task<Supplier?> FindAsync(int id);
    Task<bool> CodeExistsAsync(string code); void Add(Supplier supplier); Task SaveAsync();
}
public class SupplierRepository(AppDb db) : ISupplierRepository
{
    public Task<List<Supplier>> ListAsync() => db.Suppliers.OrderBy(s => s.Id).ToListAsync();
    public Task<List<SupplierCount>> CountsAsync() => db.SupplierMappings.GroupBy(m => m.SupplierId).Select(g => new SupplierCount(g.Key, g.Count(), g.Count(m => !m.InStock))).ToListAsync();
    public async Task<Supplier?> FindAsync(int id) => await db.Suppliers.FindAsync(id);
    public Task<bool> CodeExistsAsync(string code) => db.Suppliers.AnyAsync(s => s.Code == code);
    public void Add(Supplier supplier) => db.Suppliers.Add(supplier);
    public async Task SaveAsync() => await db.SaveChangesAsync();
}
