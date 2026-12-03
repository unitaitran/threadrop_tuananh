using System.Security.Claims;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public class AdminOrderNoteService(IAdminOrderNoteRepository repository, Audit audit)
{
    public async Task UpdateAsync(int id, NoteIn request, ClaimsPrincipal user)
    {
        new Validator().Max("staffNote", request.StaffNote, 500).ThrowIfInvalid();
        var order = await repository.FindAsync(id) ?? throw AppException.NotFound("Order");
        audit.Log(user.Actor(), "Order", id, "Sửa ghi chú nội bộ", order.StaffNote, request.StaffNote);
        order.StaffNote = string.IsNullOrWhiteSpace(request.StaffNote) ? null : request.StaffNote.Trim();
        await repository.SaveAsync();
    }
}
