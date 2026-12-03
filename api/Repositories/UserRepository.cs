using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;

namespace Threadrop.Api.Repositories;

public interface IUserRepository
{
    Task<User?> FindByEmailAsync(string email);
    Task<User?> FindByIdAsync(int id);
    Task<User?> FindByInviteTokenAsync(string token);
    Task AddAsync(User user);
    Task<List<User>> ListStaffAsync(string? role);
    Task SaveAsync();
}

public class UserRepository(AppDb db) : IUserRepository
{
    public Task<User?> FindByEmailAsync(string email) => db.Users.FirstOrDefaultAsync(x => x.Email == email);
    public async Task<User?> FindByIdAsync(int id) => await db.Users.FindAsync(id);
    public Task<User?> FindByInviteTokenAsync(string token) => db.Users.FirstOrDefaultAsync(x => x.InviteToken == token);
    public Task<List<User>> ListStaffAsync(string? role)
    {
        var query = db.Users.AsQueryable();
        query = Enum.TryParse<Role>(role, out var parsed) ? query.Where(u => u.Role == parsed) : query.Where(u => u.Role != Role.Customer);
        return query.OrderBy(u => u.Role).ThenBy(u => u.Email).ToListAsync();
    }
    public async Task SaveAsync() => await db.SaveChangesAsync();
    public async Task AddAsync(User user)
    {
        db.Users.Add(user);
        await db.SaveChangesAsync();
    }
}
