using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public interface IAdminOrderNoteRepository { Task<Order?> FindAsync(int id); Task SaveAsync(); }
public class AdminOrderNoteRepository(AppDb db) : IAdminOrderNoteRepository
{
    public async Task<Order?> FindAsync(int id) => await db.Orders.FindAsync(id);
    public async Task SaveAsync() => await db.SaveChangesAsync();
}
