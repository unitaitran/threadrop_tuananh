using System.Security.Claims;
using System.Text;
using Threadrop.Api.Domain;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public class AdminOrderMutationService(IAdminOrderMutationRepository repo, OrderService svc, Audit audit, IFileStorage storage, StorageOptions opts, ShopNotifications notifications)
{
    public async Task<object> SetDesignAsync(int id, int lineId, IFormCollection form, ClaimsPrincipal user)
    {
        var placement = form["placement"].FirstOrDefault() ?? "Front";
        if (placement is not ("Front" or "Back" or "Label")) throw AppException.Bad("Use Front, Back or Label.");
        var f = form.Files.FirstOrDefault() ?? throw AppException.Bad("Chưa chọn file");
        var (data, ct, safeName) = await ImageUploadValidator.ValidateAsync(f, opts.MaxBytes);
        var o = await repo.FindAsync(id, withLines: true) ?? throw AppException.NotFound("Order"); var line = o.Lines.FirstOrDefault(l => l.Id == lineId) ?? throw AppException.NotFound("Line");
        if (o.SentAt is not null || o.Status >= OrderStatus.SentToSupplier) { data.Dispose(); throw AppException.Conflict("Đơn đã sang xưởng, không đổi file in được"); }
        StoredFile stored;
        await using (data) stored = await storage.SaveAsync(data, safeName, ct, $"artwork/{o.Code}");
        var d = await svc.SetDesignAsync(o, line, placement, stored, f.FileName, user.Actor()); return new { d.Id, d.Placement, d.FileUrl, d.FileName, status = o.Status };
    }
    public async Task RemoveDesignAsync(int id, int lineId, int designId, ClaimsPrincipal user)
    {
        var o = await repo.FindAsync(id) ?? throw AppException.NotFound("Order"); var d = await repo.FindDesignAsync(designId, lineId) ?? throw AppException.NotFound("Design"); await svc.RemoveDesignAsync(o, d, user.Actor());
    }
    public async Task<object> ApproveAsync(IdsIn r, ClaimsPrincipal user)
    {
        var ids = r.Ids.Count > 0 ? r.Ids : await repo.ApprovableIdsAsync(); var results = new List<object>();
        foreach (var id in ids.Distinct())
        {
            var o = await repo.FindAsync(id, withExceptions: true, withDesigns: true); if (o is null) continue;
            try { if (o.Status != OrderStatus.NeedReview) throw AppException.Conflict($"Đơn đang {o.Status}"); if (o.Lines.Any(l => !l.Designs.Any(d => d.Placement == "Front"))) throw AppException.Conflict("Còn dòng thiếu file in");
                await svc.ChangeStatusAsync(o, OrderStatus.Pending, user.Actor()); await repo.SaveAsync(); results.Add(new { o.Code, ok = true, error = (string?)null }); }
            catch (AppException e) { results.Add(new { o.Code, ok = false, error = (string?)e.Title }); repo.Clear(); }
        }
        return results;
    }
    public async Task<object> UpdateAsync(int id, OrderPatchIn r, ClaimsPrincipal user)
    {
        var o = await repo.FindAsync(id, true, true) ?? throw AppException.NotFound("Order");
        if (o.SentAt is not null || o.Status >= OrderStatus.SentToSupplier) throw AppException.Conflict("Đơn đã sang xưởng, không sửa được"); var before = OrderService.Snapshot(o);
        var previousDelivery = (o.Address1, o.City, o.State, o.Zip, o.ShippingMethod);
        var previousVariants = o.Lines.Select(line => line.VariantId).ToArray();
        var v = new Validator().Max("note", r.Note, 1000); if (r.ShippingMethod is not null) v.Must(r.ShippingMethod is "Standard" or "Express", "shippingMethod", "Standard hoặc Express");
        if (r.Address is not null) foreach (var (k, m) in AddressValidator.Validate(r.Address).Errors) v.Add(k, m); v.ThrowIfInvalid();
        if (r.Address is not null) { var n = AddressValidator.Validate(r.Address).Normalized; o.Address1 = n.Address1; o.City = n.City; o.State = n.State; o.Zip = n.Zip; o.AddressVerified = true; }
        if (r.ShippingMethod is not null && r.ShippingMethod != o.ShippingMethod) { var s = await repo.SettingsAsync(); o.ShippingMethod = r.ShippingMethod; o.ShippingFee = r.ShippingMethod == "Express" ? s.ExpressShippingFee : (o.Subtotal - o.Discount >= s.FreeShippingThreshold ? 0 : s.StandardShippingFee); }
        if (r.Note is not null) o.Note = r.Note.Trim();
        if (r.SupplierId is not null) { if (!await repo.SupplierActiveAsync(r.SupplierId.Value)) throw AppException.Bad("Xưởng không hợp lệ"); o.SupplierId = r.SupplierId; }
        foreach (var lv in r.Lines ?? new()) { var line = o.Lines.FirstOrDefault(l => l.Id == lv.LineId) ?? throw AppException.NotFound("Line"); var cur = await repo.VariantAsync(line.VariantId);
            var nv = await repo.ReplacementAsync(lv.VariantId, cur.ProductId) ?? throw AppException.Bad("Biến thể không in được"); line.VariantId = nv.Id; line.Sku = nv.Sku; line.Color = nv.Color; line.Size = nv.Size; line.BlankId = nv.BlankId; line.BlankName = nv.Blank!.Name; line.UnitPrice = nv.Price; }
        await svc.RecalcAsync(o);
        audit.Log(user.Actor(), "Order", o.Id, "Sửa đơn", before, OrderService.Snapshot(o));
        if (previousDelivery != (o.Address1, o.City, o.State, o.Zip, o.ShippingMethod)
            || !previousVariants.SequenceEqual(o.Lines.Select(line => line.VariantId)))
            notifications.OrderUpdated(o);
        await repo.SaveAsync();
        if (o.Status is OrderStatus.NeedReview or OrderStatus.Pending or OrderStatus.Exception) await svc.AutoCheckAsync(o, user.Actor()); return new { o.Id, status = o.Status };
    }
    public async Task<object> StatusAsync(int id, StatusIn r, ClaimsPrincipal user)
    {
        var o = await repo.FindAsync(id, true, true) ?? throw AppException.NotFound("Order"); if (r.Status == OrderStatus.SentToSupplier && user.Is(Role.Support)) throw new AppException(403, "CSKH không gửi đơn sang xưởng được");
        if (r.Status == OrderStatus.Refunded && !string.IsNullOrWhiteSpace(o.PaymentRef) && o.PaymentRef.StartsWith("pi_", StringComparison.Ordinal))
            throw AppException.Conflict("Đơn thanh toán qua Stripe cần hoàn tiền bằng nút Hoàn tiền Stripe để đồng bộ giao dịch.");
        await svc.ChangeStatusAsync(o, r.Status, user.Actor(), r.Carrier, r.TrackingNumber); await repo.SaveAsync(); return new { o.Id, status = o.Status };
    }
    public async Task<object> RecheckAsync(int id, ClaimsPrincipal user)
    {
        var o = await repo.FindAsync(id, true) ?? throw AppException.NotFound("Order"); if (o.SentAt is not null || o.Status is not (OrderStatus.Paid or OrderStatus.NeedReview or OrderStatus.Pending or OrderStatus.Exception)) throw AppException.Conflict("Đơn đã khoá");
        await svc.AutoCheckAsync(o, user.Actor()); return new { o.Id, status = o.Status };
    }
    public async Task<object> SendAsync(int id, ClaimsPrincipal user)
    {
        var o = await repo.FindAsync(id, true, true) ?? throw AppException.NotFound("Order"); var file = await svc.SendToSupplierAsync(o, user.Actor()); await repo.SaveAsync(); return new { o.Id, status = o.Status, file };
    }
    public async Task<object> BulkSendAsync(IdsIn r, ClaimsPrincipal user)
    {
        var results = new List<object>(); var csv = new StringBuilder(); foreach (var id in r.Ids.Distinct()) { var o = await repo.FindAsync(id, true, true); if (o is null) continue;
            try { var f = await svc.SendToSupplierAsync(o, user.Actor()); await repo.SaveAsync(); csv.Append(csv.Length == 0 ? f : string.Join('\n', f.Split('\n').Skip(1))); results.Add(new { o.Code, ok = true, error = (string?)null }); }
            catch (AppException e) { results.Add(new { o.Code, ok = false, error = (string?)(e.Title + (e.Detail is null ? "" : ": " + e.Detail)) }); } }
        return new { results, file = csv.ToString() };
    }
    public async Task<(byte[] Data, string Name)> SupplierFileAsync(int id)
    {
        var o = await repo.FindAsync(id, true) ?? throw AppException.NotFound("Order"); return (Encoding.UTF8.GetBytes(await svc.SupplierFileAsync(o)), $"{o.Code}-supplier.csv");
    }
}
