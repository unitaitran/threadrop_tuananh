using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController]
[Route("api/admin/discounts")]
[Tags("Admin · Settings")]
[Authorize(Policy = Policies.Staff)]
public class DiscountsController(DiscountService service) : ControllerBase
{
    [HttpGet] public async Task<IActionResult> List() => Ok(await service.ListAsync());
    [HttpPost, Authorize(Policy = Policies.Admin)] public async Task<IActionResult> Create(DiscountIn r) => Ok(await service.CreateAsync(r));
    [HttpPut("{id:int}"), Authorize(Policy = Policies.Admin)] public async Task<IActionResult> Update(int id, DiscountIn r) => Ok(await service.UpdateAsync(id, r));
    [HttpDelete("{id:int}"), Authorize(Policy = Policies.Admin)] public async Task<IActionResult> Delete(int id) { await service.DeleteAsync(id); return NoContent(); }
}
