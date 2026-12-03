using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController, Route("api/admin/dashboard"), Tags("Admin · Settings"), Authorize(Policy = Policies.OpsOrAdmin)]
public class DashboardController(DashboardService service) : ControllerBase
{
    [HttpGet] public async Task<IActionResult> Get(int days = 7) => Ok(await service.GetAsync(days));
}
