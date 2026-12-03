using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Domain;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController]
[Route("api/admin/settings")]
[Tags("Admin · Settings")]
[Authorize(Policy = Policies.Staff)]
public class SettingsController(SettingsService service) : ControllerBase
{
    [HttpGet] public async Task<IActionResult> Get() => Ok(await service.GetAsync());
    [HttpPut, Authorize(Policy = Policies.Admin)] public async Task<IActionResult> Update(ShopSettings settings) => Ok(await service.UpdateAsync(settings, User));
}
