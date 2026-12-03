using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public interface ICustomerOrderRepository
{
    Task<List<Order>> ListAsync(int? customerId, string? email);
}
public class CustomerOrderRepository(AppDb db) : ICustomerOrderRepository
{
    public Task<List<Order>> ListAsync(int? customerId, string? email) => db.Orders.AsNoTracking().Include(o => o.Lines)
        .Where(o => o.CustomerId == customerId || o.Email == email).OrderByDescending(o => o.PlacedAt).ToListAsync();
}
