using Threadrop.Api.Domain;
using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public class DashboardService(IDashboardRepository repository)
{
    public async Task<object> GetAsync(int days)
    {

            days = Math.Clamp(days, 1, 90);
            var now = DateTime.UtcNow;
            var from = now.Date.AddDays(-(days - 1));
            var prevFrom = from.AddDays(-days);
            var s = await repository.SettingsAsync();

            var orders = await repository.OrdersSinceAsync(prevFrom);
            var cur = orders.Where(o => o.PlacedAt >= from).ToList();
            var prev = orders.Where(o => o.PlacedAt < from).ToList();
            bool Paid(OrderStatus st) => st is not (OrderStatus.Cancelled or OrderStatus.Refunded);
            var revenue = cur.Where(o => Paid(o.Status)).Sum(o => o.Total);
            var prevRevenue = prev.Where(o => Paid(o.Status)).Sum(o => o.Total);
            var curIds = cur.Select(o => o.Id).ToList();
            var withEx = await repository.OrdersWithExceptionsAsync(curIds);
            var decided = await repository.DecisionsAsync(from);
            double Pct(int n, int d) => d == 0 ? 0 : Math.Round(n * 100.0 / d, 1);

            var inProd = await repository.InProductionAsync();
            var lateList = inProd.Where(o => o.SentAt is not null && (now - o.SentAt.Value).TotalDays > (o.Supplier?.ProductionDays ?? s.LateAfterDays)).ToList();
            var shipped = await repository.ShippedAsync();
            var suppliers = await repository.SuppliersAsync();
            var lateBySupplier = suppliers.Select(sp =>
            {
                var prod = inProd.Where(o => o.SupplierId == sp.Id).ToList();
                var late = lateList.Where(o => o.SupplierId == sp.Id).ToList();
                var oldest = late.OrderBy(o => o.SentAt).FirstOrDefault();
                var sh = shipped.Where(o => o.SupplierId == sp.Id).Select(o => (o.ShippedAt!.Value - o.SentAt!.Value).TotalDays).ToList();
                return new
                {
                    supplier = sp.Name, inProduction = prod.Count, late = late.Count, lateRate = Pct(late.Count, prod.Count),
                    avgDays = sh.Count == 0 ? (double?)null : Math.Round(sh.Average(), 1),
                    oldest = oldest is null ? null : new { oldest.Id, oldest.Code, days = (int)(now - oldest.SentAt!.Value).TotalDays },
                };
            });

            var statusCounts = await repository.StatusCountsAsync();
            var exByType = await repository.ExceptionCountsAsync(from);
            var openEx = await repository.OpenExceptionsAsync();

            var convs = await repository.ConversationsAsync(from);
            var unread = await repository.UnreadAsync();
            var needHuman = await repository.NeedHumanAsync();
            var intents = await repository.IntentsAsync(from);
            var lowConf = await repository.LowConfidenceAsync(from);
            var byDay = Enumerable.Range(0, days).Select(i => from.AddDays(i)).Select(d => new
            {
                date = d, orders = cur.Count(o => o.PlacedAt.Date == d), revenue = cur.Where(o => o.PlacedAt.Date == d && Paid(o.Status)).Sum(o => o.Total),
            });

            return new
            {
                days, closedAt = now, from,
                kpi = new
                {
                    orders = cur.Count, ordersPrev = prev.Count,
                    revenue, revenuePrev = prevRevenue,
                    exceptionRate = Pct(withEx, cur.Count), openExceptions = openEx,
                    aiApproved = Pct(decided.Count(d => d == ProposalDecision.Approved), decided.Count),
                    aiEdited = Pct(decided.Count(d => d == ProposalDecision.EditedApproved), decided.Count),
                    aiRejected = Pct(decided.Count(d => d == ProposalDecision.Rejected), decided.Count),
                    aiDecided = decided.Count,
                    late = lateList.Count, lateAfterDays = s.LateAfterDays,
                    unread, needHuman,
                },
                statusCounts = Enum.GetValues<OrderStatus>().Select(st => new { status = st.ToString(), n = statusCounts.FirstOrDefault(x => x.Key == st)?.n ?? 0 }),
                exceptionsByType = Enum.GetValues<ExceptionCode>().Select(c => new { code = c.ToString(), n = exByType.FirstOrDefault(x => x.Key == c)?.n ?? 0 }).OrderByDescending(x => x.n),
                lateBySupplier, byDay,
            };
    }
}
