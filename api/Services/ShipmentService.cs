using System.Security.Claims;
using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
using Threadrop.Api.Infrastructure;

namespace Threadrop.Api.Services;

public record SimulateShipmentIn(string? Carrier, string? TrackingNumber, string? TrackingUrl, bool? MarkShipped);

public class ShipmentService(AppDb db, OrderService orderSvc, Audit audit)
{
    private static readonly (string Carrier, Func<string> GenCode, Func<string, string> GenUrl)[] Carriers =
    [
        ("USPS", () => "940011189922" + RandomDigits(10), code => $"https://tools.usps.com/go/TrackConfirmAction?tLabels={code}"),
        ("GOFO", () => "GFUS0108" + RandomDigits(10), code => $"https://www.gofo.com/track?number={code}"),
        ("UPS", () => "1Z999AA1" + RandomDigits(10), code => $"https://www.ups.com/track?tracknum={code}"),
        ("FedEx", () => "7849" + RandomDigits(8), code => $"https://www.fedex.com/fedextrack/?trknbr={code}"),
    ];

    private static string RandomDigits(int len)
    {
        var chars = new char[len];
        for (var i = 0; i < len; i++) chars[i] = (char)('0' + RandomNumberGenerator.GetInt32(0, 10));
        return new string(chars);
    }

    public static string BuildTrackingUrl(string carrier, string trackingNumber)
    {
        var c = carrier.Trim().ToUpperInvariant();
        var t = Uri.EscapeDataString(trackingNumber.Trim());
        return c switch
        {
            "USPS" => $"https://tools.usps.com/go/TrackConfirmAction?tLabels={t}",
            "UPS" => $"https://www.ups.com/track?tracknum={t}",
            "FEDEX" => $"https://www.fedex.com/fedextrack/?trknbr={t}",
            "GOFO" => $"https://www.gofo.com/track?number={t}",
            "DHL" => $"https://www.dhl.com/us-en/home/tracking.html?tracking-id={t}",
            _ => $"https://t.17track.net/en#nums={t}",
        };
    }

    public async Task<object> ListAsync(string? q, int? supplierId, string? status, string? date, string? sort)
    {
        var query = db.Orders.Include(o => o.Supplier).Include(o => o.Lines)
            .Where(o => o.Status == OrderStatus.SentToSupplier || o.Status == OrderStatus.Shipped || o.Status == OrderStatus.Delivered || o.TrackingNumber != null);

        if (supplierId is not null) query = query.Where(o => o.SupplierId == supplierId);
        if (!string.IsNullOrWhiteSpace(status) && status != "all")
        {
            query = status switch
            {
                "Processing" => query.Where(o => o.Status == OrderStatus.SentToSupplier),
                "Shipped" => query.Where(o => o.Status == OrderStatus.Shipped),
                "Delivered" => query.Where(o => o.Status == OrderStatus.Delivered),
                _ => query,
            };
        }
        if (DateTime.TryParse(date, out var day))
        {
            var start = DateTime.SpecifyKind(day.Date, DateTimeKind.Utc);
            var end = start.AddDays(1);
            query = query.Where(o => (o.ShippedAt != null && o.ShippedAt >= start && o.ShippedAt < end) || (o.SentAt != null && o.SentAt >= start && o.SentAt < end));
        }
        if (!string.IsNullOrWhiteSpace(q))
        {
            var t = q.Trim().ToLower();
            query = query.Where(o => o.Code.ToLower().Contains(t)
                || o.Email.ToLower().Contains(t)
                || (o.FirstName + " " + o.LastName).ToLower().Contains(t)
                || (o.TrackingNumber != null && o.TrackingNumber.ToLower().Contains(t))
                || (o.Carrier != null && o.Carrier.ToLower().Contains(t)));
        }

        query = sort switch
        {
            "added_asc" => query.OrderBy(o => o.ShipmentAddedAt ?? o.SentAt ?? o.PlacedAt),
            "shipped_desc" => query.OrderByDescending(o => o.ShippedAt ?? DateTime.MinValue).ThenByDescending(o => o.Id),
            "shipped_asc" => query.OrderBy(o => o.ShippedAt ?? DateTime.MaxValue).ThenBy(o => o.Id),
            _ => query.OrderByDescending(o => o.ShipmentAddedAt ?? o.SentAt ?? o.PlacedAt),
        };

        var list = await query.Take(200).ToListAsync();
        var pendingCount = await db.Orders.CountAsync(o => o.Status == OrderStatus.SentToSupplier);
        var shippedCount = await db.Orders.CountAsync(o => o.Status == OrderStatus.Shipped);
        var deliveredCount = await db.Orders.CountAsync(o => o.Status == OrderStatus.Delivered);

        return new
        {
            items = list.Select(o => new
            {
                o.Id,
                o.Code,
                customerName = o.CustomerName,
                o.Email,
                o.Channel,
                o.SupplierId,
                supplierName = o.Supplier?.Name,
                orderStatus = o.Status.ToString(),
                shipmentStatus = o.Status switch
                {
                    OrderStatus.Delivered => "Delivered",
                    OrderStatus.Shipped => "Shipped",
                    _ => "Processing",
                },
                o.TrackingNumber,
                o.Carrier,
                trackingUrl = o.TrackingUrl ?? (string.IsNullOrWhiteSpace(o.TrackingNumber) ? null : BuildTrackingUrl(o.Carrier ?? "", o.TrackingNumber)),
                o.ShippedAt,
                addedAt = o.ShipmentAddedAt ?? o.SentAt ?? o.PlacedAt,
                o.DeliveredAt,
                o.Total,
                itemCount = o.Lines.Sum(l => l.Qty),
            }),
            counts = new { processing = pendingCount, shipped = shippedCount, delivered = deliveredCount, all = pendingCount + shippedCount + deliveredCount },
        };
    }

    public async Task<object> SimulateReturnAsync(int orderId, SimulateShipmentIn? input, ClaimsPrincipal user)
    {
        var o = await db.Orders.Include(x => x.Lines).Include(x => x.Exceptions).Include(x => x.Supplier)
            .FirstOrDefaultAsync(x => x.Id == orderId) ?? throw AppException.NotFound("Order");
        if (o.Status is OrderStatus.Cancelled or OrderStatus.Refunded)
            throw AppException.Conflict("Đơn đã huỷ hoặc hoàn tiền");

        var pick = Carriers[RandomNumberGenerator.GetInt32(0, Carriers.Length)];
        var carrier = string.IsNullOrWhiteSpace(input?.Carrier) ? pick.Carrier : input!.Carrier!.Trim();
        var trackingNumber = string.IsNullOrWhiteSpace(input?.TrackingNumber) ? pick.GenCode() : input!.TrackingNumber!.Trim();
        var trackingUrl = string.IsNullOrWhiteSpace(input?.TrackingUrl) ? BuildTrackingUrl(carrier, trackingNumber) : input!.TrackingUrl!.Trim();
        var markShipped = input?.MarkShipped ?? true;

        var now = DateTime.UtcNow;
        o.Carrier = carrier;
        o.TrackingNumber = trackingNumber;
        o.TrackingUrl = trackingUrl;
        o.ShipmentAddedAt ??= now;

        if (markShipped && o.Status == OrderStatus.SentToSupplier)
        {
            await orderSvc.ChangeStatusAsync(o, OrderStatus.Shipped, user.Actor(), carrier, trackingNumber, trackingUrl: trackingUrl);
        }
        else if (markShipped && o.Status is OrderStatus.Pending or OrderStatus.NeedReview)
        {
            o.SentAt ??= now;
            await orderSvc.ChangeStatusAsync(o, OrderStatus.SentToSupplier, user.Actor(), force: true);
            await orderSvc.ChangeStatusAsync(o, OrderStatus.Shipped, user.Actor(), carrier, trackingNumber, trackingUrl: trackingUrl);
        }
        else
        {
            audit.Log(user.Actor(), "Order", o.Id, $"Cập nhật vận đơn ({carrier})", null, new { carrier, trackingNumber, trackingUrl });
        }

        await db.SaveChangesAsync();
        return new { o.Id, o.Code, o.Carrier, o.TrackingNumber, o.TrackingUrl, status = o.Status.ToString(), o.ShippedAt, addedAt = o.ShipmentAddedAt };
    }

    public async Task<object> SimulateAllProcessingAsync(ClaimsPrincipal user)
    {
        var pending = await db.Orders.Include(x => x.Lines).Include(x => x.Exceptions)
            .Where(o => o.Status == OrderStatus.SentToSupplier)
            .ToListAsync();
        var updated = new List<object>();
        foreach (var o in pending)
        {
            var pick = Carriers[RandomNumberGenerator.GetInt32(0, Carriers.Length)];
            var carrier = string.IsNullOrWhiteSpace(o.Carrier) ? pick.Carrier : o.Carrier!;
            var code = string.IsNullOrWhiteSpace(o.TrackingNumber) ? pick.GenCode() : o.TrackingNumber!;
            var url = string.IsNullOrWhiteSpace(o.TrackingUrl) ? BuildTrackingUrl(carrier, code) : o.TrackingUrl!;
            o.ShipmentAddedAt ??= DateTime.UtcNow;
            await orderSvc.ChangeStatusAsync(o, OrderStatus.Shipped, user.Actor(), carrier, code, trackingUrl: url);
            updated.Add(new { o.Id, o.Code, carrier, trackingNumber = code, trackingUrl = url });
        }
        await db.SaveChangesAsync();
        return new { count = updated.Count, items = updated };
    }

    public async Task<object> MarkDeliveredAsync(int orderId, ClaimsPrincipal user)
    {
        var o = await db.Orders.Include(x => x.Lines).Include(x => x.Exceptions)
            .FirstOrDefaultAsync(x => x.Id == orderId) ?? throw AppException.NotFound("Order");
        await orderSvc.ChangeStatusAsync(o, OrderStatus.Delivered, user.Actor());
        await db.SaveChangesAsync();
        return new { o.Id, o.Code, status = o.Status.ToString(), o.DeliveredAt };
    }
}
