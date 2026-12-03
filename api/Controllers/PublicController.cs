using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;

namespace Threadrop.Api.Controllers;

[ApiController]
[Route("api")]
[Tags("Storefront")]
public class PublicController(PublicService service) : ControllerBase
{
    [HttpGet("settings/public"), EnableRateLimiting(RateLimitPolicies.PublicRead)]
    public async Task<IActionResult> Settings() => Ok(await service.GetSettingsAsync());
    [HttpGet("filters"), EnableRateLimiting(RateLimitPolicies.PublicRead)]
    public async Task<IActionResult> Filters() => Ok(await service.GetFiltersAsync());
    [HttpPost("events"), EnableRateLimiting(RateLimitPolicies.PublicRead)]
    public async Task<IActionResult> Event(EventIn request) { await service.AddEventAsync(request); return NoContent(); }
    [HttpPost("subscribe"), EnableRateLimiting(RateLimitPolicies.CheckoutWrite)]
    public async Task<IActionResult> Subscribe(SubscribeIn request) { await service.SubscribeAsync(request); return Ok(new { ok = true }); }
}
