using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;

namespace Threadrop.Api.Services;

public record CreatePaymentIntentIn(
    string Email,
    string FirstName,
    string LastName,
    string Address1,
    string City,
    string State,
    string Zip,
    string ShippingMethod,
    string? DiscountCode,
    string? Note,
    long? CartVersion = null,
    decimal? ExpectedTotal = null);

public record RefundOrderIn(long? AmountCents = null, string? Reason = null);

public record CheckoutLineSnapshot(
    int VariantId,
    int ProductId,
    string ProductName,
    string Sku,
    string Slug,
    int BlankId,
    string BlankName,
    int? SupplierId,
    string? SupplierName,
    string Color,
    string Size,
    int Qty,
    decimal UnitPrice,
    string? ArtworkUrl);

public record CheckoutOrderSplitSnapshot(
    int? SupplierId,
    string SplitKey,
    decimal Subtotal,
    decimal Discount,
    decimal ShippingFee,
    decimal Tax,
    decimal Total,
    long AmountChargedCents,
    List<CheckoutLineSnapshot> Lines);

public record CheckoutSnapshot(
    string Email,
    string FirstName,
    string LastName,
    AddressInput Address,
    string ShippingMethod,
    string? DiscountCode,
    string? Note,
    string Arrives,
    List<CheckoutOrderSplitSnapshot> Splits);

public sealed class StripePaymentService(
    AppDb db,
    CartService cart,
    PricingService pricing,
    IOrderRepository orderRepo,
    OrderService orders,
    IStripeGateway stripe,
    Audit audit,
    ShopNotifications notifications,
    IHttpContextAccessor http,
    ILogger<StripePaymentService> log)
{
    public static long ToCents(decimal usd) => (long)Math.Round(usd * 100m, 0, MidpointRounding.AwayFromZero);
    public static decimal FromCents(long cents) => Money.R(cents / 100m);

    public async Task<object> CreatePaymentIntentAsync(CreatePaymentIntentIn r, CancellationToken ct = default)
    {
        var (session, lines) = await cart.ReadAsync();
        if (r.CartVersion != session.Version) throw AppException.Conflict("CART_VERSION_CONFLICT");

        var v = new Validator();
        v.Req("email", r.Email).Email("email", r.Email).Max("email", r.Email, 200)
         .Req("firstName", r.FirstName).Max("firstName", r.FirstName, 80)
         .Req("lastName", r.LastName).Max("lastName", r.LastName, 80)
         .Max("note", r.Note, 500)
         .Must(lines is { Count: > 0 }, "lines", "Your bag is empty")
         .Must(lines is null || lines.All(l => l.Qty is > 0 and <= VariantEligibility.MaxQuantityPerVariant), "lines", "Quantity must be 1–20");
        var addr = AddressValidator.Validate(new AddressInput(r.Address1, r.City, r.State, r.Zip));
        foreach (var (k, msg) in addr.Errors) v.Add(k, msg);
        v.ThrowIfInvalid();

        var safeLines = lines ?? [];
        var quote = await pricing.QuoteAsync(new QuoteIn(safeLines, r.DiscountCode, r.ShippingMethod, addr.Normalized.State));
        if (r.ExpectedTotal is null || quote.Total != r.ExpectedTotal)
            throw AppException.Conflict("PRICE_CHANGED", "Your bag total changed. Please review it again.");
        if (quote.Lines.Count != safeLines.Count || quote.Lines.Any(l => !l.Available))
            throw new AppException(409, "Some items are unavailable", string.Join("; ", quote.Lines.Where(l => !l.Available).Select(l => $"{l.ProductName} {l.Size}: {l.Problem}")));
        if (quote.DiscountError is not null)
            throw new AppException(400, "Validation failed", null, new Dictionary<string, string[]> { ["discountCode"] = [quote.DiscountError] });

        var totalCents = ToCents(quote.Total);
        if (totalCents < 50)
            throw AppException.Bad("INVALID_AMOUNT", "Order total must be at least $0.50 USD for card payment.");

        var variants = await orderRepo.CheckoutVariantsAsync(safeLines.Select(l => l.VariantId).ToList());
        var groups = quote.Lines.GroupBy(ql => variants[ql.VariantId].SupplierId).ToList();

        // Allocate discount, shipping, and tax across supplier splits so sum(AmountChargedCents) == totalCents exactly.
        var quoteTaxCents = ToCents(quote.Tax);
        var remainingDiscount = quote.Discount;
        var remainingTaxCents = quoteTaxCents;
        var totalTaxableBasis = Math.Max(0m, quote.Subtotal - quote.Discount);
        var splits = new List<CheckoutOrderSplitSnapshot>();

        for (var gi = 0; gi < groups.Count; gi++)
        {
            var g = groups[gi];
            var gLines = g.ToList();
            var gSubtotal = Money.R(gLines.Sum(l => l.LineTotal));
            var gDiscount = gi == groups.Count - 1
                ? remainingDiscount
                : Money.R(quote.Subtotal > 0 ? quote.Discount * (gSubtotal / quote.Subtotal) : 0m);
            remainingDiscount = Math.Max(0m, remainingDiscount - gDiscount);
            var gShip = gi == 0 ? quote.Shipping : 0m;
            var gTaxable = Math.Max(0m, gSubtotal - gDiscount);
            var gTaxCents = gi == groups.Count - 1
                ? remainingTaxCents
                : (long)Math.Round(totalTaxableBasis > 0 ? quoteTaxCents * (gTaxable / totalTaxableBasis) : 0m, 0, MidpointRounding.AwayFromZero);
            gTaxCents = Math.Clamp(gTaxCents, 0, remainingTaxCents);
            remainingTaxCents -= gTaxCents;
            var gTax = FromCents(gTaxCents);
            var gTotalCents = ToCents(gSubtotal - gDiscount + gShip) + gTaxCents;
            var gTotal = FromCents(gTotalCents);

            var lineSnapshots = gLines.Select(ql =>
            {
                var vv = variants[ql.VariantId];
                return new CheckoutLineSnapshot(
                    vv.Id,
                    vv.ProductId,
                    ql.ProductName,
                    vv.Sku,
                    ql.Slug,
                    vv.BlankId,
                    vv.Blank!.Name,
                    vv.SupplierId,
                    vv.Supplier?.Name,
                    vv.Color,
                    vv.Size,
                    ql.Qty,
                    vv.Price,
                    vv.ArtworkUrl);
            }).ToList();

            splits.Add(new CheckoutOrderSplitSnapshot(
                g.Key,
                g.Key?.ToString() ?? "unassigned",
                gSubtotal,
                gDiscount,
                gShip,
                gTax,
                gTotal,
                gTotalCents,
                lineSnapshots));
        }

        // Guard against any 1-cent rounding drift in pre-tax components vs totalCents.
        var sumSplitCents = splits.Sum(s => s.AmountChargedCents);
        if (sumSplitCents != totalCents && splits.Count > 0)
        {
            var diff = totalCents - sumSplitCents;
            var last = splits[^1];
            var adjusted = last.AmountChargedCents + diff;
            splits[^1] = last with { AmountChargedCents = adjusted, Total = FromCents(adjusted) };
        }

        var email = r.Email.Trim().ToLowerInvariant();
        var snapshot = new CheckoutSnapshot(
            email,
            r.FirstName.Trim(),
            r.LastName.Trim(),
            addr.Normalized,
            quote.ShippingMethod,
            quote.DiscountCode,
            r.Note?.Trim(),
            quote.Arrives,
            splits);

        var attempt = new CheckoutAttempt
        {
            CartSessionId = session.Id,
            CartVersion = session.Version,
            CustomerId = session.CustomerId,
            Email = email,
            AmountCents = totalCents,
            Currency = "usd",
            SnapshotJson = Json.Ser(snapshot),
            Status = CheckoutAttemptStatus.Pending,
            ExpiresAt = DateTime.UtcNow.AddHours(2),
        };
        db.CheckoutAttempts.Add(attempt);
        await db.SaveChangesAsync(ct);

        try
        {
            var pi = await stripe.CreatePaymentIntentAsync(
                attempt.AmountCents,
                attempt.Currency,
                attempt.Email,
                attempt.AttemptKey,
                $"pi_attempt_{attempt.AttemptKey}",
                ct);

            attempt.StripePaymentIntentId = pi.Id;
            await db.SaveChangesAsync(ct);

            return new
            {
                attemptKey = attempt.AttemptKey,
                clientSecret = pi.ClientSecret,
                paymentIntentId = pi.Id,
                amountCents = attempt.AmountCents,
                currency = attempt.Currency,
            };
        }
        catch (Exception ex)
        {
            attempt.Status = CheckoutAttemptStatus.Failed;
            attempt.FailureReason = ex.Message.Length > 500 ? ex.Message[..500] : ex.Message;
            await db.SaveChangesAsync(ct);
            throw;
        }
    }

    public async Task<object> GetAttemptStatusAsync(string attemptKey, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(attemptKey)) throw AppException.NotFound("Checkout attempt");
        var attempt = await db.CheckoutAttempts.FirstOrDefaultAsync(a => a.AttemptKey == attemptKey.Trim(), ct)
            ?? throw AppException.NotFound("Checkout attempt");

        await EnsureAttemptAccessAsync(attempt, ct);

        if (attempt.Status == CheckoutAttemptStatus.Pending && !string.IsNullOrWhiteSpace(attempt.StripePaymentIntentId))
        {
            try
            {
                var pi = await stripe.GetPaymentIntentAsync(attempt.StripePaymentIntentId, ct);
                if (string.Equals(pi.Status, "succeeded", StringComparison.OrdinalIgnoreCase))
                {
                    await FulfillAttemptAsync(attempt.Id, pi, ct);
                }
                else if (string.Equals(pi.Status, "canceled", StringComparison.OrdinalIgnoreCase)
                    || (string.Equals(pi.Status, "requires_payment_method", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(pi.LastErrorMessage)))
                {
                    await db.CheckoutAttempts
                        .Where(a => a.Id == attempt.Id && a.Status == CheckoutAttemptStatus.Pending)
                        .ExecuteUpdateAsync(s => s
                            .SetProperty(a => a.Status, CheckoutAttemptStatus.Failed)
                            .SetProperty(a => a.FailureReason, pi.LastErrorMessage ?? "Payment could not be completed."), ct);
                }
                attempt = await db.CheckoutAttempts.AsNoTracking().FirstAsync(a => a.Id == attempt.Id, ct);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                log.LogWarning(ex, "Unable to refresh Stripe PaymentIntent {PaymentIntentId} for attempt {AttemptKey}", attempt.StripePaymentIntentId, attempt.AttemptKey);
            }
        }

        var createdOrders = await db.Orders.AsNoTracking()
            .Where(o => o.CheckoutAttemptId == attempt.Id)
            .OrderBy(o => o.Id)
            .Select(o => new { o.Code, o.Total, status = o.Status.ToString(), o.SupplierId, o.EditableUntil })
            .ToListAsync(ct);

        return new
        {
            attemptKey = attempt.AttemptKey,
            status = attempt.Status.ToString().ToLowerInvariant(),
            email = attempt.Email,
            amountCents = attempt.AmountCents,
            failureReason = attempt.FailureReason,
            orders = createdOrders,
        };
    }

    private async Task EnsureAttemptAccessAsync(CheckoutAttempt attempt, CancellationToken ct)
    {
        var customerId = http.HttpContext?.User.AsCustomer()?.UserId();
        var cartToken = http.HttpContext?.Request.Headers["X-Cart-Token"].ToString();
        if (!string.IsNullOrWhiteSpace(cartToken))
        {
            var ownsCart = await db.CartSessions.AsNoTracking()
                .AnyAsync(c => c.Id == attempt.CartSessionId && c.Token == cartToken && c.CustomerId == customerId, ct);
            if (ownsCart) return;
        }
        if (customerId is int cid && attempt.CustomerId == cid) return;
        throw AppException.NotFound("Checkout attempt");
    }

    public async Task<object> HandleWebhookAsync(string payload, string signatureHeader, CancellationToken ct = default)
    {
        var evt = stripe.ParseWebhookEvent(payload, signatureHeader);

        var inbox = new StripeEventInbox
        {
            EventId = evt.EventId,
            Type = evt.Type,
            ObjectId = evt.ObjectId,
            Status = StripeEventStatus.Received,
            Attempts = 1,
        };

        db.StripeEventInbox.Add(inbox);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            db.ChangeTracker.Clear();
            var existing = await db.StripeEventInbox.FirstOrDefaultAsync(x => x.EventId == evt.EventId, ct);
            if (existing is { Status: StripeEventStatus.Processed or StripeEventStatus.Ignored })
                return new { received = true, duplicate = true };
            if (existing is null) throw;
            inbox = existing;
            inbox.Attempts++;
        }

        try
        {
            switch (evt.Type)
            {
                case "payment_intent.succeeded" when evt.PaymentIntent is not null:
                {
                    var pi = evt.PaymentIntent;
                    if (string.IsNullOrWhiteSpace(pi.CardLast4))
                        pi = await stripe.GetPaymentIntentAsync(pi.Id, ct);
                    var attempt = await FindAttemptForIntentAsync(pi, ct);
                    if (attempt is null)
                    {
                        inbox.Status = StripeEventStatus.Ignored;
                    }
                    else
                    {
                        await FulfillAttemptAsync(attempt.Id, pi, ct);
                        inbox.Status = StripeEventStatus.Processed;
                    }
                    break;
                }
                case "payment_intent.payment_failed" when evt.PaymentIntent is not null:
                {
                    var attempt = await FindAttemptForIntentAsync(evt.PaymentIntent, ct);
                    if (attempt is not null)
                    {
                        await db.CheckoutAttempts
                            .Where(a => a.Id == attempt.Id && a.Status == CheckoutAttemptStatus.Pending)
                            .ExecuteUpdateAsync(s => s
                                .SetProperty(a => a.Status, CheckoutAttemptStatus.Failed)
                                .SetProperty(a => a.FailureReason, evt.PaymentIntent.LastErrorMessage ?? "Card payment failed"), ct);
                        inbox.Status = StripeEventStatus.Processed;
                    }
                    else inbox.Status = StripeEventStatus.Ignored;
                    break;
                }
                case "charge.refunded" or "refund.created" or "refund.updated" or "refund.failed" or "charge.refund.updated" when evt.Refund is not null:
                {
                    await SyncWebhookRefundAsync(evt.Refund, ct);
                    inbox.Status = StripeEventStatus.Processed;
                    break;
                }
                default:
                    inbox.Status = StripeEventStatus.Ignored;
                    break;
            }

            inbox.ProcessedAt = DateTime.UtcNow;
            inbox.LastError = null;
            await db.SaveChangesAsync(ct);
            return new { received = true, eventId = evt.EventId, status = inbox.Status.ToString().ToLowerInvariant() };
        }
        catch (Exception ex)
        {
            inbox.Status = StripeEventStatus.Failed;
            inbox.LastError = ex.Message.Length > 500 ? ex.Message[..500] : ex.Message;
            await db.SaveChangesAsync(ct);
            throw;
        }
    }

    private async Task<CheckoutAttempt?> FindAttemptForIntentAsync(StripePaymentIntentResult pi, CancellationToken ct)
    {
        var attempt = await db.CheckoutAttempts.AsNoTracking()
            .FirstOrDefaultAsync(a => a.StripePaymentIntentId == pi.Id, ct);
        if (attempt is null && pi.Metadata.TryGetValue("attemptKey", out var key) && !string.IsNullOrWhiteSpace(key))
            attempt = await db.CheckoutAttempts.AsNoTracking().FirstOrDefaultAsync(a => a.AttemptKey == key, ct);
        return attempt;
    }

    public async Task FulfillAttemptAsync(int attemptId, StripePaymentIntentResult pi, CancellationToken ct = default)
    {
        if (!string.Equals(pi.Status, "succeeded", StringComparison.OrdinalIgnoreCase)) return;

        var probe = await db.CheckoutAttempts.AsNoTracking().FirstOrDefaultAsync(a => a.Id == attemptId, ct);
        if (probe is null || probe.Status == CheckoutAttemptStatus.Paid) return;

        if (!string.Equals(pi.Currency, probe.Currency, StringComparison.OrdinalIgnoreCase) || pi.AmountReceivedCents < probe.AmountCents)
        {
            await db.CheckoutAttempts
                .Where(a => a.Id == attemptId && a.Status == CheckoutAttemptStatus.Pending)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(a => a.Status, CheckoutAttemptStatus.Failed)
                    .SetProperty(a => a.FailureReason, $"Amount/currency mismatch (received {pi.AmountReceivedCents} {pi.Currency})"), ct);
            return;
        }

        var snapshot = Json.De<CheckoutSnapshot?>(probe.SnapshotJson, null)
            ?? throw new InvalidOperationException($"CheckoutAttempt {attemptId} has invalid snapshot");

        var createdOrders = new List<Order>();
        var strategy = db.Database.CreateExecutionStrategy();
        await strategy.ExecuteAsync(async () =>
        {
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            var now = DateTime.UtcNow;
            var claimed = await db.CheckoutAttempts
                .Where(a => a.Id == attemptId && a.Status != CheckoutAttemptStatus.Paid)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(a => a.Status, CheckoutAttemptStatus.Paid)
                    .SetProperty(a => a.PaidAt, now)
                    .SetProperty(a => a.FailureReason, (string?)null)
                    .SetProperty(a => a.StripePaymentIntentId, pi.Id), ct);

            if (claimed == 0)
            {
                await tx.CommitAsync(ct);
                return;
            }

            var s = await pricing.SettingsAsync();
            var baseSeq = await orders.NextSeqAsync();
            createdOrders.Clear();

            for (var gi = 0; gi < snapshot.Splits.Count; gi++)
            {
                var split = snapshot.Splits[gi];
                var o = new Order
                {
                    Code = $"TD{baseSeq + gi}",
                    CustomerId = probe.CustomerId,
                    SupplierId = split.SupplierId,
                    Email = snapshot.Email,
                    FirstName = snapshot.FirstName,
                    LastName = snapshot.LastName,
                    Address1 = snapshot.Address.Address1,
                    City = snapshot.Address.City,
                    State = snapshot.Address.State,
                    Zip = snapshot.Address.Zip,
                    AddressVerified = true,
                    ShippingMethod = snapshot.ShippingMethod,
                    Subtotal = split.Subtotal,
                    Discount = split.Discount,
                    DiscountCode = snapshot.DiscountCode,
                    ShippingFee = split.ShippingFee,
                    Tax = split.Tax,
                    Total = split.Total,
                    Status = OrderStatus.Paid,
                    PlacedAt = now,
                    EditableUntil = now.AddMinutes(s.EditWindowMinutes),
                    Note = snapshot.Note,
                    PaymentRef = pi.Id,
                    CardLast4 = pi.CardLast4,
                    CheckoutAttemptId = probe.Id,
                    SplitKey = split.SplitKey,
                    AmountChargedCents = split.AmountChargedCents,
                    RefundedCents = 0,
                };

                foreach (var ls in split.Lines)
                {
                    var line = new OrderLine
                    {
                        VariantId = ls.VariantId,
                        ProductName = ls.ProductName,
                        Sku = ls.Sku,
                        BlankId = ls.BlankId,
                        BlankName = ls.BlankName,
                        SupplierId = ls.SupplierId,
                        SupplierName = ls.SupplierName,
                        Color = ls.Color,
                        Size = ls.Size,
                        Qty = ls.Qty,
                        UnitPrice = ls.UnitPrice,
                    };
                    await orders.AddDefaultDesignAsync(line, ls.ProductId, ls.ArtworkUrl);
                    o.Lines.Add(line);
                }

                orderRepo.AddOrder(o);
                notifications.OrderConfirmed(o, snapshot.Arrives);
                createdOrders.Add(o);
            }

            await db.SaveChangesAsync(ct);

            foreach (var (o, split) in createdOrders.Zip(snapshot.Splits))
            {
                audit.Log(o.Email, "Order", o.Id,
                    snapshot.Splits.Count > 1
                        ? $"Đặt hàng & thanh toán Stripe (tách theo xưởng, {snapshot.Splits.Count} đơn)"
                        : "Đặt hàng & thanh toán Stripe",
                    null, new { o.Total, o.AmountChargedCents, o.PaymentRef, o.SupplierId });
                foreach (var ls in split.Lines)
                    orderRepo.AddEvent(new AnalyticsEvent { Type = "purchase", Sku = ls.Sku, ProductSlug = ls.Slug, Value = Money.R(ls.UnitPrice * ls.Qty), OrderCode = o.Code });
            }

            await db.CartSessions
                .Where(c => c.Id == probe.CartSessionId && c.Version == probe.CartVersion)
                .ExecuteUpdateAsync(setters => setters
                    .SetProperty(c => c.LinesJson, "[]")
                    .SetProperty(c => c.Version, c => c.Version + 1)
                    .SetProperty(c => c.UpdatedAt, now), ct);

            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        });

        foreach (var o in createdOrders)
        {
            await orders.AutoCheckAsync(o, "system", preferAsyncAgent: true);
        }
        if (createdOrders.Count > 0) await db.SaveChangesAsync(ct);
    }

    public async Task<object> RefundOrderAsync(int orderId, RefundOrderIn request, ClaimsPrincipal user, CancellationToken ct = default)
    {
        var order = await db.Orders.Include(o => o.Exceptions).FirstOrDefaultAsync(o => o.Id == orderId, ct)
            ?? throw AppException.NotFound("Order");

        if (string.IsNullOrWhiteSpace(order.PaymentRef) || !order.PaymentRef.StartsWith("pi_", StringComparison.Ordinal) || order.AmountChargedCents is not > 0)
            throw AppException.Conflict("Đơn này không thanh toán qua Stripe; hãy dùng chức năng đổi trạng thái nếu cần đánh dấu hoàn tiền.");

        var maxOrderCents = order.AmountChargedCents.Value;
        var inflightOrDoneOrderCents = await db.PaymentRefunds
            .Where(r => r.OrderId == order.Id && r.Status != PaymentRefundStatus.Failed && r.Status != PaymentRefundStatus.Cancelled)
            .SumAsync(r => r.AmountCents, ct);
        var effectiveRefunded = Math.Max(order.RefundedCents, inflightOrDoneOrderCents);
        var remainingOrderCents = maxOrderCents - effectiveRefunded;
        if (remainingOrderCents <= 0)
            throw AppException.Conflict("Đơn hàng đã được hoàn hết số tiền đã thu.");

        var amountCents = request.AmountCents ?? remainingOrderCents;
        if (amountCents <= 0 || amountCents > remainingOrderCents)
            throw AppException.Bad("INVALID_REFUND_AMOUNT", $"Số tiền hoàn phải từ $0.01 đến {FromCents(remainingOrderCents):C2}.");

        // Also enforce cap across all split orders sharing this PaymentIntent.
        var attempt = order.CheckoutAttemptId is int cid
            ? await db.CheckoutAttempts.AsNoTracking().FirstOrDefaultAsync(a => a.Id == cid, ct)
            : null;
        if (attempt is not null)
        {
            var piRefunded = await db.PaymentRefunds
                .Where(r => r.StripePaymentIntentId == order.PaymentRef && r.Status != PaymentRefundStatus.Failed && r.Status != PaymentRefundStatus.Cancelled)
                .SumAsync(r => r.AmountCents, ct);
            if (piRefunded + amountCents > attempt.AmountCents)
                throw AppException.Conflict("Tổng số tiền hoàn vượt quá tổng giao dịch Stripe ban đầu.");
        }

        var actor = user.Actor();
        var cleanReason = string.IsNullOrWhiteSpace(request.Reason) ? null : request.Reason.Trim();
        var refundRow = new PaymentRefund
        {
            OrderId = order.Id,
            StripePaymentIntentId = order.PaymentRef,
            AmountCents = amountCents,
            Currency = "usd",
            Status = PaymentRefundStatus.Requested,
            Reason = cleanReason,
            Actor = actor,
        };
        db.PaymentRefunds.Add(refundRow);
        await db.SaveChangesAsync(ct);

        try
        {
            var stripeRefund = await stripe.CreateRefundAsync(
                order.PaymentRef,
                amountCents,
                cleanReason,
                refundRow.IdempotencyKey,
                new Dictionary<string, string>
                {
                    ["orderId"] = order.Id.ToString(),
                    ["orderCode"] = order.Code,
                    ["paymentRefundId"] = refundRow.Id.ToString(),
                },
                ct);

            refundRow.StripeRefundId = stripeRefund.Id;
            if (string.Equals(stripeRefund.Status, "succeeded", StringComparison.OrdinalIgnoreCase))
            {
                refundRow.Status = PaymentRefundStatus.Succeeded;
                refundRow.CompletedAt = DateTime.UtcNow;
                await ApplySucceededRefundAsync(order, refundRow, ct);
            }
            else if (string.Equals(stripeRefund.Status, "failed", StringComparison.OrdinalIgnoreCase)
                || string.Equals(stripeRefund.Status, "canceled", StringComparison.OrdinalIgnoreCase))
            {
                refundRow.Status = PaymentRefundStatus.Failed;
                refundRow.FailureReason = stripeRefund.FailureReason ?? $"Stripe refund status: {stripeRefund.Status}";
            }
            else
            {
                refundRow.Status = PaymentRefundStatus.Pending;
                audit.Log(actor, "Order", order.Id, "Yêu cầu hoàn tiền Stripe (đang xử lý)", null, new { refundRow.StripeRefundId, amountCents, cleanReason });
            }

            await db.SaveChangesAsync(ct);
            return new
            {
                refundRow.Id,
                refundRow.OrderId,
                refundRow.StripeRefundId,
                refundRow.AmountCents,
                status = refundRow.Status.ToString(),
                orderStatus = order.Status.ToString(),
                order.RefundedCents,
                remainingRefundableCents = Math.Max(0, maxOrderCents - order.RefundedCents),
            };
        }
        catch (Exception ex)
        {
            refundRow.Status = PaymentRefundStatus.Failed;
            refundRow.FailureReason = ex.Message.Length > 500 ? ex.Message[..500] : ex.Message;
            await db.SaveChangesAsync(ct);
            throw;
        }
    }

    private async Task SyncWebhookRefundAsync(StripeRefundResult stripeRefund, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(stripeRefund.Id)) return;
        var row = await db.PaymentRefunds.Include(r => r.Order)
            .FirstOrDefaultAsync(r => r.StripeRefundId == stripeRefund.Id, ct);
        if (row is null) return;

        if (string.Equals(stripeRefund.Status, "succeeded", StringComparison.OrdinalIgnoreCase))
        {
            if (row.Status == PaymentRefundStatus.Succeeded) return;
            row.Status = PaymentRefundStatus.Succeeded;
            row.CompletedAt = DateTime.UtcNow;
            if (row.Order is not null) await ApplySucceededRefundAsync(row.Order, row, ct);
        }
        else if (string.Equals(stripeRefund.Status, "failed", StringComparison.OrdinalIgnoreCase)
            || string.Equals(stripeRefund.Status, "canceled", StringComparison.OrdinalIgnoreCase))
        {
            row.Status = PaymentRefundStatus.Failed;
            row.FailureReason = stripeRefund.FailureReason ?? $"Stripe refund {stripeRefund.Status}";
            if (row.Order is not null)
                audit.Log("webhook:stripe", "Order", row.Order.Id, "Hoàn tiền Stripe thất bại", null, new { row.StripeRefundId, row.FailureReason });
        }
    }

    private async Task ApplySucceededRefundAsync(Order order, PaymentRefund refundRow, CancellationToken ct)
    {
        var succeededTotal = await db.PaymentRefunds
            .Where(r => r.OrderId == order.Id && (r.Status == PaymentRefundStatus.Succeeded || r.Id == refundRow.Id))
            .SumAsync(r => r.AmountCents, ct);

        order.RefundedCents = succeededTotal;
        var fullRefund = order.AmountChargedCents is long charged && order.RefundedCents >= charged;

        if (fullRefund && order.Status != OrderStatus.Refunded)
        {
            var before = order.Status;
            order.Status = OrderStatus.Refunded;
            foreach (var ex in order.Exceptions.Where(e => e.Status == ExceptionStatus.Open))
            {
                ex.Status = ExceptionStatus.Resolved;
                ex.ResolvedAt = DateTime.UtcNow;
            }
            notifications.StatusChanged(order);
            audit.Log(refundRow.Actor, "Order", order.Id, $"Hoàn tiền Stripe toàn phần ({before} → Refunded)", before.ToString(), new { order.RefundedCents, refundRow.StripeRefundId, refundRow.Reason });
        }
        else
        {
            audit.Log(refundRow.Actor, "Order", order.Id, $"Hoàn tiền Stripe một phần ({FromCents(refundRow.AmountCents):C2})", null, new { refundRow.AmountCents, order.RefundedCents, refundRow.StripeRefundId, refundRow.Reason });
        }
    }
}
