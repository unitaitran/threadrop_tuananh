using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public interface IAdminExceptionRepository
{
    Task<Proposal?> TopProposalAsync(int exceptionId, bool includeOrder);
    Task<OrderException?> FindAsync(int id);
    void ClearTrackedChanges(); Task SaveAsync();
}
public class AdminExceptionRepository(AppDb db) : IAdminExceptionRepository
{
    public Task<Proposal?> TopProposalAsync(int exceptionId, bool includeOrder)
    {
        var q = db.Proposals.AsQueryable();
        if (includeOrder) q = q.Include(p => p.Exception!).ThenInclude(e => e.Order);
        return q.Where(p => p.ExceptionId == exceptionId && (p.Decision == ProposalDecision.Pending || p.Decision == ProposalDecision.AwaitingCustomerConsent))
            .OrderByDescending(p => p.Confidence)
            .ThenBy(p => p.Rank)
            .ThenBy(p => p.Id)
            .FirstOrDefaultAsync();
    }
    public async Task<OrderException?> FindAsync(int id) => await db.Exceptions.FindAsync(id);
    public void ClearTrackedChanges() => db.ChangeTracker.Clear();
    public async Task SaveAsync() => await db.SaveChangesAsync();
}
