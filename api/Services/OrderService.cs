using System.Text;
using System.Text.RegularExpressions;
using Threadrop.Api.Data;
using Threadrop.Api.Repositories;
using Threadrop.Api.Domain;
using Threadrop.Api.Infrastructure;

namespace Threadrop.Api.Services;

public partial class OrderService(IOrderRepository repo, PricingService pricing, ExceptionAgent agent, OpsTools tools, Audit audit, ShopNotifications notifications, StorageCleanup cleanup, IHttpContextAccessor? http = null)
{
    public static readonly Dictionary<OrderStatus, OrderStatus[]> Transitions = new()
    {
        [OrderStatus.Paid] = [OrderStatus.NeedReview, OrderStatus.Exception, OrderStatus.Cancelled],
        [OrderStatus.NeedReview] = [OrderStatus.Pending, OrderStatus.Exception, OrderStatus.Cancelled],
        [OrderStatus.Exception] = [OrderStatus.NeedReview, OrderStatus.Cancelled],
        [OrderStatus.Pending] = [OrderStatus.SentToSupplier, OrderStatus.NeedReview, OrderStatus.Cancelled],
        [OrderStatus.SentToSupplier] = [OrderStatus.Shipped, OrderStatus.Exception, OrderStatus.Refunded],
        [OrderStatus.Shipped] = [OrderStatus.Delivered, OrderStatus.Refunded],
        [OrderStatus.Delivered] = [OrderStatus.Refunded],
        [OrderStatus.Cancelled] = [OrderStatus.Refunded],
        [OrderStatus.Refunded] = [],
    };

    public static bool IsEditable(Order o) =>
        o.Status is OrderStatus.Paid or OrderStatus.NeedReview or OrderStatus.Exception
        && o.SentAt is null && DateTime.UtcNow < o.EditableUntil;

    public static bool IsOpsMutable(Order o) =>
        o.SentAt is null && o.Status is OrderStatus.Paid or OrderStatus.NeedReview or OrderStatus.Exception;

    public static bool CanApplyProposal(Order o, IEnumerable<Change> changes) =>
        IsOpsMutable(o) || (
            o.Status == OrderStatus.Exception
            && o.Exceptions.Any(ex => ex.Status == ExceptionStatus.Open && ex.Code == ExceptionCode.SUPPLIER_REJECTED)
            && changes.Any(c => c.Field == "supplier" && int.TryParse(c.Value, out var sid) && sid != o.SupplierId)
        );

    public async Task<int> NextSeqAsync()
    {
        var codes = await repo.CodesAsync();
        var max = codes
            .Select(c => c.StartsWith("TD", StringComparison.OrdinalIgnoreCase) && int.TryParse(c[2..], out var n) ? n : 0)
            .DefaultIfEmpty(0)
            .Max();
        return max + 1;
    }

    // ---------------- Kiểm tra tự động (OP-02) ----------------

    /// <summary>Kiểm tra xưởng in, địa chỉ, file in; gắn mã exception cụ thể; agent sinh đề xuất.</summary>
    public async Task AutoCheckAsync(Order o, string actor, bool preferAsyncAgent = false)
    {
        if (o.Lines.Count == 0) await repo.LoadLinesAsync(o);
        await repo.LoadExceptionsAsync(o);
        // Ưu tiên xưởng in gắn trực tiếp trên biến thể (OrderLine.SupplierId)
        o.SupplierId ??= o.Lines.Select(l => l.SupplierId).FirstOrDefault(id => id is > 0) ?? await PickSupplierAsync(o);

        var issues = new List<(ExceptionCode Code, int? LineId, string Detail)>();
        var addr = AddressValidator.Validate(new AddressInput(o.Address1, o.City, o.State, o.Zip));
        if (!addr.Valid) issues.Add((ExceptionCode.ADDRESS_INVALID, null, string.Join("; ", addr.Errors.Values)));
        var sup = o.SupplierId is int sid ? await repo.SupplierAsync(sid) : null;

        foreach (var l in o.Lines)
        {
            var blank = await repo.BlankAsync(l.BlankId);
            if (sup is null || !sup.IsActive)
            {
                issues.Add((ExceptionCode.SKU_UNMAPPED, l.Id, $"{l.Sku}: biến thể chưa được gắn xưởng in"));
            }
            else
            {
                var maps = await repo.MappingsAsync(o.SupplierId, l.BlankId);
                var exact = maps.FirstOrDefault(m => m.Color == l.Color && m.Size == l.Size);
                if (exact is null || string.IsNullOrWhiteSpace(exact.SupplierVariantId))
                {
                    var code = exact is null && maps.Any(m => m.Color == l.Color)
                        ? ExceptionCode.SIZE_NOT_SUPPORTED : ExceptionCode.SKU_UNMAPPED;
                    issues.Add((code, l.Id, $"{l.Sku}: {sup.Name} chưa map phôi/màu/size {l.Color}/{l.Size}"));
                }
                else if (!exact.InStock) issues.Add((ExceptionCode.BLANK_OUT_OF_STOCK, l.Id, $"{sup.Name} hết phôi {l.Color}/{l.Size}"));
                else if (string.IsNullOrWhiteSpace(exact.SupplierColor))
                    issues.Add((ExceptionCode.COLOR_MISMATCH, l.Id, $"Màu {l.Color} chưa khớp tên màu của {sup.Name}"));
            }

            // File in theo từng dòng: chỉ dùng Mặt trước (Front); file kế thừa từ sản phẩm phải ≥ 300 dpi
            var designs = await repo.DesignsAsync(l.Id);
            var printable = designs.Where(d => d.Placement == "Front").ToList();
            if (printable.Count == 0) issues.Add((ExceptionCode.ARTWORK_ISSUE, l.Id, $"{l.ProductName}: thiếu file in (missing design)"));
            else if (printable.FirstOrDefault(d => d.Dpi is < 300) is { } low) issues.Add((ExceptionCode.ARTWORK_ISSUE, l.Id, $"{l.ProductName}: file in {low.Placement} {low.Dpi} dpi (< 300)"));
        }

        var activeKeys = issues.Select(i => (i.Code, i.LineId)).ToHashSet();
        foreach (var staleEx in o.Exceptions.Where(e => e.Status == ExceptionStatus.Open && e.Source == ExceptionSource.AutoCheck && !activeKeys.Contains((e.Code, e.OrderLineId))))
        {
            staleEx.Status = ExceptionStatus.Resolved;
            staleEx.ResolvedAt = DateTime.UtcNow;
            foreach (var p in await repo.PendingProposalsAsync(staleEx.Id))
            {
                p.Decision = ProposalDecision.Rejected;
                p.RejectReason = "Vấn đề đã được khắc phục";
                p.DecidedBy = actor;
                p.DecidedAt = DateTime.UtcNow;
                p.Version++;
            }
            foreach (var consent in await repo.PendingConsentsForExceptionAsync(staleEx.Id))
                consent.Status = ConsentStatus.Cancelled;
            audit.Log(actor, "Order", o.Id, $"Tự động đóng {staleEx.Code} (đã hết lỗi)");
        }

        var created = new List<OrderException>();
        foreach (var (code, lineId, detail) in issues)
        {
            if (o.Exceptions.Any(e => e.Status == ExceptionStatus.Open && e.Code == code && e.OrderLineId == lineId)) continue;
            var ex = new OrderException { OrderId = o.Id, OrderLineId = lineId, Code = code, Source = ExceptionSource.AutoCheck, Detail = detail, DueAt = o.EditableUntil };
            o.Exceptions.Add(ex);
            created.Add(ex);
        }
        var before = o.Status;
        o.Status = o.Exceptions.Any(e => e.Status == ExceptionStatus.Open) ? OrderStatus.Exception : OrderStatus.NeedReview;
        if (before != o.Status)
        {
            audit.Log(actor, "Order", o.Id, $"Kiểm tra tự động: {before} → {o.Status}", before.ToString(), o.Status.ToString());
            // The confirmation already covers the initial Paid → NeedReview transition.
            if (before != OrderStatus.Paid || o.Status != OrderStatus.NeedReview) notifications.StatusChanged(o);
        }
        await repo.SaveAsync();
        if (created.Count > 0)
        {
            var correlationId = http?.HttpContext?.Items["CorrelationId"]?.ToString();
            {
                foreach (var ex in created) await agent.RunAsync(ex.Id, correlationId);
                await repo.SaveAsync();
            }
        }
    }

    /// <summary>Chọn xưởng có nhiều dòng map được & còn hàng nhất.</summary>
    private async Task<int?> PickSupplierAsync(Order o)
    {
        var sups = await repo.ActiveSuppliersAsync();
        int? best = null; var bestScore = -1;
        foreach (var s in sups)
        {
            var score = 0;
            foreach (var l in o.Lines)
            {
                var m = await repo.MappingAsync(s.Id, l.BlankId, l.Color, l.Size);
                if (m is not null) score += m.InStock ? 2 : 1;
            }
            if (score > bestScore) { bestScore = score; best = s.Id; }
        }
        return best;
    }

    // ---------------- Duyệt đề xuất ----------------

    public record ApproveIn(string? CustomerMessage, bool SendToCustomer, AddressInput? Address, string? Note);

    /// <summary>Gửi yêu cầu đồng ý, nhưng tuyệt đối không áp thay đổi lên đơn ở bước này.</summary>
    public async Task<ConsentRequest> RequestConsentAsync(int proposalId, string actor)
    {
        var p = await repo.ProposalWithConsentAsync(proposalId) ?? throw AppException.NotFound("Proposal");
        if (!p.NeedsCustomerConsent) throw AppException.Conflict("Đề xuất này không cần khách đồng ý");
        if (p.Exception!.Status != ExceptionStatus.Open) throw AppException.Conflict("Exception đã đóng");
        if (p.Decision is ProposalDecision.Approved or ProposalDecision.EditedApproved or ProposalDecision.Rejected) throw AppException.Conflict("Đề xuất đã được xử lý");

        var now = DateTime.UtcNow;
        var existing = p.ConsentRequests.OrderByDescending(x => x.CreatedAt).FirstOrDefault(x => x.Status == ConsentStatus.Pending && x.ExpiresAt > now);
        if (existing is not null) return existing; // idempotent retry from staff UI

        var expiresAt = p.Exception.DueAt > now.AddHours(1) && p.Exception.DueAt < now.AddHours(24)
            ? p.Exception.DueAt
            : now.AddHours(24);
        var request = new ConsentRequest { ProposalId = p.Id, ExpiresAt = expiresAt };
        p.Decision = ProposalDecision.AwaitingCustomerConsent;
        p.Version++;
        repo.AddConsent(request);
        audit.Log(actor, "Proposal", p.Id, "RequestedCustomerConsent", null, new { request.ExpiresAt });
        notifications.ConsentRequested(p.Exception.Order!, request, p.CustomerMessage);
        await repo.SaveAsync();
        return request;
    }

    /// <summary>One-time public response. An approved consent still requires staff Apply + revalidation.</summary>
    public async Task<ConsentRequest> RespondToConsentAsync(string token, bool approved, string source)
    {
        var request = await repo.ConsentByTokenAsync(token) ?? throw AppException.NotFound("Consent request");
        if (request.Status != ConsentStatus.Pending) return request; // idempotent customer retry
        if (request.ExpiresAt <= DateTime.UtcNow)
        {
            request.Status = ConsentStatus.Expired;
            await repo.SaveAsync();
            throw AppException.Conflict("Yêu cầu đồng ý đã hết hạn");
        }
        request.Status = approved ? ConsentStatus.Approved : ConsentStatus.Declined;
        request.RespondedAt = DateTime.UtcNow;
        request.RespondedFrom = source.Length > 80 ? source[..80] : source;
        var p = request.Proposal!;
        if (!approved)
        {
            p.Decision = ProposalDecision.Rejected;
            p.RejectReason = "Khách không đồng ý";
            p.DecidedAt = DateTime.UtcNow;
        }
        p.Version++;
        audit.Log("customer:consent", "Proposal", p.Id, approved ? "CustomerConsentApproved" : "CustomerConsentDeclined");
        await repo.SaveAsync();
        return request;
    }

    /// <summary>Backend (không phải agent) áp thay đổi vào đơn, ghi log, đưa đơn về NeedReview.</summary>
    public async Task<Order> ApproveAsync(int proposalId, ApproveIn input, string actor)
    {
        var p = await repo.ProposalForApprovalAsync(proposalId) ?? throw AppException.NotFound("Proposal");
        var ex = p.Exception!; var o = ex.Order!;
        if (p.Decision is not (ProposalDecision.Pending or ProposalDecision.AwaitingCustomerConsent)) throw AppException.Conflict("Đề xuất đã được xử lý");
        if (ex.Status != ExceptionStatus.Open) throw AppException.Conflict("Exception đã đóng");
        if (p.NeedsCustomerConsent && !p.ConsentRequests.Any(x => x.Status == ConsentStatus.Approved))
            throw AppException.Conflict("Cần khách đồng ý trước khi áp đề xuất");

        var changes = Json.De(p.ChangesJson, new List<Change>());
        if (changes.Count == 0 || changes.All(c => c.Field == "none"))
            throw AppException.Conflict("Phương án chờ không có thay đổi để áp", "Hãy giữ exception mở hoặc đóng bằng xử lý tay.");
        if (!CanApplyProposal(o, changes)) throw AppException.Conflict("Đơn đã gửi xưởng hoặc đã khoá");
        var edited = false;
        if (input.Address is not null && changes.Any(c => c.Field == "address"))
        {
            var res = AddressValidator.Validate(input.Address);
            if (!res.Valid) throw new AppException(400, "Validation failed", null, res.Errors.ToDictionary(k => k.Key, v => new[] { v.Value }));
            changes = changes.Select(c => c.Field == "address" ? c with { To = $"{res.Normalized.Address1}, {res.Normalized.City} {res.Normalized.State} {res.Normalized.Zip}", Value = Json.Ser(res.Normalized) } : c).ToList();
            edited = true;
        }
        // Kiểm tra lại tồn phôi ngay trước khi áp (PRD §13: dữ liệu tồn có thể đã đổi)
        var (ok, why) = await tools.ValidateOption(o, changes);
        if (!ok) throw AppException.Conflict("Đề xuất không còn hợp lệ", why + ". Hãy tạo lại đề xuất.");

        var before = Snapshot(o);
        var replacedDesigns = await ApplyChangesAsync(o, changes);
        if (!string.IsNullOrWhiteSpace(input.Note)) o.Note = string.IsNullOrWhiteSpace(o.Note) ? input.Note : o.Note + "\n" + input.Note;

        var msg = string.IsNullOrWhiteSpace(input.CustomerMessage) ? p.CustomerMessage : input.CustomerMessage.Trim();
        edited |= msg != p.CustomerMessage;
        p.Decision = edited ? ProposalDecision.EditedApproved : ProposalDecision.Approved;
        p.Version++;
        p.DecidedBy = actor; p.DecidedAt = DateTime.UtcNow; p.CustomerMessage = msg; p.ChangesJson = Json.Ser(changes);
        ex.Status = ExceptionStatus.Resolved; ex.ResolvedAt = DateTime.UtcNow;
        o.Version++;
        // Một exception chỉ có thể được giải quyết bằng một phương án. Đánh dấu các
        // proposal anh em để không thể duyệt lại qua tab cũ hoặc bulk action.
        var alternatives = await repo.SiblingPendingProposalsAsync(ex.Id, p.Id);
        foreach (var alternative in alternatives)
        {
            alternative.Decision = ProposalDecision.Rejected;
            alternative.RejectReason = "Đã chọn phương án khác";
            alternative.DecidedBy = actor;
            alternative.DecidedAt = DateTime.UtcNow;
        }
        var pendingConsents = await repo.PendingConsentsForExceptionAsync(ex.Id, p.Id);
        foreach (var consent in pendingConsents) consent.Status = ConsentStatus.Cancelled;
        audit.Log(actor, "Order", o.Id, $"Duyệt đề xuất #{p.Id} ({ex.Code}): {p.Title}", before, Snapshot(o));
        audit.Log(actor, "Proposal", p.Id, p.Decision.ToString(), null, new { p.Title, p.Confidence });

        if (input.SendToCustomer) await NotifyCustomerAsync(o, ex, msg, actor);
        else notifications.OrderUpdated(o);
        await repo.SaveAsync();
        foreach (var (oldKey, oldUrl) in replacedDesigns) await cleanup.DeleteKeyIfUnusedAsync(oldKey, oldUrl);
        await ReturnToReviewAsync(o, actor);
        return o;
    }

    public async Task RejectAsync(int proposalId, string reason, string actor)
    {
        if (string.IsNullOrWhiteSpace(reason)) throw new AppException(400, "Validation failed", null, new Dictionary<string, string[]> { ["reason"] = ["Nhập lý do từ chối"] });
        var p = await repo.ProposalAsync(proposalId) ?? throw AppException.NotFound("Proposal");
        if (p.Decision is not (ProposalDecision.Pending or ProposalDecision.AwaitingCustomerConsent)) throw AppException.Conflict("Đề xuất đã được xử lý");
        p.Decision = ProposalDecision.Rejected; p.RejectReason = reason.Trim(); p.DecidedBy = actor; p.DecidedAt = DateTime.UtcNow;
        p.Version++;
        foreach (var consent in await repo.PendingConsentsForProposalAsync(p.Id)) consent.Status = ConsentStatus.Cancelled;
        audit.Log(actor, "Proposal", p.Id, "Rejected", null, new { p.Title, reason });
        await repo.SaveAsync();
    }

    /// <summary>Đóng exception đã xử lý tay (không áp đề xuất).</summary>
    public async Task DismissAsync(int exceptionId, string note, string actor)
    {
        var ex = await repo.ExceptionAsync(exceptionId) ?? throw AppException.NotFound("Exception");
        if (ex.Status != ExceptionStatus.Open) throw AppException.Conflict("Exception đã đóng");
        ex.Status = ExceptionStatus.Dismissed; ex.ResolvedAt = DateTime.UtcNow;
        var pending = await repo.PendingProposalsAsync(ex.Id);
        foreach (var p in pending)
        {
            p.Decision = ProposalDecision.Rejected;
            p.RejectReason = "Exception đã được xử lý tay";
            p.DecidedBy = actor;
            p.DecidedAt = DateTime.UtcNow;
            p.Version++;
        }
        foreach (var consent in await repo.PendingConsentsForExceptionAsync(ex.Id)) consent.Status = ConsentStatus.Cancelled;
        audit.Log(actor, "Order", ex.OrderId, $"Đóng exception {ex.Code} (xử lý tay)", null, note);
        await repo.SaveAsync();
        await ReturnToReviewAsync(ex.Order!, actor, recheck: false);
    }

    /// <summary>Gắn file in Mặt trước của biến thể (hoặc mặc định của sản phẩm) làm design của dòng.</summary>
    public async Task AddDefaultDesignAsync(OrderLine line, int productId, string? variantArtworkUrl = null)
    {
        if (!string.IsNullOrWhiteSpace(variantArtworkUrl))
        {
            var url = variantArtworkUrl.Trim();
            line.Designs.Add(new OrderLineDesign
            {
                Placement = "Front",
                FileUrl = url,
                FileName = Path.GetFileName(url),
                Dpi = 300,
                Source = "Variant",
                UploadedBy = "system",
            });
        }
        var artworks = (await repo.ArtworksAsync(productId)).Where(a => a.IsActive)
            .Where(a => a.PrintArea is "Front" or "Back" or "Label")
            .GroupBy(a => a.PrintArea).Select(g => g.OrderByDescending(a => a.Version).First());
        foreach (var art in artworks)
        {
            if (line.Designs.Any(d => d.Placement == art.PrintArea)) continue;
            line.Designs.Add(new OrderLineDesign
            {
                Placement = art.PrintArea,
                FileUrl = art.FileUrl,
                FileName = Path.GetFileName(art.FileUrl),
                Dpi = art.Dpi,
                Source = "Product",
                UploadedBy = "system",
            });
        }
    }

    /// <summary>Upload/thay file in Mặt trước cho 1 dòng đơn → đóng ARTWORK_ISSUE "thiếu file" của dòng đó.</summary>
    public async Task<OrderLineDesign> SetDesignAsync(Order o, OrderLine line, string placement, StoredFile f, string fileName, string actor, CancellationToken ct = default)
    {
        if (o.SentAt is not null || o.Status >= OrderStatus.SentToSupplier) throw AppException.Conflict("Đơn đã sang xưởng, không đổi file in được");
        if (placement is not ("Front" or "Back" or "Label")) throw AppException.Bad("Use Front, Back or Label.");
        var d = await repo.DesignAsync(line.Id, placement);
        var before = d?.FileName;
        var oldKey = d?.StorageKey;
        var oldUrl = d?.FileUrl;
        if (d is null) repo.AddDesign(d = new OrderLineDesign { OrderLineId = line.Id, Placement = placement });
        d.FileUrl = f.Url; d.StorageKey = f.Key; d.FileName = fileName; d.ContentType = f.ContentType; d.Size = f.Size;
        d.Dpi = null; d.Source = "Upload"; d.UploadedBy = actor; d.UploadedAt = DateTime.UtcNow;
        audit.Log(actor, "Order", o.Id, $"Upload file in {placement} · {line.Sku}", before, fileName);

        await repo.LoadExceptionsAsync(o);
        foreach (var ex in o.Exceptions.Where(e => e.Status == ExceptionStatus.Open && e.Code == ExceptionCode.ARTWORK_ISSUE && e.OrderLineId == line.Id))
        {
            ex.Status = ExceptionStatus.Resolved; ex.ResolvedAt = DateTime.UtcNow;
            foreach (var p in await repo.PendingProposalsAsync(ex.Id))
            { p.Decision = ProposalDecision.Rejected; p.RejectReason = "Đã upload file in mới"; p.DecidedBy = actor; p.DecidedAt = DateTime.UtcNow; }
            audit.Log(actor, "Order", o.Id, "Đóng ARTWORK_ISSUE (đã có file in)");
        }
        await repo.SaveAsync();
        if (!string.Equals(oldUrl, f.Url, StringComparison.OrdinalIgnoreCase))
            await cleanup.DeleteKeyIfUnusedAsync(oldKey, oldUrl, ct);
        await ReturnToReviewAsync(o, actor);
        return d;
    }

    public async Task RemoveDesignAsync(Order o, OrderLineDesign d, string actor, CancellationToken ct = default)
    {
        if (o.SentAt is not null || o.Status >= OrderStatus.SentToSupplier) throw AppException.Conflict("Đơn đã sang xưởng, không đổi file in được");
        var oldKey = d.StorageKey;
        var oldUrl = d.FileUrl;
        repo.RemoveDesign(d);
        audit.Log(actor, "Order", o.Id, $"Xoá file in {d.Placement}", d.FileName, null);
        await repo.SaveAsync();
        await cleanup.DeleteKeyIfUnusedAsync(oldKey, oldUrl, ct);
    }

    private async Task ReturnToReviewAsync(Order o, string actor, bool recheck = true)
    {
        await repo.LoadExceptionsAsync(o);
        if (o.Exceptions.Any(e => e.Status == ExceptionStatus.Open) || o.Status != OrderStatus.Exception) return;
        if (o.SentAt is not null)
        {
            audit.Log(actor, "Order", o.Id, "Exception → SentToSupplier (xử lý tay)", "Exception", "SentToSupplier");
            o.Status = OrderStatus.SentToSupplier;
            notifications.StatusChanged(o);
            await repo.SaveAsync();
            return;
        }
        if (recheck) await AutoCheckAsync(o, actor);
        else { audit.Log(actor, "Order", o.Id, "Exception → NeedReview", "Exception", "NeedReview"); o.Status = OrderStatus.NeedReview; notifications.StatusChanged(o); await repo.SaveAsync(); }
    }

    private async Task<List<(string? Key, string? Url)>> ApplyChangesAsync(Order o, List<Change> changes)
    {
        var priceChanged = false;
        var replacedDesigns = new List<(string? Key, string? Url)>();
        foreach (var c in changes)
        {
            var line = c.LineId is int lid ? o.Lines.First(l => l.Id == lid) : null;
            switch (c.Field)
            {
                case "supplier":
                    var nextSupplierId = int.Parse(c.Value!);
                    if (o.SentAt is not null && o.SupplierId != nextSupplierId) o.SentAt = null;
                    o.SupplierId = nextSupplierId;
                    break;
                case "blank":
                    var b = await repo.BlankAsync(int.Parse(c.Value!)) ?? throw AppException.NotFound("Blank");
                    line!.BlankId = b.Id; line.BlankName = b.Name; break;
                case "variant":
                    var v = await repo.VariantWithBlankAsync(int.Parse(c.Value!));
                    line!.VariantId = v.Id; line.Sku = v.Sku; line.Color = v.Color; line.Size = v.Size; line.BlankId = v.BlankId; line.BlankName = v.Blank!.Name;
                    if (line.UnitPrice != v.Price) { line.UnitPrice = v.Price; priceChanged = true; }
                    break;
                case "address":
                    var a = Json.De<AddressInput>(c.Value, null!);
                    o.Address1 = a.Address1; o.City = a.City; o.State = a.State; o.Zip = a.Zip; o.AddressVerified = true; break;
                case "mapping":
                    var ms = Json.De<MappingSpec>(c.Value, null!);
                    repo.AddMapping(new SupplierMapping { SupplierId = ms.SupplierId, BlankId = ms.BlankId, Color = ms.Color, Size = ms.Size, SupplierVariantId = ms.SupplierVariantId, SupplierColor = ms.SupplierColor, Cost = ms.Cost, InStock = true });
                    break;
                case "supplierColor":
                    var sc = Json.De<OpsTools.SupplierColorFix>(c.Value, null!);
                    var m = await repo.MappingByIdAsync(sc.MappingId);
                    if (m is not null)
                    {
                        // Lưu làm rule cho mọi size cùng màu chưa map
                        var same = await repo.UnmappedColorsAsync(m);
                        foreach (var x in same.Append(m)) x.SupplierColor = sc.SupplierColor;
                    }
                    break;
                case "artwork":
                    var art = await repo.ArtworkAsync(int.Parse(c.Value!));
                    if (art is not null)
                    {
                        foreach (var x in await repo.ArtworksAsync(art.ProductId)) x.IsActive = x.Id == art.Id;
                        if (line is not null)
                        {
                            const string place = "Front";
                            var d = await repo.DesignAsync(line.Id, place);
                            if (d is not null && !string.Equals(d.FileUrl, art.FileUrl, StringComparison.OrdinalIgnoreCase))
                                replacedDesigns.Add((d.StorageKey, d.FileUrl));
                            if (d is null) repo.AddDesign(d = new OrderLineDesign { OrderLineId = line.Id, Placement = place });
                            d.FileUrl = art.FileUrl; d.StorageKey = null; d.FileName = Path.GetFileName(art.FileUrl); d.Dpi = art.Dpi; d.Source = "Product"; d.UploadedBy = "system"; d.UploadedAt = DateTime.UtcNow;
                        }
                    }
                    break;
            }
        }
        if (priceChanged) await RecalcAsync(o);
        return replacedDesigns;
    }

    public async Task RecalcAsync(Order o)
    {
        var s = await pricing.SettingsAsync();
        o.Subtotal = Money.R(o.Lines.Sum(l => l.UnitPrice * l.Qty));
        o.Tax = Money.R((o.Subtotal - o.Discount) * PricingService.TaxRate(s, o.State));
        o.Total = Money.R(o.Subtotal - o.Discount + o.ShippingFee + o.Tax);
    }

    private async Task NotifyCustomerAsync(Order o, OrderException ex, string msg, string actor)
    {
        var conv = ex.ConversationId is int cid ? await repo.ConversationAsync(cid)
            : await repo.LatestConversationAsync(o.Id);
        if (conv is not null)
        {
            repo.AddMessage(new ChatMessage { ConversationId = conv.Id, Sender = Sender.Staff, SenderName = "Threadrop", Body = msg });
            conv.LastMessageAt = DateTime.UtcNow;
        }
        notifications.OrderUpdated(o, msg);
        audit.Log(actor, "Order", o.Id, "Gửi tin nhắn cho khách", null, msg);
    }

    public static object Snapshot(Order o) => new
    {
        status = o.Status.ToString(),
        o.SupplierId,
        address = $"{o.Address1}, {o.City} {o.State} {o.Zip}",
        o.ShippingMethod,
        o.Total,
        o.Note,
        o.TrackingNumber,
        lines = o.Lines.Select(l => $"{l.Sku} · {l.BlankName} · {l.Color} · {l.Size} ×{l.Qty} @ {l.UnitPrice:0.00}"),
    };

    // ---------------- Trạng thái, gửi xưởng, tracking ----------------

    public async Task ChangeStatusAsync(Order o, OrderStatus to, string actor, string? carrier = null, string? tracking = null, bool force = false, string? trackingUrl = null)
    {
        if (o.Status == to) return;
        if (!force && !Transitions[o.Status].Contains(to)) throw AppException.Conflict($"Không chuyển được {o.Status} → {to}");
        if (to == OrderStatus.Pending && o.Exceptions.Any(e => e.Status == ExceptionStatus.Open)) throw AppException.Conflict("Còn exception chưa xử lý");
        if (to == OrderStatus.Shipped)
        {
            var v = new Validator().Req("trackingNumber", tracking ?? o.TrackingNumber, "Nhập mã tracking").Req("carrier", carrier ?? o.Carrier, "Nhập hãng vận chuyển");
            v.ThrowIfInvalid();
        }
        var before = o.Status;
        if (carrier is not null) o.Carrier = carrier.Trim();
        if (tracking is not null) o.TrackingNumber = tracking.Trim();
        if (trackingUrl is not null) o.TrackingUrl = string.IsNullOrWhiteSpace(trackingUrl) ? null : trackingUrl.Trim();
        o.Status = to;
        var now = DateTime.UtcNow;
        if (to == OrderStatus.SentToSupplier) { o.SentAt = now; o.ShipmentAddedAt ??= now; }
        if (to == OrderStatus.Shipped)
        {
            o.ShippedAt = now;
            o.ShipmentAddedAt ??= now;
        }
        if (to == OrderStatus.Delivered) o.DeliveredAt = now;
        notifications.StatusChanged(o);
        audit.Log(actor, "Order", o.Id, $"Trạng thái {before} → {to}", before.ToString(), to.ToString());
    }

    /// <summary>Gửi xưởng (OP-05): kiểm tra xưởng + địa chỉ + file in, chuyển sang Đang sản xuất (SentToSupplier).</summary>
    public async Task<string> SendToSupplierAsync(Order o, string actor)
    {
        if (o.SentAt is not null) throw AppException.Conflict("Đơn đã gửi xưởng; không gửi lại tự động");
        if (o.Status is not (OrderStatus.Pending or OrderStatus.NeedReview)) throw AppException.Conflict($"Chỉ gửi được đơn Chờ gửi/Chờ duyệt (đang {o.Status})");
        if (o.Exceptions.Any(e => e.Status == ExceptionStatus.Open)) throw AppException.Conflict("Còn vấn đề chưa xử lý");
        if (o.SupplierId is not int sid || await repo.SupplierAsync(sid) is not { IsActive: true })
            throw AppException.Conflict("Đơn chưa có xưởng in", "Hãy gắn xưởng in cho biến thể hoặc chọn xưởng trước khi gửi.");
        if (!AddressValidator.Validate(new AddressInput(o.Address1, o.City, o.State, o.Zip)).Valid)
            throw AppException.Conflict("Địa chỉ giao hàng chưa hợp lệ");
        foreach (var l in o.Lines)
        {
            var mapping = await repo.MappingAsync(o.SupplierId, l.BlankId, l.Color, l.Size);
            if (mapping is null || string.IsNullOrWhiteSpace(mapping.SupplierVariantId) || string.IsNullOrWhiteSpace(mapping.SupplierColor) || !mapping.InStock)
                throw AppException.Conflict("Map xưởng hoặc tồn phôi không còn hợp lệ", $"{l.Sku} {l.Color}/{l.Size}. Hãy kiểm tra lại đơn.");
            var ds = await repo.DesignsAsync(l.Id);
            var printable = ds.Where(d => d.Placement is "Front" or "Back" or "Label").ToList();
            if (!printable.Any(d => d.Placement == "Front"))
                throw AppException.Conflict("Còn dòng thiếu file in", l.ProductName);
            if (printable.Any(d => d.Dpi is < 300))
                throw AppException.Conflict("File in chưa đạt chất lượng", $"{l.ProductName} cần file in tối thiểu 300 dpi.");
        }
        var file = await SupplierFileAsync(o);
        if (o.Status == OrderStatus.NeedReview) { o.Status = OrderStatus.Pending; audit.Log(actor, "Order", o.Id, "Trạng thái NeedReview → Pending (gửi sớm)"); }
        await ChangeStatusAsync(o, OrderStatus.SentToSupplier, actor);
        return file;
    }

    public async Task<string> SupplierFileAsync(Order o)
    {
        var sb = new StringBuilder("external_id,supplier_variant_id,supplier_color,qty,recipient,address1,city,state,zip,country,front_url,shipping,back_url,label_url\n");
        foreach (var l in o.Lines)
        {
            var m = await repo.MappingAsync(o.SupplierId, l.BlankId, l.Color, l.Size);
            var ds = await repo.DesignUrlsAsync(l.Id);
            string? D(string p) => ds.TryGetValue(p, out var u) ? u : null;
            sb.AppendLine(string.Join(',', new[] { o.Code, m?.SupplierVariantId, m?.SupplierColor, l.Qty.ToString(), o.CustomerName, o.Address1, o.City, o.State, o.Zip, o.Country, D("Front"), o.ShippingMethod, D("Back"), D("Label") }.Select(Csv.Esc)));
        }
        return sb.ToString();
    }
}

public static class Csv
{
    public static string Esc(string? s)
    {
        s ??= "";
        // Chặn CSV injection khi mở bằng Excel
        if (s.Length > 0 && "=+-@".Contains(s[0])) s = "'" + s;
        return s.Contains(',') || s.Contains('"') || s.Contains('\n') ? $"\"{s.Replace("\"", "\"\"")}\"" : s;
    }

    public static List<string[]> Parse(string text)
    {
        var rows = new List<string[]>();
        var cur = new List<string>(); var sb = new StringBuilder(); var q = false;
        for (var i = 0; i < text.Length; i++)
        {
            var ch = text[i];
            if (q)
            {
                if (ch == '"' && i + 1 < text.Length && text[i + 1] == '"') { sb.Append('"'); i++; }
                else if (ch == '"') q = false;
                else sb.Append(ch);
            }
            else if (ch == '"') q = true;
            else if (ch == ',') { cur.Add(sb.ToString()); sb.Clear(); }
            else if (ch == '\n' || ch == '\r')
            {
                if (ch == '\r' && i + 1 < text.Length && text[i + 1] == '\n') i++;
                cur.Add(sb.ToString()); sb.Clear();
                if (cur.Any(c => c.Length > 0)) rows.Add(cur.ToArray());
                cur = new();
            }
            else sb.Append(ch);
        }
        cur.Add(sb.ToString());
        if (cur.Any(c => c.Length > 0)) rows.Add(cur.ToArray());
        return rows;
    }
}

/// <summary>
/// Mỗi phút, gửi đơn đã hết cửa sổ thay đổi sang xưởng. Trước khi gửi luôn kiểm tra lại
/// thông tin giao hàng, xưởng và artwork để dữ liệu thay đổi trong hai giờ không bị bỏ sót.
/// Đơn có exception mở hoặc không còn hợp lệ sẽ được giữ lại để nhân viên xử lý.
/// </summary>
public class LifecycleWorker(IServiceScopeFactory sf, ILogger<LifecycleWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                using var scope = sf.CreateScope();
                var repository = scope.ServiceProvider.GetRequiredService<ILifecycleRepository>();
                var orders = scope.ServiceProvider.GetRequiredService<OrderService>();
                var now = DateTime.UtcNow;
                var due = await repository.DueOrdersAsync(now, ct);
                var sent = 0;
                foreach (var o in due)
                {
                    try
                    {
                        // Re-check first: inventory, artwork, address or supplier details can have changed since checkout.
                        await orders.AutoCheckAsync(o, "system:lifecycle");
                        if (o.Status != OrderStatus.NeedReview || o.Exceptions.Any(e => e.Status == ExceptionStatus.Open))
                        {
                            log.LogInformation("Order {Code} was held after the final pre-send check", o.Code);
                            continue;
                        }

                        await orders.SendToSupplierAsync(o, "system:lifecycle");
                        sent++;
                    }
                    catch (Exception e)
                    {
                        // A single malformed order must never prevent other eligible orders from being sent.
                        log.LogError(e, "Could not automatically send order {Code}", o.Code);
                    }
                }
                if (due.Count > 0)
                {
                    await repository.SaveAsync(ct);
                    log.LogInformation("Automatic dispatch finished: {Sent}/{Due} eligible orders sent", sent, due.Count);
                }
            }
            catch (Exception e) when (e is not OperationCanceledException) { log.LogError(e, "LifecycleWorker"); }
            await Task.Delay(TimeSpan.FromMinutes(1), ct);
        }
    }
}
