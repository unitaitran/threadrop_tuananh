using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;

namespace Threadrop.Api.Controllers;

[ApiController, Route("api/cart"), Tags("Cart")]
public class CartController(CartService cart) : ControllerBase
{
    [HttpPost("session"), EnableRateLimiting(RateLimitPolicies.SessionCreate)] public Task<object> Start() => cart.StartAsync();
    [HttpGet, EnableRateLimiting(RateLimitPolicies.PublicRead)] public Task<object> Get() => cart.GetAsync();
    [HttpPost("prepare"), EnableRateLimiting(RateLimitPolicies.CartMutation)] public Task<object> Prepare(PrepareCartIn input) => cart.PrepareAsync(input);
    [HttpPost("confirm"), EnableRateLimiting(RateLimitPolicies.CartMutation)] public Task<object> Confirm(ConfirmCartIn input) => cart.ConfirmAsync(input);
    [HttpPut("quantity"), EnableRateLimiting(RateLimitPolicies.CartMutation)] public Task<object> Quantity(QuantityIn input) => cart.SetQuantityAsync(input);
    [HttpPost("restore"), EnableRateLimiting(RateLimitPolicies.CartMutation)] public Task<object> Restore(ImportCartIn input) => cart.ImportAsync(input);
    [HttpDelete, EnableRateLimiting(RateLimitPolicies.CartMutation)] public async Task<IActionResult> Clear() { await cart.ClearAsync(); return NoContent(); }
}
