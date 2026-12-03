using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController, Route("api/admin/orders"), Tags("Admin · Orders"), Authorize(Policy = Policies.Fulfillment)]
public class AdminOrderNoteController(AdminOrderNoteService service) : ControllerBase
{
    [HttpPatch("{id:int}/note")] public async Task<IActionResult> Update(int id, NoteIn request) { await service.UpdateAsync(id, request, User); return NoContent(); }
}
