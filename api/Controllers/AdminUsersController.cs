using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController]
[Route("api/admin/users")]
[Tags("Admin · Settings")]
[Authorize(Policy = Policies.Admin)]
public class AdminUsersController(AdminUserService service) : ControllerBase
{
    [HttpGet] public async Task<IActionResult> List(string? role) => Ok(await service.ListAsync(role));
    [HttpPost] public async Task<IActionResult> Create(UserIn r) => Ok(await service.CreateAsync(r, User));
    [HttpPut("{id:int}")] public async Task<IActionResult> Update(int id, UserIn r) { await service.UpdateAsync(id, r, User); return NoContent(); }
    [HttpPost("{id:int}/resend-invite")] public async Task<IActionResult> ResendInvite(int id) => Ok(await service.ResendInviteAsync(id, User));
}
