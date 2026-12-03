using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Infrastructure;
namespace Threadrop.Api.Controllers;
[ApiController]
public class SystemController(IConfiguration configuration, StorageOptions storage) : ControllerBase
{
    [HttpGet("/"), ApiExplorerSettings(IgnoreApi = true)] public IActionResult Index() => Redirect("/swagger");
    [HttpGet("/api/health")] public IActionResult Health() => Ok(new { ok = true, db = configuration["Database:Provider"] ?? "Postgres", storage = storage.Provider });
}
