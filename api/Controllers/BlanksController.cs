using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController, Route("api/admin/blanks"), Tags("Admin · Catalog"), Authorize(Policy = Policies.Staff)]
public class BlanksController(BlankService service) : ControllerBase
{
    [HttpGet] public async Task<IActionResult> List() => Ok(await service.ListAsync());
    [HttpPost, Authorize(Policy = Policies.OpsOrAdmin)] public async Task<IActionResult> Create(BlankIn r) { var b = await service.CreateAsync(r, User); return Created($"/api/admin/blanks/{b.Id}", b); }
    [HttpPut("{id:int}"), Authorize(Policy = Policies.OpsOrAdmin)] public async Task<IActionResult> Update(int id, BlankIn r) => Ok(await service.UpdateAsync(id, r, User));
    [HttpDelete("{id:int}"), Authorize(Policy = Policies.OpsOrAdmin)] public async Task<IActionResult> Delete(int id) { await service.DeleteAsync(id); return NoContent(); }
}
