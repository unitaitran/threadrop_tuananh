using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public record ExceptionHistory(DateTime At, string Actor, string Action);
public record ExceptionConversation(int Id, string? BotSummary);
public interface IAdminExceptionReadRepository
{
    Task<List<OrderException>> ListAsync(string? code, string? status);
    Task<OrderException?> FindAsync(int id);
    Task<List<ExceptionHistory>> HistoryAsync(int orderId);
    Task<ExceptionConversation?> ConversationAsync(int? conversationId, int orderId);
    Task<int> SameGroupAsync(string groupKey, int exceptionId);
}
public class AdminExceptionReadRepository(AppDb db) : IAdminExceptionReadRepository
{
    public async Task<List<OrderException>> ListAsync(string? code, string? status)
    {
        var q = db.Exceptions.Include(e => e.Order!).ThenInclude(o => o.Lines).Include(e => e.Order!).ThenInclude(o => o.Exceptions).Include(e => e.Proposals).ThenInclude(p => p.ConsentRequests).AsQueryable();
        q = status == "all" ? q : status == "closed" ? q.Where(e => e.Status != ExceptionStatus.Open) : q.Where(e => e.Status == ExceptionStatus.Open);
        if (Enum.TryParse<ExceptionCode>(code, true, out var c)) q = q.Where(e => e.Code == c);
        return await q.OrderBy(e => e.DueAt).Take(300).ToListAsync();
    }
    public Task<OrderException?> FindAsync(int id) => db.Exceptions
        .Include(x => x.Proposals).ThenInclude(p => p.Evidence)
        .Include(x => x.Proposals).ThenInclude(p => p.ConsentRequests)
        .Include(x => x.Order!).ThenInclude(o => o.Lines)
        .Include(x => x.Order!).ThenInclude(o => o.Exceptions)
        .Include(x => x.Order!).ThenInclude(o => o.Supplier)
        .FirstOrDefaultAsync(x => x.Id == id);
    public Task<List<ExceptionHistory>> HistoryAsync(int orderId) => db.AuditLogs.Where(a => a.Entity == "Order" && a.EntityId == orderId.ToString()).OrderByDescending(a => a.At).Select(a => new ExceptionHistory(a.At, a.Actor, a.Action)).ToListAsync();
    public Task<ExceptionConversation?> ConversationAsync(int? conversationId, int orderId) => db.Conversations.Where(c => c.Id == conversationId || c.OrderId == orderId).Select(c => new ExceptionConversation(c.Id, c.BotSummary)).FirstOrDefaultAsync();
    public Task<int> SameGroupAsync(string groupKey, int exceptionId) => db.Proposals.CountAsync(p => p.GroupKey == groupKey && (p.Decision == ProposalDecision.Pending || p.Decision == ProposalDecision.AwaitingCustomerConsent) && p.ExceptionId != exceptionId && p.Exception!.Status == ExceptionStatus.Open);
}
