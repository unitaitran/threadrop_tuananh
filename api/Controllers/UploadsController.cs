using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController]
[Route("api/uploads")]
[Tags("Uploads")]
public class UploadsController(UploadService service) : ControllerBase
{
    [HttpPost, Authorize(Policy = Policies.Staff), IgnoreAntiforgeryToken]
    public async Task<IActionResult> Upload(CancellationToken ct)
    {
        if (!Request.HasFormContentType) throw AppException.Bad("Gửi multipart/form-data với field 'files'");
        return Ok(await service.UploadAsync(await Request.ReadFormAsync(ct), User, ct));
    }
    [HttpDelete, Authorize(Policy = Policies.OpsOrAdmin)]
    public async Task<IActionResult> Delete([FromQuery] string url, CancellationToken ct) => Ok(await service.DeleteUnusedAsync(url, ct));
    [HttpGet("info"), Authorize(Policy = Policies.Staff)] public IActionResult Info() => Ok(service.Info());
    [HttpPost("check"), Authorize(Policy = Policies.Admin)] public async Task<IActionResult> Check(CancellationToken ct) => Ok(await service.CheckAsync(ct));
    [HttpPost("/api/admin/storage/migrate-to-r2"), Authorize(Policy = Policies.Admin)]
    public async Task<IActionResult> MigrateToR2([FromQuery] bool dryRun = false, [FromQuery] bool deleteLocal = false, CancellationToken ct = default)
        => Ok(await service.MigrateToR2Async(User, dryRun, deleteLocal, ct));
}
