using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public record OrderSearch(string? Status, int? SupplierId, string? ExceptionCode, DateTime? From, DateTime? To, string? Search);
public record OrderStatusCount(OrderStatus status, int n);
public interface IAdminOrderListRepository
{
    Task<List<OrderStatusCount>> CountsAsync(OrderSearch filter); Task<int> CountAsync(OrderSearch filter);
    Task<List<Order>> PageAsync(OrderSearch filter, string? sort, int page, int pageSize);
    Task<Dictionary<int, Variant>> VariantsAsync(List<int> ids); Task<List<int>> ChatOrderIdsAsync(List<int> ids); Task<int> ApprovableAsync();
    Task<List<Order>> ExportAsync(OrderSearch filter);
}
public class AdminOrderListRepository(AppDb db) : IAdminOrderListRepository
{
    private IQueryable<Order> Filter(OrderSearch f, bool ignoreStatus = false)
    {
        var q = db.Orders.AsQueryable(); var status = ignoreStatus ? null : f.Status;
        if (!string.IsNullOrWhiteSpace(status) && status != "all")
        {
            if (status == "CancelledRefunded") q = q.Where(o => o.Status == OrderStatus.Cancelled || o.Status == OrderStatus.Refunded);
            else if (Enum.TryParse<OrderStatus>(status, true, out var s)) q = q.Where(o => o.Status == s);
        }
        if (f.SupplierId is not null) q = q.Where(o => o.SupplierId == f.SupplierId);
        if (Enum.TryParse<ExceptionCode>(f.ExceptionCode, true, out var c)) q = q.Where(o => o.Exceptions.Any(e => e.Code == c && e.Status == ExceptionStatus.Open));
        if (f.From is not null) q = q.Where(o => o.PlacedAt >= f.From.Value.ToUniversalTime());
        if (f.To is not null) q = q.Where(o => o.PlacedAt < f.To.Value.ToUniversalTime().AddDays(1));
        if (!string.IsNullOrWhiteSpace(f.Search)) { var t = f.Search.Trim().ToLower(); q = q.Where(o => o.Code.ToLower().Contains(t) || o.Email.Contains(t) || (o.FirstName + " " + o.LastName).ToLower().Contains(t) || o.Lines.Any(l => l.Sku.ToLower().Contains(t))); }
        return q;
    }
    public Task<List<OrderStatusCount>> CountsAsync(OrderSearch f) => Filter(f, true).GroupBy(o => o.Status).Select(x => new OrderStatusCount(x.Key, x.Count())).ToListAsync();
    public Task<int> CountAsync(OrderSearch f) => Filter(f).CountAsync();
    public Task<List<Order>> PageAsync(OrderSearch f, string? sort, int page, int pageSize)
    {
        var q = Filter(f); q = sort switch { "date_asc" => q.OrderBy(o => o.PlacedAt), "code_asc" => q.OrderBy(o => o.Code), "code_desc" => q.OrderByDescending(o => o.Code), "items_desc" => q.OrderByDescending(o => o.Lines.Sum(l => l.Qty)).ThenByDescending(o => o.PlacedAt), "items_asc" => q.OrderBy(o => o.Lines.Sum(l => l.Qty)).ThenByDescending(o => o.PlacedAt), _ => q.OrderByDescending(o => o.PlacedAt) };
        return q.Skip((page - 1) * pageSize).Take(pageSize).Include(o => o.Supplier).Include(o => o.Exceptions).Include(o => o.Lines).ThenInclude(l => l.Designs).AsSplitQuery().ToListAsync();
    }
    public Task<Dictionary<int, Variant>> VariantsAsync(List<int> ids) => db.Variants.Where(v => ids.Contains(v.Id)).Include(v => v.Product!).ThenInclude(p => p.Images).Include(v => v.Blank).ToDictionaryAsync(v => v.Id);
    public Task<List<int>> ChatOrderIdsAsync(List<int> ids) => db.Conversations.Where(c => c.OrderId != null && ids.Contains(c.OrderId.Value)).Select(c => c.OrderId!.Value).ToListAsync();
    public Task<int> ApprovableAsync() => db.Orders.CountAsync(o => o.Status == OrderStatus.NeedReview && !o.Exceptions.Any(e => e.Status == ExceptionStatus.Open));
    public Task<List<Order>> ExportAsync(OrderSearch f) => Filter(f).Include(o => o.Lines).Include(o => o.Supplier).Include(o => o.Exceptions).OrderByDescending(o => o.PlacedAt).ToListAsync();
}
