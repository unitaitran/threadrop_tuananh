using System.Text;
using Threadrop.Api.Domain;
using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public class AdminOrderListService(IAdminOrderListRepository repository)
{
    public async Task<object> ListAsync(OrderSearch filter, string? sort, int page, int pageSize)
    {
        pageSize = Math.Clamp(pageSize, 5, 100); page = Math.Max(1, page);
        var counts = await repository.CountsAsync(filter); var total = await repository.CountAsync(filter); var orders = await repository.PageAsync(filter, sort, page, pageSize);
        var vids = orders.SelectMany(o => o.Lines).Select(l => l.VariantId).Distinct().ToList(); var vmap = await repository.VariantsAsync(vids);
        var hasChat = await repository.ChatOrderIdsAsync(orders.Select(o => o.Id).ToList());
        var items = orders.Select(o => new { o.Id, o.Code, name = o.CustomerName, o.Email, status = o.Status, o.Total, o.PlacedAt, o.EditableUntil, o.Channel,
            supplier = o.Supplier?.Name, o.Carrier, o.TrackingNumber, o.TrackingUrl, o.ShippingMethod, o.DiscountCode, o.StaffNote, note = o.Note,
            isStripeOrder = !string.IsNullOrWhiteSpace(o.PaymentRef) && o.PaymentRef.StartsWith("pi_", StringComparison.Ordinal) && o.AmountChargedCents is > 0,
            allowed = OrderService.Transitions[o.Status],
            checks = o.Exceptions.Where(e => e.Status == ExceptionStatus.Open).Select(e => e.Code), hasChat = hasChat.Contains(o.Id),
            lines = o.Lines.OrderBy(l => l.Id).Select(l => { vmap.TryGetValue(l.VariantId, out var v); var img = v?.Product?.Images.OrderBy(i => i.Color == l.Color ? 0 : 1).ThenBy(i => i.Sort).FirstOrDefault()?.Url;
                return new { l.Id, l.ProductName, l.Sku, l.Color, l.Size, l.Qty, l.UnitPrice, l.BlankName, supplierName = l.SupplierName ?? o.Supplier?.Name, slug = v?.Product?.Slug, productType = v?.Product?.Type, colorHex = v?.ColorHex, ageGroup = v?.AgeGroup, blankKind = v?.Blank?.Kind, image = img,
                    designs = l.Designs.Where(d => d.Placement == "Front").Select(d => new { d.Id, d.Placement, d.FileUrl, d.FileName, d.ContentType, d.Size, d.Dpi, d.Source, d.UploadedBy, d.UploadedAt }), missingDesign = !l.Designs.Any(d => d.Placement == "Front") }; }) });
        return new { items, total, page, pageSize, updatedAt = DateTime.UtcNow, counts = Enum.GetValues<OrderStatus>().ToDictionary(s => s.ToString(), s => counts.FirstOrDefault(c => c.status == s)?.n ?? 0), approvable = await repository.ApprovableAsync() };
    }
    public async Task<byte[]> ExportAsync(OrderSearch filter)
    {
        var list = await repository.ExportAsync(filter); var sb = new StringBuilder("code,placed_at,customer,email,status,checks,supplier,items,subtotal,shipping,tax,total,tracking\n");
        foreach (var o in list) sb.AppendLine(string.Join(',', new[] { o.Code, o.PlacedAt.ToString("u"), o.CustomerName, o.Email, o.Status.ToString(), string.Join(' ', o.Exceptions.Where(e => e.Status == ExceptionStatus.Open).Select(e => e.Code)), o.Supplier?.Name, string.Join(' ', o.Lines.Select(l => $"{l.Sku}x{l.Qty}")), o.Subtotal.ToString("0.00"), o.ShippingFee.ToString("0.00"), o.Tax.ToString("0.00"), o.Total.ToString("0.00"), o.TrackingNumber }.Select(Csv.Esc)));
        return Encoding.UTF8.GetBytes(sb.ToString());
    }
}
