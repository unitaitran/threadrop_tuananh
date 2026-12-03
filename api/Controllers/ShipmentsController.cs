using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;

namespace Threadrop.Api.Controllers;

[ApiController]
[Route("api/admin/shipments")]
[Authorize(Policy = Policies.Fulfillment)]
[Tags("Admin · Shipments")]
public class ShipmentsController(ShipmentService service) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List([FromQuery] string? q, [FromQuery] int? supplierId, [FromQuery] string? status, [FromQuery] string? date, [FromQuery] string? sort)
        => Ok(await service.ListAsync(q, supplierId, status, date, sort));

    [HttpPost("{orderId:int}/simulate")]
    public async Task<IActionResult> Simulate(int orderId, [FromBody] SimulateShipmentIn? input)
        => Ok(await service.SimulateReturnAsync(orderId, input, User));

    [HttpPost("simulate-all")]
    public async Task<IActionResult> SimulateAll()
        => Ok(await service.SimulateAllProcessingAsync(User));

    [HttpPost("{orderId:int}/deliver")]
    public async Task<IActionResult> Deliver(int orderId)
        => Ok(await service.MarkDeliveredAsync(orderId, User));
}
