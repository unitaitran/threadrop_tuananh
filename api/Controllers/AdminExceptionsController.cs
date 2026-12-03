using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController, Route("api/admin/exceptions"), Tags("Admin · Exceptions"), Authorize(Policy = Policies.Fulfillment)]
public class AdminExceptionsController(AdminExceptionReadService service) : ControllerBase
{
    [HttpGet] public async Task<IActionResult> List(string? code, string? status) => Ok(await service.ListAsync(code, status));
    [HttpGet("{id:int}")] public async Task<IActionResult> Get(int id) => Ok(await service.GetAsync(id));
}
