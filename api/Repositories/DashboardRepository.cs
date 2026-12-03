using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;

public record StatusCount(OrderStatus Key, int n);
public record ExceptionCount(ExceptionCode Key, int n);
public record IntentCount(string intent, int n);
public interface IDashboardRepository
{
    Task<ShopSettings> SettingsAsync(); Task<List<Order>> OrdersSinceAsync(DateTime since);
    Task<int> OrdersWithExceptionsAsync(List<int> ids); Task<List<ProposalDecision>> DecisionsAsync(DateTime from);
    Task<List<Order>> InProductionAsync(); Task<List<Order>> ShippedAsync(); Task<List<Supplier>> SuppliersAsync();
    Task<List<StatusCount>> StatusCountsAsync(); Task<List<ExceptionCount>> ExceptionCountsAsync(DateTime from); Task<int> OpenExceptionsAsync();
    Task<List<Conversation>> ConversationsAsync(DateTime from); Task<int> UnreadAsync(); Task<int> NeedHumanAsync();
    Task<List<IntentCount>> IntentsAsync(DateTime from); Task<int> LowConfidenceAsync(DateTime from);
}
public class DashboardRepository(AppDb db) : IDashboardRepository
{
    public Task<ShopSettings> SettingsAsync() => db.Settings.FirstAsync();
    public Task<List<Order>> OrdersSinceAsync(DateTime since) => db.Orders.Where(o => o.PlacedAt >= since).ToListAsync();
    public Task<int> OrdersWithExceptionsAsync(List<int> ids) => db.Exceptions.Where(e => ids.Contains(e.OrderId)).Select(e => e.OrderId).Distinct().CountAsync();
    public Task<List<ProposalDecision>> DecisionsAsync(DateTime from) => db.Proposals.Where(p => p.DecidedAt >= from && p.Decision != ProposalDecision.Pending).Select(p => p.Decision).ToListAsync();
    public Task<List<Order>> InProductionAsync() => db.Orders.Where(o => o.Status == OrderStatus.SentToSupplier).Include(o => o.Supplier).ToListAsync();
    public Task<List<Order>> ShippedAsync() => db.Orders.Where(o => o.ShippedAt != null && o.SentAt != null).ToListAsync();
    public Task<List<Supplier>> SuppliersAsync() => db.Suppliers.OrderBy(x => x.Id).ToListAsync();
    public Task<List<StatusCount>> StatusCountsAsync() => db.Orders.GroupBy(o => o.Status).Select(x => new StatusCount(x.Key, x.Count())).ToListAsync();
    public Task<List<ExceptionCount>> ExceptionCountsAsync(DateTime from) => db.Exceptions.Where(e => e.CreatedAt >= from).GroupBy(e => e.Code).Select(x => new ExceptionCount(x.Key, x.Count())).ToListAsync();
    public Task<int> OpenExceptionsAsync() => db.Exceptions.CountAsync(e => e.Status == ExceptionStatus.Open);
    public Task<List<Conversation>> ConversationsAsync(DateTime from) => db.Conversations.Where(c => c.CreatedAt >= from).ToListAsync();
    public Task<int> UnreadAsync() => db.Conversations.Where(c => c.Status == ConversationStatus.NeedsHuman).SumAsync(c => c.UnreadForStaff);
    public Task<int> NeedHumanAsync() => db.Conversations.CountAsync(c => c.Status == ConversationStatus.NeedsHuman);
    public async Task<List<IntentCount>> IntentsAsync(DateTime from)
    {
        var counts = await db.ChatMessages
            .Where(m => m.Sender == Sender.Bot && m.CreatedAt >= from && m.Intent != null && m.Intent != "greet")
            .GroupBy(m => m.Intent!)
            .Select(x => new IntentCount(x.Key, x.Count()))
            .ToListAsync();
        return counts.OrderByDescending(x => x.n).Take(6).ToList();
    }
    public Task<int> LowConfidenceAsync(DateTime from) => db.ChatMessages.CountAsync(m => m.Sender == Sender.Bot && m.CreatedAt >= from && m.Confidence < 0.6);
}
