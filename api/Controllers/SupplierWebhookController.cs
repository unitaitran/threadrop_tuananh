using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController]
[Route("api/webhooks/supplier")]
[Tags("Webhooks")]
public class SupplierWebhookController(SupplierWebhookService service, IConfiguration config) : ControllerBase
{
    [HttpPost]
    public async Task<IActionResult> Receive(PublicEndpoints.SupplierWebhook request)
    {
        var secret = config["Webhooks:SupplierSecret"];
        if (string.IsNullOrEmpty(secret) || Request.Headers["X-Webhook-Secret"] != secret) return Unauthorized();
        return Ok(await service.HandleAsync(request));
    }
}
