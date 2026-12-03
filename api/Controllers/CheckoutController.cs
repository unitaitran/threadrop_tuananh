using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;

namespace Threadrop.Api.Controllers;

[ApiController]
[Route("api")]
[Tags("Storefront")]
public class CheckoutController(PricingService pricing) : ControllerBase
{
    [HttpPost("cart/quote"), EnableRateLimiting(RateLimitPolicies.PublicRead)]
    public async Task<IActionResult> Quote(QuoteIn q) => Ok(await pricing.QuoteAsync(q with { Lines = q.Lines ?? new() }));
    [HttpPost("address/validate"), EnableRateLimiting(RateLimitPolicies.PublicRead)]
    public IActionResult ValidateAddress(AddressInput address) => Ok(AddressValidator.Validate(address));
}
