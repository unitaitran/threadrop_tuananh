using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController, Route("api/admin/mappings"), Tags("Admin · Catalog"), Authorize(Policy = Policies.Staff)]
public class SupplierMappingsController(SupplierMappingService service) : ControllerBase
{
    [HttpGet] public async Task<IActionResult> Search(int? supplierId, int? blankId, int? productId, bool? outOfStock, string? q) => Ok(await service.SearchAsync(supplierId, blankId, productId, outOfStock, q));
    [HttpPost, Authorize(Policy = Policies.OpsOrAdmin)] public async Task<IActionResult> Create(MappingIn r) => Ok(new { id = await service.CreateAsync(r, User) });
    [HttpPut("{id:int}"), Authorize(Policy = Policies.OpsOrAdmin)] public async Task<IActionResult> Update(int id, MappingIn r) { await service.UpdateAsync(id, r, User); return NoContent(); }
    [HttpDelete("{id:int}"), Authorize(Policy = Policies.OpsOrAdmin)] public async Task<IActionResult> Delete(int id) { await service.DeleteAsync(id); return NoContent(); }
    [HttpGet("export.csv")] public async Task<IActionResult> Export(int? supplierId) => File(await service.ExportAsync(supplierId), "text/csv", "supplier-mappings.csv");
    [HttpPost("import"), Authorize(Policy = Policies.OpsOrAdmin), IgnoreAntiforgeryToken]
    public async Task<IActionResult> Import()
    {
        string text;
        if (Request.HasFormContentType && Request.Form.Files.Count > 0) { using var sr = new StreamReader(Request.Form.Files[0].OpenReadStream()); text = await sr.ReadToEndAsync(); }
        else { using var sr = new StreamReader(Request.Body); text = await sr.ReadToEndAsync(); }
        return Ok(await service.ImportAsync(text, User));
    }
}
