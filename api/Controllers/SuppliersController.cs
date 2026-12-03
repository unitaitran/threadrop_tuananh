using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController, Route("api/admin/suppliers"), Tags("Admin · Catalog"), Authorize(Policy = Policies.Staff)]
public class SuppliersController(SupplierService service) : ControllerBase
{
    [HttpGet] public async Task<IActionResult> List() => Ok(await service.ListAsync());
    [HttpPost, Authorize(Policy = Policies.OpsOrAdmin)] public async Task<IActionResult> Create(SupplierIn r) { var s = await service.CreateAsync(r); return Created($"/api/admin/suppliers/{s.Id}", s); }
    [HttpPut("{id:int}"), Authorize(Policy = Policies.OpsOrAdmin)] public async Task<IActionResult> Update(int id, SupplierIn r) => Ok(await service.UpdateAsync(id, r, User));
}
