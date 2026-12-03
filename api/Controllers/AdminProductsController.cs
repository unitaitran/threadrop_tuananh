using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController, Route("api/admin/products"), Tags("Admin · Catalog"), Authorize(Policy = Policies.Catalog)]
public class AdminProductsController(AdminProductService service) : ControllerBase
{
    [HttpGet, Authorize(Policy = Policies.Staff)] public async Task<IActionResult> List(string? q, string? type, bool? visible) => Ok(await service.ListAsync(q, type, visible));
    [HttpGet("{id:int}"), Authorize(Policy = Policies.Staff)] public async Task<IActionResult> Get(int id) => Ok(await service.GetAsync(id));
    [HttpPost] public async Task<IActionResult> Create(ProductIn r) { var p = await service.CreateAsync(r, User); return Created($"/api/admin/products/{p.Id}", new { p.Id, p.Slug }); }
    [HttpPut("{id:int}")] public async Task<IActionResult> Update(int id, ProductIn r) { var p = await service.UpdateAsync(id, r, User); return Ok(new { p.Id, p.Slug }); }
    [HttpPost("{id:int}/publish")] public async Task<IActionResult> Publish(int id) { await service.PublishAsync(id, User); return NoContent(); }
    [HttpPatch("{id:int}/visibility")] public async Task<IActionResult> Visibility(int id, VisibilityIn r) { await service.SetVisibilityAsync(id, r, User); return NoContent(); }
    [HttpDelete("{id:int}")] public async Task<IActionResult> Delete(int id) { await service.DeleteAsync(id, User); return NoContent(); }
}
