using System.Security.Claims;
using Threadrop.Api.Domain;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public class AdminExceptionService(IAdminExceptionRepository repository, OrderService orders, ExceptionAgent agent)
{
    public async Task<object> ApproveAsync(int id, OrderService.ApproveIn request, ClaimsPrincipal user)
    {
        var order = await orders.ApproveAsync(id, request, user.Actor()); return new { order.Id, order.Code, status = order.Status };
    }
    public Task RejectAsync(int id, RejectIn request, ClaimsPrincipal user) => orders.RejectAsync(id, request.Reason, user.Actor());
    public async Task<object> RequestConsentAsync(int id, ClaimsPrincipal user)
    {
        var consent = await orders.RequestConsentAsync(id, user.Actor());
        return new { consent.Id, consent.Token, status = consent.Status.ToString(), consent.ExpiresAt };
    }
    public async Task<object> BulkApproveAsync(IdsIn request, ClaimsPrincipal user)
    {
        var results = new List<object>();
        foreach (var id in request.Ids.Distinct())
        {
            var top = await repository.TopProposalAsync(id, true);
            if (top is null) { results.Add(new { exceptionId = id, ok = false, error = "Không có đề xuất" }); continue; }
            try { await orders.ApproveAsync(top.Id, new OrderService.ApproveIn(null, true, null, null), user.Actor()); results.Add(new { exceptionId = id, ok = true, error = (string?)null }); }
            catch (AppException e) { results.Add(new { exceptionId = id, ok = false, error = (string?)(e.Title + (e.Detail is null ? "" : ": " + e.Detail)) }); repository.ClearTrackedChanges(); }
        }
        return results;
    }
    public async Task BulkRejectAsync(AdminOrderEndpoints.BulkRejectIn request, ClaimsPrincipal user)
    {
        foreach (var id in request.Ids.Distinct()) { var top = await repository.TopProposalAsync(id, false); if (top is not null) await orders.RejectAsync(top.Id, request.Reason, user.Actor()); }
    }
    public async Task<int> RegenerateAsync(int id)
    {
        var e = await repository.FindAsync(id) ?? throw AppException.NotFound("Exception");
        if (e.Status != ExceptionStatus.Open) throw AppException.Conflict("Exception đã đóng");
        var list = await agent.RunAsync(id); await repository.SaveAsync(); return list.Count;
    }
    public async Task DismissAsync(int id, DismissIn request, ClaimsPrincipal user)
    {
        new Validator().Req("note", request.Note, "Ghi chú cách đã xử lý").ThrowIfInvalid(); await orders.DismissAsync(id, request.Note, user.Actor());
    }
}
