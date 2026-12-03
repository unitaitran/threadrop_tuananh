using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController, Route("api/admin/orders"), Tags("Admin · Orders"), Authorize(Policy = Policies.Fulfillment)]
public class AdminOrderActionsController(AdminOrderMutationService service, StripePaymentService payments) : ControllerBase
{
    [HttpPost("{id:int}/lines/{lineId:int}/designs"), IgnoreAntiforgeryToken, RequestSizeLimit(110_000_000)]
    public async Task<IActionResult> SetDesign(int id, int lineId) { if (!Request.HasFormContentType) throw AppException.Bad("Gửi multipart/form-data với field 'file' và 'placement'"); return Ok(await service.SetDesignAsync(id, lineId, await Request.ReadFormAsync(), User)); }
    [HttpDelete("{id:int}/lines/{lineId:int}/designs/{designId:int}")] public async Task<IActionResult> RemoveDesign(int id, int lineId, int designId) { await service.RemoveDesignAsync(id, lineId, designId, User); return NoContent(); }
    [HttpPost("approve")] public async Task<IActionResult> Approve(IdsIn r) => Ok(await service.ApproveAsync(r, User));
    [HttpPatch("{id:int}")] public async Task<IActionResult> Update(int id, OrderPatchIn r) => Ok(await service.UpdateAsync(id, r, User));
    [HttpPost("{id:int}/status")] public async Task<IActionResult> Status(int id, StatusIn r) => Ok(await service.StatusAsync(id, r, User));
    [HttpPost("{id:int}/recheck")] public async Task<IActionResult> Recheck(int id) => Ok(await service.RecheckAsync(id, User));
    [HttpPost("{id:int}/send")] public async Task<IActionResult> Send(int id) => Ok(await service.SendAsync(id, User));
    [HttpPost("bulk-send")] public async Task<IActionResult> BulkSend(IdsIn r) => Ok(await service.BulkSendAsync(r, User));
    [HttpPost("{id:int}/refund")] public async Task<IActionResult> Refund(int id, RefundOrderIn r, CancellationToken ct) => Ok(await payments.RefundOrderAsync(id, r, User, ct));
    [HttpGet("{id:int}/supplier-file")] public async Task<IActionResult> SupplierFile(int id) { var file = await service.SupplierFileAsync(id); return File(file.Data, "text/csv", file.Name); }
}
