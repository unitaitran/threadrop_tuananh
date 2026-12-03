using Threadrop.Api.Domain;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public class OrderTrackingService(IOrderTrackingRepository repository, ExceptionAgent agent, OrderService orders, Audit audit, ShopNotifications notifications)
{
    public async Task<object> TrackAsync(string code, string email) => await TrackView(await FindOrder(code, email));
    public async Task<object> GetConsentAsync(string token)
    {
        new Validator().Req("token", token).ThrowIfInvalid();
        var req = await repository.ConsentByTokenAsync(token.Trim()) ?? throw AppException.NotFound("Consent request");
        if (req.Status == ConsentStatus.Pending && req.ExpiresAt <= DateTime.UtcNow)
        {
            req.Status = ConsentStatus.Expired;
            await repository.SaveAsync();
        }
        var p = req.Proposal!;
        var o = p.Exception!.Order!;
        var changes = Json.De(p.ChangesJson, new List<Change>())
            .Where(c => c.Field != "none")
            .Select(c => new { c.Field, c.Label, c.From, c.To })
            .ToList();
        return new
        {
            token = req.Token,
            status = req.Status.ToString(),
            req.ExpiresAt,
            req.RespondedAt,
            orderCode = o.Code,
            orderStatus = o.Status.ToString(),
            proposalTitle = p.Title,
            customerMessage = p.CustomerMessage,
            priceDelta = p.PriceDelta,
            changes,
        };
    }
    public async Task<object> RespondConsentAsync(string token, bool approved, string? source)
    {
        new Validator().Req("token", token).ThrowIfInvalid();
        await orders.RespondToConsentAsync(token.Trim(), approved, string.IsNullOrWhiteSpace(source) ? "track" : source.Trim());
        return await GetConsentAsync(token.Trim());
    }
    public async Task<object> RequestChangeAsync(Threadrop.Api.Endpoints.ChangeRequestIn request)
    {
        var order = await FindOrder(request.Code, request.Email);
        await CreateCustomerRequest(order, request.Field, request.LineId, request.To, request.Address, request.Note, ExceptionSource.Form, null,
            $"[Form] {request.Field} → {request.To ?? FormatAddr(request.Address)}{(string.IsNullOrWhiteSpace(request.Note) ? "" : $" · {request.Note}")}");
        return await TrackView(order);
    }
    private static string FormatAddr(AddressInput? a) => a is null ? "" : $"{a.Address1}, {a.City} {a.State} {a.Zip}";

    public async Task<Order> FindOrder(string code, string email)
    {
        new Validator().Req("code", code).Req("email", email).ThrowIfInvalid();
        var o = await repository.FindOrderAsync(code.Trim().ToUpper());
        // Cùng một lỗi cho "sai mã" và "sai email" để không lộ đơn tồn tại (CS-03)
        if (o is null || !string.Equals(o.Email, email.Trim(), StringComparison.OrdinalIgnoreCase))
            throw new AppException(404, "We couldn’t find that order", "Check the order number and email from your confirmation.");
        return o;
    }

    /// <summary>Shared intake contract for the actual request writer and safe fixture replay.</summary>
    public async Task<ExceptionAgent.ChangeRequest> NormalizeChangeRequestAsync(Order o, string field, int? lineId, string? to,
        AddressInput? address, string? note)
    {
        if (!OrderService.IsEditable(o)) throw AppException.Conflict("This order can’t be changed anymore", "It has already gone to print.");
        var v = new Validator().Must(field is "size" or "color" or "address" or "cancel", "field", "Choose size, color, address or cancellation").Max("note", note, 500);
        v.ThrowIfInvalid();
        if (field == "address")
        {
            var res = AddressValidator.Validate(address ?? new AddressInput("", "", "", ""));
            if (!res.Valid) throw new AppException(400, "Validation failed", null, res.Errors.ToDictionary(k => k.Key, x => new[] { x.Value }));
            address = res.Normalized;
        }
        else if (field is "size" or "color")
        {
            var line = o.Lines.FirstOrDefault(l => l.Id == lineId) ?? throw new AppException(400, "Validation failed", null, new Dictionary<string, string[]> { ["lineId"] = ["Pick an item"] });
            var cur = await repository.FindVariantAsync(line.VariantId);
            var ok = await repository.HasChangeOptionAsync(cur, field, to);
            if (!ok || string.IsNullOrWhiteSpace(to)) throw new AppException(400, "Validation failed", null, new Dictionary<string, string[]> { ["to"] = ["That option can’t be printed"] });
            lineId = line.Id;
        }
        if (o.Exceptions.Any(e =>
            e.Status == ExceptionStatus.Open
            && e.Code == ExceptionCode.CUSTOMER_REQUEST
            && e.OrderLineId == lineId
            && string.Equals(Json.De<ExceptionAgent.ChangeRequest?>(e.RequestJson, null)?.Field, field, StringComparison.OrdinalIgnoreCase)))
            throw AppException.Conflict("A change request is already pending review", "Our team is reviewing your previous request.");
        return new(field, lineId, to, address);
    }

    /// <summary>Tạo exception CUSTOMER_REQUEST (SF-07, CS-04). Chỉ khi đơn chưa sang xưởng và lựa chọn hợp lệ.</summary>
    public async Task<OrderException> CreateCustomerRequest(Order o, string field, int? lineId, string? to,
        AddressInput? address, string? note, ExceptionSource source, int? conversationId, string customerText)
    {
        var normalized = await NormalizeChangeRequestAsync(o, field, lineId, to, address, note);
        lineId = normalized.LineId;
        to = normalized.To;
        address = normalized.Address;
        var ex = new OrderException
        {
            OrderId = o.Id, OrderLineId = lineId, Code = ExceptionCode.CUSTOMER_REQUEST, Source = source, ConversationId = conversationId,
            Detail = field == "address" ? $"Khách đổi địa chỉ → {FormatAddr(address)}" : field == "cancel" ? "Khách yêu cầu hủy đơn/hoàn tiền trước khi in" : $"Khách đổi {(field == "size" ? "size" : "màu")} → {to}",
            CustomerText = customerText, RequestJson = Json.Ser(new ExceptionAgent.ChangeRequest(field, lineId, to, address)), DueAt = o.EditableUntil,
        };
        o.Exceptions.Add(ex);
        var before = o.Status;
        o.Status = OrderStatus.Exception;
        audit.Log(o.Email, "Order", o.Id, $"Khách yêu cầu đổi ({source})", before.ToString(), ex.Detail);
        notifications.ChangeRequested(o);
        await repository.SaveAsync();
        await agent.RunAsync(ex.Id);
        await repository.SaveAsync();
        return ex;
    }

    public async Task<object> TrackView(Order o)
    {
        var s = await repository.SettingsAsync();
        var labels = Json.De(s.StatusLabelsJson, new Dictionary<string, string>());
        string L(string k, string d) => labels.TryGetValue(k, out var v) && !string.IsNullOrWhiteSpace(v) ? v : d;
        var st = o.Status;
        var inReview = st is OrderStatus.Paid or OrderStatus.NeedReview or OrderStatus.Exception or OrderStatus.Pending;
        var stepIdx = st switch
        {
            OrderStatus.Paid => 0, OrderStatus.NeedReview or OrderStatus.Exception or OrderStatus.Pending => 1,
            OrderStatus.SentToSupplier => 2, OrderStatus.Shipped => 3, OrderStatus.Delivered => 4, _ => -1,
        };
        var arrives = PricingService.ArrivalRange(o.ShippingMethod == "Express" ? s.ExpressDaysMin : s.StandardDaysMin, o.ShippingMethod == "Express" ? s.ExpressDaysMax : s.StandardDaysMax, o.PlacedAt);
        var timeline = new[]
        {
            new { key = "Paid", label = L("Paid", "Paid"), at = (DateTime?)o.PlacedAt, note = (string?)null },
            new { key = "Review", label = L("NeedReview", "In review"), at = (DateTime?)null, note = inReview && OrderService.IsEditable(o) ? "You can still make changes now" : st == OrderStatus.Exception ? "We’re checking a detail on your order" : null },
            new { key = "SentToSupplier", label = L("SentToSupplier", "Sent to print"), at = o.SentAt, note = o.SentAt is null ? $"~{o.EditableUntil:O}" : null },
            new { key = "Shipped", label = L("Shipped", "Shipped"), at = o.ShippedAt, note = o.TrackingNumber is null ? null : $"{o.Carrier} · {o.TrackingNumber}" },
            new { key = "Delivered", label = L("Delivered", "Delivered"), at = o.DeliveredAt, note = o.DeliveredAt is null ? arrives : null },
        };

        // Lựa chọn hợp lệ cho form đổi (chỉ hiện tổ hợp in được)
        var lines = new List<object>();
        foreach (var l in o.Lines)
        {
            var cur = await repository.FindVariantWithProductAsync(l.VariantId);
            var sibs = await repository.SiblingsAsync(cur);
            lines.Add(new
            {
                l.Id, l.ProductName, l.Sku, l.BlankName, l.Color, l.Size, l.Qty, l.UnitPrice, ageGroup = cur.AgeGroup,
                image = cur.Product!.Images.OrderBy(i => i.Color == cur.Color ? 0 : 1).ThenBy(i => i.Sort).FirstOrDefault()?.Url, colorHex = cur.ColorHex,
                sizeOptions = sibs.Where(v => v.Color == cur.Color && v.AgeGroup == cur.AgeGroup).OrderBy(v => Sizes.Key(v.Size)).Select(v => new { v.Size, priceDelta = v.Price - l.UnitPrice }),
                colorOptions = sibs.Where(v => v.Size == cur.Size && v.AgeGroup == cur.AgeGroup).GroupBy(v => v.Color).Select(g => new { color = g.Key, hex = g.First().ColorHex, priceDelta = g.First().Price - l.UnitPrice }),
            });
        }
        var pending = o.Exceptions.Where(e => e.Code == ExceptionCode.CUSTOMER_REQUEST && e.Status == ExceptionStatus.Open).Select(e => new { e.Id, e.Detail, e.CreatedAt });
        return new
        {
            o.Code, o.Email, name = o.CustomerName, status = st.ToString(), statusLabel = L(st.ToString(), st.ToString()), o.PlacedAt, o.EditableUntil,
            editable = OrderService.IsEditable(o), o.Total, o.Subtotal, o.ShippingFee, o.Tax, o.Discount, o.ShippingMethod, arrives,
            items = o.Lines.Sum(l => l.Qty), address = new { o.Address1, o.City, o.State, o.Zip }, o.Carrier, o.TrackingNumber, o.TrackingUrl,
            stepIndex = stepIdx, timeline, lines, pendingRequests = pending,
        };
    }
}
