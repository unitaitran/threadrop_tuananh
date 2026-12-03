using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController, Route("api/admin/orders"), Tags("Admin · Orders"), Authorize(Policy = Policies.Fulfillment)]
public class AdminOrderDetailController(AdminOrderDetailService service) : ControllerBase
{
    [HttpGet("{id:int}")] public async Task<IActionResult> Get(int id) => Ok(await service.GetAsync(id));
    [HttpPost("{id:int}/emails/{emailId:int}/retry")] public async Task<IActionResult> RetryEmail(int id, int emailId) { await service.RetryEmailAsync(id, emailId); return NoContent(); }
}
