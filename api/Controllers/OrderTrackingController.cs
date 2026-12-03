using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController]
[Route("api/track")]
[Tags("Storefront")]
public class OrderTrackingController(OrderTrackingService service) : ControllerBase
{
    [HttpPost, EnableRateLimiting(RateLimitPolicies.OrderLookup)] public async Task<IActionResult> Track(TrackIn r) => Ok(await service.TrackAsync(r.Code, r.Email));
    [HttpPost("change-request"), EnableRateLimiting(RateLimitPolicies.CheckoutWrite)] public async Task<IActionResult> Change(ChangeRequestIn r) => Ok(await service.RequestChangeAsync(r));
    [HttpGet("consent/{token}"), EnableRateLimiting(RateLimitPolicies.OrderLookup)] public async Task<IActionResult> GetConsent(string token) => Ok(await service.GetConsentAsync(token));
    [HttpPost("consent/{token}"), EnableRateLimiting(RateLimitPolicies.OrderLookup)] public async Task<IActionResult> RespondConsent(string token, RespondConsentIn r) => Ok(await service.RespondConsentAsync(token, r.Approved, r.Source));
}
