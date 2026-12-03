using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;

namespace Threadrop.Api.Controllers;

[ApiController]
[Route("api")]
public class StripePaymentsController(StripePaymentService payments) : ControllerBase
{
    [HttpPost("payments/stripe/payment-intent"), EnableRateLimiting(RateLimitPolicies.CheckoutWrite)]
    [Tags("Storefront")]
    public async Task<IActionResult> CreatePaymentIntent(CreatePaymentIntentIn request, CancellationToken ct) =>
        Ok(await payments.CreatePaymentIntentAsync(request, ct));

    [HttpGet("payments/stripe/attempts/{attemptKey}"), EnableRateLimiting(RateLimitPolicies.PublicRead)]
    [Tags("Storefront")]
    public async Task<IActionResult> GetAttemptStatus(string attemptKey, CancellationToken ct) =>
        Ok(await payments.GetAttemptStatusAsync(attemptKey, ct));

    [HttpPost("webhooks/stripe")]
    [AllowAnonymous]
    [DisableRateLimiting]
    [Tags("Webhooks")]
    public async Task<IActionResult> Webhook(CancellationToken ct)
    {
        using var reader = new StreamReader(Request.Body);
        var payload = await reader.ReadToEndAsync(ct);
        var signature = Request.Headers["Stripe-Signature"].ToString();
        return Ok(await payments.HandleWebhookAsync(payload, signature, ct));
    }
}
