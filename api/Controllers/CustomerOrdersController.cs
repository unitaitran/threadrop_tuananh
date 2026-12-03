using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController]
[Route("api/me/orders")]
[Tags("Storefront")]
[Authorize]
public class CustomerOrdersController(CustomerOrderService service) : ControllerBase
{
    [HttpGet] public async Task<IActionResult> List() => Ok(await service.ListAsync(User.UserId(), User.FindFirstValue(ClaimTypes.Email)));
}
