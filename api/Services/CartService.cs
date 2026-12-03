using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
using Threadrop.Api.Infrastructure;

namespace Threadrop.Api.Services;

public record PrepareCartIn(int VariantId, int Quantity, long Version);
public record ConfirmCartIn(string Nonce, string IdempotencyKey);
public record QuantityIn(int VariantId, int Quantity, long Version);
public record ImportCartIn(List<CartLineIn> Lines, long Version);

/// <summary>Server-owned cart. A cart token is a bearer capability and is bound to its customer when signed in.</summary>
public class CartService(AppDb db, PricingService pricing, IHttpContextAccessor http, ILogger<CartService>? log = null)
{
    private int? CustomerId => http.HttpContext?.User.AsCustomer()?.UserId();
    private string? Token => http.HttpContext?.Request.Headers["X-Cart-Token"].ToString();
    private string RequestId => http.HttpContext?.Items["CorrelationId"] as string ?? Guid.NewGuid().ToString("N");
    private static List<CartLineIn> Lines(CartSession cart) => Json.De(cart.LinesJson, new List<CartLineIn>());

    public async Task<object> StartAsync()
    {
        var cart = new CartSession { CustomerId = CustomerId };
        db.CartSessions.Add(cart);
        await db.SaveChangesAsync();
        log?.LogInformation("Cart session {CartId} created", cart.Id);
        return new { requestId = RequestId, status = "ok", at = DateTime.UtcNow, token = cart.Token, version = cart.Version, lines = Lines(cart) };
    }

    private async Task<CartSession> FindAsync()
    {
        if (string.IsNullOrWhiteSpace(Token)) throw new AppException(401, "CART_SESSION_REQUIRED");
        return await db.CartSessions.AsNoTracking().FirstOrDefaultAsync(c => c.Token == Token && c.CustomerId == CustomerId)
            ?? throw AppException.NotFound("Cart");
    }

    public async Task<(CartSession Cart, List<CartLineIn> Lines)> ReadAsync()
    {
        var cart = await FindAsync();
        return (cart, Lines(cart));
    }

    public async Task<object> GetAsync()
    {
        var (cart, lines) = await ReadAsync();
        log?.LogInformation("Cart {CartId} read at version {Version}", cart.Id, cart.Version);
        return new { requestId = RequestId, status = "ok", at = DateTime.UtcNow, version = cart.Version, lines,
            quote = lines.Count == 0 ? null : await pricing.QuoteAsync(new QuoteIn(lines, null, null, null)) };
    }

    public async Task<object> PrepareAsync(PrepareCartIn input)
    {
        new Validator().Must(input.VariantId > 0, "variantId", "Invalid variant")
            .Must(input.Quantity is > 0 and <= VariantEligibility.MaxQuantityPerVariant, "quantity", "Quantity must be 1–20").ThrowIfInvalid();
        var (cart, lines) = await ReadAsync();
        if (cart.Version != input.Version) throw AppException.Conflict("CART_VERSION_CONFLICT");
        var current = lines.FirstOrDefault(x => x.VariantId == input.VariantId)?.Qty ?? 0;
        if (current + input.Quantity > VariantEligibility.MaxQuantityPerVariant) throw AppException.Bad("INVALID_INPUT", "Maximum quantity is 20");
        var quote = await pricing.QuoteAsync(new QuoteIn([new CartLineIn(input.VariantId, current + input.Quantity)], null, null, null));
        if (quote.Lines.Count != 1 || !quote.Lines[0].Available)
            throw AppException.Conflict(quote.Lines.FirstOrDefault()?.ReasonCode ?? "VARIANT_UNAVAILABLE", quote.Lines.FirstOrDefault()?.Problem);
        var line = quote.Lines[0];
        var confirmation = new CartConfirmation
        {
            CartSessionId = cart.Id, VariantId = input.VariantId, Quantity = input.Quantity,
            UnitPrice = line.UnitPrice, CartVersion = cart.Version, ExpiresAt = DateTime.UtcNow.AddMinutes(5),
        };
        db.CartConfirmations.Add(confirmation);
        await db.SaveChangesAsync();
        log?.LogInformation("Cart {CartId} prepared variant {VariantId} at version {Version}", cart.Id, input.VariantId, cart.Version);
        return new { requestId = RequestId, status = "ok", at = DateTime.UtcNow, nonce = confirmation.Nonce, expiresAt = confirmation.ExpiresAt,
            summary = new { line.ProductName, line.Blank, line.Color, line.Size, line.AgeGroup, quantity = input.Quantity, unitPrice = line.UnitPrice, line.VariantId },
            cartVersion = cart.Version };
    }

    public async Task<object> ConfirmAsync(ConfirmCartIn input)
    {
        new Validator().Req("nonce", input.Nonce).Req("idempotencyKey", input.IdempotencyKey)
            .Max("idempotencyKey", input.IdempotencyKey, 100).ThrowIfInvalid();
        var strategy = db.Database.CreateExecutionStrategy();
        var result = await strategy.ExecuteAsync<object>(async () =>
        {
            var (cart, lines) = await ReadAsync();
            await using var tx = await db.Database.BeginTransactionAsync();
            var confirmation = await db.CartConfirmations.FirstOrDefaultAsync(c => c.Nonce == input.Nonce && c.CartSessionId == cart.Id)
                ?? throw AppException.NotFound("Confirmation");
            if (confirmation.ConsumedAt is not null)
            {
                if (confirmation.IdempotencyKey != input.IdempotencyKey) throw AppException.Conflict("CONFIRMATION_USED");
                return new { requestId = RequestId, status = "already_applied", at = DateTime.UtcNow, cart = await GetAsync() };
            }
            if (await db.CartConfirmations.AnyAsync(c => c.CartSessionId == cart.Id && c.IdempotencyKey == input.IdempotencyKey && c.ConsumedAt != null))
                throw AppException.Conflict("CONFIRMATION_USED");
            if (confirmation.ExpiresAt <= DateTime.UtcNow) throw AppException.Conflict("CONFIRMATION_EXPIRED");
            if (confirmation.CartVersion != cart.Version) throw AppException.Conflict("CART_VERSION_CONFLICT");
            var existing = lines.FirstOrDefault(x => x.VariantId == confirmation.VariantId);
            var quantity = (existing?.Qty ?? 0) + confirmation.Quantity;
            if (quantity > VariantEligibility.MaxQuantityPerVariant) throw AppException.Conflict("VARIANT_UNAVAILABLE");
            var quote = await pricing.QuoteAsync(new QuoteIn([new CartLineIn(confirmation.VariantId, quantity)], null, null, null));
            if (quote.Lines.Count != 1 || !quote.Lines[0].Available)
                throw AppException.Conflict(quote.Lines.FirstOrDefault()?.ReasonCode ?? "VARIANT_UNAVAILABLE", quote.Lines.FirstOrDefault()?.Problem);
            if (quote.Lines[0].UnitPrice != confirmation.UnitPrice) throw AppException.Conflict("PRICE_CHANGED");
            if (existing is null) lines.Add(new CartLineIn(confirmation.VariantId, confirmation.Quantity));
            else lines[lines.FindIndex(x => x.VariantId == existing.VariantId)] = new CartLineIn(existing.VariantId, quantity);
            var updated = await db.CartSessions.Where(c => c.Id == cart.Id && c.Version == cart.Version)
                .ExecuteUpdateAsync(s => s.SetProperty(c => c.LinesJson, Json.Ser(lines))
                    .SetProperty(c => c.Version, c => c.Version + 1).SetProperty(c => c.UpdatedAt, DateTime.UtcNow));
            if (updated != 1) throw AppException.Conflict("CART_VERSION_CONFLICT");
            confirmation.ConsumedAt = DateTime.UtcNow;
            confirmation.IdempotencyKey = input.IdempotencyKey;
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            log?.LogInformation("Cart {CartId} confirmed variant {VariantId} at version {Version}", cart.Id, confirmation.VariantId, cart.Version + 1);
            return (object)new { requestId = RequestId, status = "added", at = DateTime.UtcNow, cart = await GetAsync() };
        });
        return result;
    }

    public async Task<object> SetQuantityAsync(QuantityIn input)
    {
        new Validator().Must(input.VariantId > 0, "variantId", "Invalid variant")
            .Must(input.Quantity is >= 0 and <= VariantEligibility.MaxQuantityPerVariant, "quantity", "Quantity must be 0–20").ThrowIfInvalid();
        var (cart, lines) = await ReadAsync();
        if (cart.Version != input.Version) throw AppException.Conflict("CART_VERSION_CONFLICT");
        var index = lines.FindIndex(x => x.VariantId == input.VariantId);
        if (index < 0) throw AppException.NotFound("Cart line");
        if (input.Quantity > lines[index].Qty) throw AppException.Conflict("CONFIRMATION_REQUIRED");
        if (input.Quantity > 0)
        {
            var quote = await pricing.QuoteAsync(new QuoteIn([new CartLineIn(input.VariantId, input.Quantity)], null, null, null));
            if (quote.Lines.Count != 1 || !quote.Lines[0].Available)
                throw AppException.Conflict(quote.Lines.FirstOrDefault()?.ReasonCode ?? "VARIANT_UNAVAILABLE", quote.Lines.FirstOrDefault()?.Problem);
            lines[index] = new CartLineIn(input.VariantId, input.Quantity);
        }
        else lines.RemoveAt(index);
        await UpdateAsync(cart, lines);
        log?.LogInformation("Cart {CartId} quantity changed at version {Version}", cart.Id, cart.Version + 1);
        return await GetAsync();
    }

    public async Task ClearAsync(long? expectedVersion = null)
    {
        var (cart, _) = await ReadAsync();
        if (expectedVersion is not null && cart.Version != expectedVersion) throw AppException.Conflict("CART_VERSION_CONFLICT");
        await UpdateAsync(cart, []);
        log?.LogInformation("Cart {CartId} cleared", cart.Id);
    }

    /// <summary>Used only by the existing Sales UI's explicit draft confirmation.</summary>
    public async Task<object> AddConfirmedLinesAsync(List<CartLineIn> additions, long? expectedVersion = null)
    {
        var (cart, lines) = await ReadAsync();
        if (expectedVersion is not null && cart.Version != expectedVersion) throw AppException.Conflict("CART_VERSION_CONFLICT");
        if (additions.Count == 0 || additions.Any(x => x.Qty is < 1 or > VariantEligibility.MaxQuantityPerVariant)
            || additions.Select(x => x.VariantId).Distinct().Count() != additions.Count)
            throw AppException.Bad("INVALID_INPUT");
        var addedLines = new List<CartLineIn>(additions.Count);
        foreach (var line in additions)
        {
            var current = lines.FirstOrDefault(x => x.VariantId == line.VariantId);
            var qty = (current?.Qty ?? 0) + line.Qty;
            if (qty > VariantEligibility.MaxQuantityPerVariant) throw AppException.Conflict("VARIANT_UNAVAILABLE");
            var updated = new CartLineIn(line.VariantId, qty);
            addedLines.Add(updated);
            if (current is null) lines.Add(updated);
            else lines[lines.FindIndex(x => x.VariantId == line.VariantId)] = updated;
        }
        var quote = await pricing.QuoteAsync(new QuoteIn(addedLines, null, null, null));
        if (quote.Lines.Count != addedLines.Count || quote.Lines.Any(x => !x.Available))
            throw AppException.Conflict(quote.Lines.FirstOrDefault(x => !x.Available)?.ReasonCode ?? "VARIANT_UNAVAILABLE",
                quote.Lines.FirstOrDefault(x => !x.Available)?.Problem);
        await UpdateAsync(cart, lines);
        log?.LogInformation("Cart {CartId} confirmed draft at version {Version}", cart.Id, cart.Version + 1);
        return await GetAsync();
    }

    public Task<object> ImportAsync(ImportCartIn input) => input.Lines is null
        ? throw AppException.Bad("INVALID_INPUT", "Cart lines are required")
        : AddConfirmedLinesAsync(input.Lines, input.Version);

    private async Task UpdateAsync(CartSession cart, List<CartLineIn> lines)
    {
        var updated = await db.CartSessions.Where(c => c.Id == cart.Id && c.Version == cart.Version)
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.LinesJson, Json.Ser(lines))
                .SetProperty(c => c.Version, c => c.Version + 1).SetProperty(c => c.UpdatedAt, DateTime.UtcNow));
        if (updated != 1) throw AppException.Conflict("CART_VERSION_CONFLICT");
    }
}
