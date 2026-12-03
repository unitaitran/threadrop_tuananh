using Threadrop.Api.Domain;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public class AdminExceptionReadService(IAdminExceptionReadRepository repo)
{
    public async Task<object> ListAsync(string? code, string? status)
    {
        var list = await repo.ListAsync(code, status);
        return list.Select(e =>
        {
            var line = e.Order!.Lines.FirstOrDefault(l => l.Id == e.OrderLineId) ?? e.Order.Lines.FirstOrDefault();
            var openProposals = e.Proposals
                .Where(p => p.Decision is ProposalDecision.Pending or ProposalDecision.AwaitingCustomerConsent)
                .OrderByDescending(p => p.Confidence)
                .ThenBy(p => p.Rank)
                .ThenBy(p => p.Id)
                .ToList();
            var top = openProposals.FirstOrDefault();
            var topChanges = top is null ? null : Json.De(top.ChangesJson, new List<Change>());
            var isActionable = topChanges != null && topChanges.Count > 0 && !topChanges.All(c => c.Field == "none");
            var hasConsent = top != null && (!top.NeedsCustomerConsent || top.ConsentRequests.Any(c => c.Status == ConsentStatus.Approved));
            var isMutable = topChanges != null && OrderService.CanApplyProposal(e.Order, topChanges);
            var eligibleForBulk = top != null && isActionable && hasConsent && isMutable;

            return new { e.Id, e.OrderId, orderCode = e.Order.Code, code = e.Code, status = e.Status, e.DueAt, e.CreatedAt, e.Detail, e.Source,
                summary = e.Code == ExceptionCode.ADDRESS_INVALID ? $"{e.Order.City}, {e.Order.State} · {e.Detail}" : e.Code is ExceptionCode.CUSTOMER_REQUEST or ExceptionCode.ARTWORK_ISSUE or ExceptionCode.SUPPLIER_REJECTED ? e.Detail : $"{line?.ProductName} · {line?.Color} · {line?.Size}",
                proposalCount = openProposals.Count,
                top = top is null ? null : new {
                    top.Id,
                    top.Title,
                    top.Reason,
                    top.GroupKey,
                    top.Confidence,
                    top.CostDelta,
                    top.PriceDelta,
                    isActionable,
                    top.NeedsCustomerConsent,
                    eligibleForBulk,
                    bulkReason = !eligibleForBulk ? (!isActionable ? "Phương án chờ cần xử lý tay" : !hasConsent ? "Cần khách đồng ý trước khi duyệt" : !isMutable ? "Đơn đã gửi xưởng hoặc đã khoá" : null) : null
                }
            };
        });
    }
    public async Task<object> GetAsync(int id)
    {
        var e = await repo.FindAsync(id) ?? throw AppException.NotFound("Exception"); var o = e.Order!;
        var line = o.Lines.FirstOrDefault(l => l.Id == e.OrderLineId) ?? o.Lines.First();
        var history = await repo.HistoryAsync(o.Id); var conv = await repo.ConversationAsync(e.ConversationId, o.Id);
        var top = e.Proposals
            .Where(p => p.Decision is ProposalDecision.Pending or ProposalDecision.AwaitingCustomerConsent)
            .OrderByDescending(p => p.Confidence)
            .ThenBy(p => p.Rank)
            .ThenBy(p => p.Id)
            .FirstOrDefault();
        var sameGroup = top is null ? 0 : await repo.SameGroupAsync(top.GroupKey, e.Id);

        return new {
            e.Id, code = e.Code, status = e.Status, e.Detail, e.Source, e.CustomerText, e.DueAt, e.CreatedAt, e.ResolvedAt,
            order = new { o.Id, o.Code, name = o.CustomerName, o.Email, status = o.Status, supplier = o.Supplier?.Name, o.Total, o.EditableUntil, address = $"{o.Address1}, {o.City} {o.State} {o.Zip}", o.Address1, o.City, o.State, o.Zip },
            line = new { line.Id, line.ProductName, line.Sku, line.BlankName, line.Color, line.Size, line.Qty, line.UnitPrice },
            proposals = e.Proposals
                .OrderBy(p => p.Decision is ProposalDecision.Pending or ProposalDecision.AwaitingCustomerConsent ? 0 : 1)
                .ThenByDescending(p => p.Confidence)
                .ThenBy(p => p.Rank)
                .ThenBy(p => p.Id)
                .Select(p => {
                var topChanges = Json.De(p.ChangesJson, new List<Change>());
                var isActionable = topChanges.Count > 0 && !topChanges.All(c => c.Field == "none");
                var consentReqs = p.ConsentRequests.OrderByDescending(c => c.CreatedAt).ToList();
                var latestConsent = consentReqs.FirstOrDefault();
                var hasApprovedConsent = consentReqs.Any(c => c.Status == ConsentStatus.Approved);
                var isMutable = OrderService.CanApplyProposal(o, topChanges);
                var eligibleForBulk = p.Decision is ProposalDecision.Pending or ProposalDecision.AwaitingCustomerConsent && isActionable && (!p.NeedsCustomerConsent || hasApprovedConsent) && isMutable;

                return new {
                    p.Id,
                    p.Rank,
                    p.Title,
                    changes = topChanges,
                    p.Reason,
                    p.Confidence,
                    p.CostDelta,
                    p.PriceDelta,
                    isActionable,
                    p.NeedsCustomerConsent,
                    p.CustomerMessage,
                    decision = p.Decision.ToString(),
                    p.DecidedBy,
                    p.DecidedAt,
                    p.RejectReason,
                    p.GroupKey,
                    eligibleForBulk,
                    bulkReason = !eligibleForBulk ? (!isActionable ? "Phương án chờ cần xử lý tay" : (p.NeedsCustomerConsent && !hasApprovedConsent) ? "Cần khách đồng ý trước khi duyệt" : !isMutable ? "Đơn đã gửi xưởng hoặc đã khoá" : null) : null,
                    evidence = p.Evidence.Select(ev => new {
                        ev.Id,
                        ev.Kind,
                        snapshot = Json.De<object?>(ev.SnapshotJson, null),
                        ev.CreatedAt
                    }),
                    consentRequests = consentReqs.Select(c => new {
                        c.Id,
                        status = c.Status.ToString(),
                        c.Token,
                        c.ExpiresAt,
                        c.CreatedAt,
                        c.RespondedAt,
                        c.RespondedFrom
                    }),
                    consentStatus = !p.NeedsCustomerConsent ? "NotRequired" : latestConsent?.Status.ToString() ?? "NotRequested",
                    latestConsent = latestConsent is null ? null : new {
                        latestConsent.Id,
                        status = latestConsent.Status.ToString(),
                        latestConsent.Token,
                        latestConsent.ExpiresAt,
                        latestConsent.CreatedAt,
                        latestConsent.RespondedAt,
                        latestConsent.RespondedFrom
                    }
                };
            }),
            history,
            conversation = conv,
            sameGroup
        };
    }
}
