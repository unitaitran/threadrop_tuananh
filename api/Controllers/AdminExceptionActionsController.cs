using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;

[ApiController, Route("api/admin/exceptions"), Tags("Admin · Exceptions"), Authorize(Policy = Policies.Fulfillment)]
public class AdminExceptionActionsController(AdminExceptionService service) : ControllerBase
{
    [HttpPost("proposals/{id:int}/approve")] public async Task<IActionResult> Approve(int id, OrderService.ApproveIn r) => Ok(await service.ApproveAsync(id, r, User));
    [HttpPost("proposals/{id:int}/reject")] public async Task<IActionResult> Reject(int id, RejectIn r) { await service.RejectAsync(id, r, User); return NoContent(); }
    [HttpPost("proposals/{id:int}/request-consent")] public async Task<IActionResult> RequestConsent(int id) => Ok(await service.RequestConsentAsync(id, User));
    [HttpPost("bulk-approve")] public async Task<IActionResult> BulkApprove(IdsIn r) => Ok(await service.BulkApproveAsync(r, User));
    [HttpPost("bulk-reject")] public async Task<IActionResult> BulkReject(AdminOrderEndpoints.BulkRejectIn r) { await service.BulkRejectAsync(r, User); return NoContent(); }
    [HttpPost("{id:int}/regenerate")] public async Task<IActionResult> Regenerate(int id) => Ok(new { count = await service.RegenerateAsync(id) });
    [HttpPost("{id:int}/dismiss")] public async Task<IActionResult> Dismiss(int id, DismissIn r) { await service.DismissAsync(id, r, User); return NoContent(); }
}
