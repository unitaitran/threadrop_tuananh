using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController, Route("api/admin"), Tags("Admin · Orders"), Authorize(Policy = Policies.Staff)]
public class AdminOverviewController(AdminOverviewService service) : ControllerBase
{
    [HttpGet("meta")] public async Task<IActionResult> Meta() => Ok(await service.MetaAsync());
    [HttpGet("audit")] public async Task<IActionResult> Audit(string? entity, string? entityId, int take = 100) => Ok(await service.AuditAsync(entity, entityId, take));
}
