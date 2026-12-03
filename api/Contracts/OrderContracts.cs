using System.Security.Claims;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;

namespace Threadrop.Api.Endpoints;

public record OrderPatchIn(AddressInput? Address, string? ShippingMethod, string? Note, int? SupplierId, List<LineVariantIn>? Lines);
public record LineVariantIn(int LineId, int VariantId);
public record StatusIn(OrderStatus Status, string? Carrier, string? TrackingNumber);
public record IdsIn(List<int> Ids);
public record RejectIn(string Reason);
public record DismissIn(string Note);
public record NoteIn(string? StaffNote);

public static class AdminOrderEndpoints
{
    public record BulkRejectIn(List<int> Ids, string Reason);
}
