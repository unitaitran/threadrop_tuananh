using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Services;

namespace Threadrop.Api.Controllers;

[ApiController]
[Route("api")]
[Tags("Storefront")]
public class StorefrontContentController(StorefrontContentService service) : ControllerBase
{
    [HttpGet("home")]
    public async Task<IActionResult> Home() => Ok(await service.GetHomeAsync());

    [HttpGet("collections")]
    public async Task<IActionResult> Collections() => Ok(await service.GetCollectionsAsync());
}
