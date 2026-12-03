using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public class AdminOrderDetailService(IAdminOrderDetailRepository repository, AppDb db, IConfiguration config)
{
    public async Task RetryEmailAsync(int orderId, int emailId)
    {
        if (string.IsNullOrWhiteSpace(config["Smtp:Host"])) throw AppException.Conflict("SMTP chưa được cấu hình");
        var updated = await db.EmailLogs
            .Where(e => e.Id == emailId && e.OrderId == orderId && e.DeliveredAt == null
                && e.NextAttemptAt == null && e.DeliveryAttempts >= 6)
            .ExecuteUpdateAsync(set => set
                .SetProperty(e => e.DeliveryAttempts, 0)
                .SetProperty(e => e.NextAttemptAt, DateTime.UtcNow));
        if (updated == 0) throw AppException.Conflict("Email không ở trạng thái gửi thất bại");
    }

    public async Task<object> GetAsync(int id)
    {
        var o = await repository.FindAsync(id) ?? throw AppException.NotFound("Order");
        var audit = await repository.AuditAsync(id); var emails = await repository.EmailsAsync(id); var c = await repository.ConversationAsync(id);
        var refunds = await db.PaymentRefunds.AsNoTracking()
            .Where(r => r.OrderId == id)
            .OrderByDescending(r => r.CreatedAt)
            .Select(r => new { r.Id, r.StripeRefundId, r.AmountCents, status = r.Status.ToString(), r.Reason, r.Actor, r.FailureReason, r.CreatedAt, r.CompletedAt })
            .ToListAsync();
        var conv = c is null ? null : new { c.Id, status = c.Status.ToString() }; var lines = new List<object>();
        foreach (var l in o.Lines)
        {
            var v = await repository.VariantAsync(l.VariantId);
            var opts = (await repository.OptionsAsync(v.ProductId)).Select(x => new { x.Id, label = x.Color + " · " + x.Size + " · " + x.Sku, x.Price }).ToList();
            var m = await repository.MappingAsync(o.SupplierId, l.BlankId, l.Color, l.Size);
            var designs = (await repository.DesignsAsync(l.Id)).Where(d => d.Placement is "Front" or "Back" or "Label").Select(d => new { d.Id, d.Placement, d.FileUrl, d.FileName, d.ContentType, d.Size, d.Dpi, d.Source, d.UploadedBy, d.UploadedAt }).ToList();
            var imgs = v.Product?.Images.OrderBy(x => x.Sort).ThenBy(x => x.Id).ToList() ?? [];
            var image = imgs.FirstOrDefault(x => string.Equals(x.Color, l.Color, StringComparison.OrdinalIgnoreCase))?.Url
                ?? imgs.FirstOrDefault()?.Url;
            lines.Add(new
            {
                l.Id,
                l.ProductName,
                l.Sku,
                l.BlankName,
                l.Color,
                l.Size,
                l.Qty,
                l.UnitPrice,
                l.VariantId,
                slug = v.Product?.Slug,
                productType = v.Product?.Type,
                blankKind = v.Blank?.Kind,
                image,
                supplierName = o.Supplier?.Name,
                variantOptions = opts,
                designs,
                colorHex = v.ColorHex,
                ageGroup = v.AgeGroup,
                mapping = m is null ? null : new { m.SupplierVariantId, m.SupplierColor, m.Cost, m.InStock }
            });
        }
        return new { o.Id, o.Code, o.Email, o.FirstName, o.LastName, o.Address1, o.City, o.State, o.Zip, o.Country, o.AddressVerified, o.ShippingMethod,
            o.Subtotal, o.Discount, o.DiscountCode, o.ShippingFee, o.Tax, o.Total, status = o.Status, o.SupplierId, supplier = o.Supplier?.Name,
            o.Carrier, o.TrackingNumber, o.TrackingUrl, o.ShipmentAddedAt, o.Channel, o.Note, o.PaymentRef, o.CardLast4, o.AmountChargedCents, o.RefundedCents,
            isStripeOrder = !string.IsNullOrWhiteSpace(o.PaymentRef) && o.PaymentRef.StartsWith("pi_", StringComparison.Ordinal) && o.AmountChargedCents is > 0,
            refunds,
            o.PlacedAt, o.EditableUntil, o.SentAt, o.ShippedAt, o.DeliveredAt,
            editable = OrderService.IsEditable(o), locked = o.SentAt is not null || o.Status >= Domain.OrderStatus.SentToSupplier, allowed = OrderService.Transitions[o.Status], lines, conversation = conv,
            exceptions = o.Exceptions.OrderByDescending(e => e.CreatedAt).Select(e => new { e.Id, code = e.Code, status = e.Status, e.Detail, e.Source, e.CreatedAt, e.DueAt, proposals = e.Proposals.Count }),
            audit = audit.Select(a => new { a.At, a.Actor, a.Action, a.Before, a.After }),
            emails = emails.Select(e => new
            {
                e.Id, e.To, e.Subject, e.Body, createdAt = e.SentAt, sentAt = e.DeliveredAt,
                e.DeliveryAttempts, e.NextAttemptAt, e.LastDeliveryError,
                deliveryStatus = e.DeliveredAt is not null ? "sent"
                    : e.NextAttemptAt is not null ? "queued"
                    : e.DeliveryAttempts >= 6 ? "failed"
                    : e.DeliveryAttempts == 0 ? "notConfigured" : "unknown"
            }) };
    }
}
