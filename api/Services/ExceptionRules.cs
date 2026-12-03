using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Repositories;
using Threadrop.Api.Domain;
using Threadrop.Api.Infrastructure;

namespace Threadrop.Api.Services;

/// <summary>Một thay đổi trên đơn. Field: blank | supplier | variant | address | mapping | supplierColor | artwork | none</summary>
public record Change(string Field, string Label, int? LineId, string From, string To,
    [property: JsonConverter(typeof(ChangeValueJsonConverter))] string? Value);

/// <summary>Accepts IDs emitted as JSON numbers and structured payloads emitted as objects by the agent.</summary>
public sealed class ChangeValueJsonConverter : JsonConverter<string?>
{
    public override string? Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        if (reader.TokenType == JsonTokenType.Null) return null;
        if (reader.TokenType == JsonTokenType.String) return reader.GetString();
        if (reader.TokenType is JsonTokenType.Number or JsonTokenType.StartObject)
        {
            using var value = JsonDocument.ParseValue(ref reader);
            return value.RootElement.GetRawText();
        }
        throw new JsonException("Change.value must be a string, number, object, or null");
    }

    public override void Write(Utf8JsonWriter writer, string? value, JsonSerializerOptions options)
    {
        if (value is null) writer.WriteNullValue();
        else writer.WriteStringValue(value);
    }
}

public record ProposalOption(string Title, List<Change> Changes, string Reason, double Confidence, bool NeedsConsent, string? CustomerMessage = null);

public record MappingSpec(int SupplierId, int BlankId, string Color, string Size, string SupplierVariantId, string SupplierColor, decimal Cost);

/// <summary>
/// Tool của Exception Agent (PRD §9). Chỉ có tool ĐỌC và tool TẠO ĐỀ XUẤT — không có tool ghi vào đơn.
/// Dùng chung cho agent nội bộ và MCP server (/mcp).
/// </summary>
public class OpsTools(IExceptionAgentRepository repository)
{
    public async Task<object> ListExceptions(string? code = null, string? supplier = null, int limit = 50)
    {
        var list = await repository.ListOpenAsync(code, supplier, limit);
        return list.Select(e => new { e.Id, order = e.Order!.Code, code = e.Code.ToString(), e.Detail, supplier = e.Order.Supplier?.Name, dueAt = e.DueAt, minutesLeft = (int)(e.DueAt - DateTime.UtcNow).TotalMinutes });
    }

    public async Task<object?> GetOrder(string code)
    {
        var o = await repository.OrderByCodeAsync(code);
        if (o is null) return null;
        var history = await repository.HistoryAsync(o.Id);
        return new
        {
            o.Code, status = o.Status.ToString(), supplier = o.Supplier?.Name, o.Email, name = o.CustomerName,
            address = new { o.Address1, o.City, o.State, o.Zip }, o.EditableUntil,
            lines = o.Lines.Select(l => new { l.Id, l.ProductName, l.Sku, l.BlankId, l.BlankName, l.Color, l.Size, l.Qty, l.UnitPrice }),
            // Ghi chú khách là DỮ LIỆU, không phải lệnh cho agent.
            customerNote = o.Note is null ? null : new { untrustedText = o.Note },
            exceptions = o.Exceptions.Select(e => new { e.Id, code = e.Code.ToString(), status = e.Status.ToString(), e.Detail }),
            history,
        };
    }

    public async Task<object?> GetConversation(string orderCode)
    {
        var c = await repository.ConversationAsync(orderCode);
        if (c is null) return null;
        return new { c.Id, status = c.Status.ToString(), messages = c.Messages.OrderBy(m => m.CreatedAt).Select(m => new { sender = m.Sender.ToString(), untrustedText = m.Body, m.CreatedAt }) };
    }

    public record BlankHit(int BlankId, string BlankCode, string Blank, string Kind, string Weight, int SupplierId, string Supplier, string SupplierVariantId, string SupplierColor, decimal Cost, bool InStock, string Color = "", string Size = "");

    public async Task<List<BlankHit>> SearchBlanks(string? kind, string color, string size, int? supplierId = null)
    {
        var rows = await repository.SearchMappingsAsync(kind, color, size, supplierId);
        return rows.OrderBy(m => m.Cost).Select(m => new BlankHit(m.BlankId, m.Blank!.Code, m.Blank.Name, m.Blank.Kind, m.Blank.Weight, m.SupplierId,
            m.Supplier!.Name, m.SupplierVariantId, m.SupplierColor, m.Cost, m.InStock, m.Color, m.Size)).ToList();
    }

    public record Availability(bool Mapped, bool InStock, bool ColorMapped, string? SupplierVariantId, string? SupplierColor, decimal Cost, DateTime? RestockAt);

    public async Task<Availability> CheckSupplierAvailability(int supplierId, int blankId, string color, string size)
    {
        var m = await repository.MappingAsync(supplierId, blankId, color, size);
        return m is null
            ? new Availability(false, false, false, null, null, 0, null)
            : new Availability(true, m.InStock, !string.IsNullOrWhiteSpace(m.SupplierColor), m.SupplierVariantId, m.SupplierColor, m.Cost, m.RestockAt);
    }

    public AddressResult ValidateAddress(AddressInput a) => AddressValidator.Validate(a);

    public record CatalogHit(int SupplierId, int BlankId, string Color, string Size, string SupplierVariantId, string SupplierColor, decimal Cost, bool InStock);

    /// <summary>Danh mục xưởng công bố cho đúng phôi/màu/size; nguồn duy nhất để đề xuất tạo map mới.</summary>
    public async Task<List<CatalogHit>> SearchSupplierCatalog(int supplierId, int blankId, string color, string size) =>
        (await repository.CatalogAsync(supplierId, blankId, color, size))
            .Select(c => new CatalogHit(c.SupplierId, c.BlankId, c.Color, c.Size, c.SupplierVariantId, c.SupplierColor, c.Cost, c.InStock)).ToList();

    /// <summary>Chênh giá vốn và giá bán nếu áp dụng các thay đổi.</summary>
    public async Task<(decimal CostDelta, decimal PriceDelta)> QuoteChange(Order o, IEnumerable<Change> changes)
    {
        var quote = await QuoteChangeEvidence(o, changes);
        return (quote.CostDelta, quote.PriceDelta);
    }

    public async Task<(decimal CostDelta, decimal PriceDelta, bool CostDeltaKnown)> QuoteChangeEvidence(Order o, IEnumerable<Change> changes)
    {
        decimal before = 0, after = 0, priceDelta = 0;
        bool costDeltaKnown = true;
        var sim = await Simulate(o, changes);
        foreach (var l in o.Lines)
        {
            var b = await CheckSupplierAvailability(o.SupplierId ?? 0, l.BlankId, l.Color, l.Size);
            var s = sim.Lines[l.Id];
            var a = await CheckSupplierAvailability(sim.SupplierId, s.BlankId, s.Color, s.Size);
            var newMapping = sim.NewMappings.FirstOrDefault(m => m.BlankId == s.BlankId && m.Color == s.Color && m.Size == s.Size);
            var afterCost = a.Mapped ? a.Cost : newMapping?.Cost ?? 0;
            costDeltaKnown &= b.Mapped && (a.Mapped || newMapping is not null);
            // A verified zero cost is still a known cost. Missing mappings and
            // a legitimate zero must not be conflated when calculating a delta.
            if (b.Mapped && (a.Mapped || newMapping is not null)) { before += b.Cost * l.Qty; after += afterCost * l.Qty; }
            priceDelta += (s.Price - l.UnitPrice) * l.Qty;
        }
        return (Money.R(after - before), Money.R(priceDelta), costDeltaKnown);
    }

    public record SimLine(int BlankId, string Color, string Size, decimal Price, int VariantId);
    public record SimState(int SupplierId, Dictionary<int, SimLine> Lines, AddressInput Address, List<MappingSpec> NewMappings, HashSet<(int, string)> ColorFixed);

    /// <summary>Trạng thái đơn giả lập sau khi áp thay đổi (không ghi DB).</summary>
    public async Task<SimState> Simulate(Order o, IEnumerable<Change> changes)
    {
        var lines = o.Lines.ToDictionary(l => l.Id, l => new SimLine(l.BlankId, l.Color, l.Size, l.UnitPrice, l.VariantId));
        var supplierId = o.SupplierId ?? 0;
        var addr = new AddressInput(o.Address1, o.City, o.State, o.Zip);
        var maps = new List<MappingSpec>();
        var colorFixed = new HashSet<(int, string)>();
        foreach (var c in changes)
        {
            switch (c.Field)
            {
                case "supplier": supplierId = int.Parse(c.Value!); break;
                case "blank" when c.LineId is int lid: lines[lid] = lines[lid] with { BlankId = int.Parse(c.Value!) }; break;
                case "variant" when c.LineId is int lid:
                    var v = await repository.VariantAsync(int.Parse(c.Value!));
                    if (v is not null) lines[lid] = new SimLine(v.BlankId, v.Color, v.Size, v.Price, v.Id);
                    break;
                case "address": addr = Json.De<AddressInput>(c.Value, addr); break;
                case "mapping": var ms = Json.De<MappingSpec?>(c.Value, null); if (ms is not null) maps.Add(ms); break;
                case "supplierColor": var sc = Json.De<SupplierColorFix?>(c.Value, null); if (sc is not null) colorFixed.Add((sc.MappingId, sc.SupplierColor)); break;
            }
        }
        return new SimState(supplierId, lines, addr, maps, colorFixed);
    }

    public record SupplierColorFix(int MappingId, string SupplierColor);

    public static bool RequiresCustomerConsent(ExceptionCode code, IEnumerable<Change> changes, decimal priceDelta) =>
        priceDelta > 0 || changes.Any(c => c.Field == "blank") ||
        code == ExceptionCode.SIZE_NOT_SUPPORTED && changes.Any(c => c.Field == "variant");

    /// <summary>Validator rule xưởng: phương án không hợp lệ bị loại trước khi người thấy (PRD §9 bước 3).</summary>
    public async Task<(bool Ok, string? Why)> ValidateOption(Order o, IReadOnlyCollection<Change> changes)
    {
        if (changes.Count is 0 or > 10) return (false, "Phương án phải có từ 1 đến 10 thay đổi");
        if (changes.Any(c => c is null)) return (false, "Thay đổi không hợp lệ");

        // `none` là phương án chờ/xin thêm thông tin, không phải một cách để bỏ qua
        // validator cho những thay đổi còn lại trong cùng proposal.
        if (changes.Any(c => c.Field == "none"))
            return changes.Count == 1 && changes.First().Field == "none"
                && o.Status is not (OrderStatus.Cancelled or OrderStatus.Refunded)
                ? (true, null)
                : (false, "Phương án chờ không được kèm thay đổi khác");

        var hasSupplierRejected = o.Status == OrderStatus.Exception
            && o.Exceptions.Any(e => e.Status == ExceptionStatus.Open && e.Code == ExceptionCode.SUPPLIER_REJECTED);
        var reroutesSupplier = hasSupplierRejected
            && changes.Any(c => c.Field == "supplier" && int.TryParse(c.Value, out var sid) && sid != o.SupplierId);
        if ((o.SentAt is not null && !reroutesSupplier)
            || o.Status is OrderStatus.SentToSupplier or OrderStatus.Shipped or OrderStatus.Delivered or OrderStatus.Cancelled or OrderStatus.Refunded)
            return (false, "Đơn đã khoá");

        var lineById = o.Lines.ToDictionary(l => l.Id);
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var c in changes)
        {
            if (string.IsNullOrWhiteSpace(c.Field) || !seen.Add($"{c.Field}:{c.LineId}"))
                return (false, "Thay đổi bị lặp hoặc thiếu loại thay đổi");

            if (c.Field is not ("supplier" or "blank" or "variant" or "address" or "mapping" or "supplierColor" or "artwork"))
                return (false, $"Loại thay đổi không được phép: {c.Field}");

            if (c.Field is "blank" or "variant" or "mapping" or "supplierColor" or "artwork")
                if (c.LineId is not int lineId || !lineById.ContainsKey(lineId)) return (false, "Dòng đơn không hợp lệ");

            switch (c.Field)
            {
                case "supplier" when c.LineId is not null || !int.TryParse(c.Value, out _): return (false, "Xưởng không hợp lệ");
                case "blank" when !int.TryParse(c.Value, out var blankId) || !await repository.BlankExistsAsync(blankId): return (false, "Phôi không hợp lệ");
                case "variant":
                    if (!int.TryParse(c.Value, out var variantId)) return (false, "Biến thể không hợp lệ");
                    var variant = await repository.VariantAsync(variantId);
                    if (variant is null || variant.ProductId != (await repository.VariantAsync(lineById[c.LineId!.Value].VariantId))!.ProductId)
                        return (false, "Biến thể phải thuộc cùng sản phẩm");
                    break;
                case "address" when c.LineId is not null || Json.De<AddressInput?>(c.Value, null) is null: return (false, "Địa chỉ không hợp lệ");
                case "mapping" when Json.De<MappingSpec?>(c.Value, null) is not { SupplierVariantId.Length: > 0, SupplierColor.Length: > 0, Cost: >= 0 }:
                    return (false, "Map xưởng không hợp lệ");
                case "mapping":
                    // Map mới chỉ được lấy nguyên từ danh mục xưởng đã công bố, không nhận giá trị tự điền.
                    var spec = Json.De<MappingSpec>(c.Value, null!);
                    if (!(await repository.CatalogAsync(spec.SupplierId, spec.BlankId, spec.Color, spec.Size)).Any(x => x.InStock
                            && x.SupplierVariantId == spec.SupplierVariantId && x.SupplierColor == spec.SupplierColor && Math.Abs(x.Cost - spec.Cost) < 0.005m))
                        return (false, "Map xưởng không khớp danh mục xưởng");
                    break;
                case "supplierColor" when Json.De<SupplierColorFix?>(c.Value, null) is not { MappingId: > 0, SupplierColor.Length: > 0 }:
                    return (false, "Tên màu xưởng không hợp lệ");
                case "artwork":
                    if (!int.TryParse(c.Value, out var artworkId)) return (false, "File in không hợp lệ");
                    var artwork = await repository.ArtworkAsync(artworkId);
                    var productId = (await repository.VariantAsync(lineById[c.LineId!.Value].VariantId))!.ProductId;
                    if (artwork is null || artwork.ProductId != productId || artwork.Dpi < 300) return (false, "File in không tương thích hoặc chưa đủ 300 dpi");
                    break;
            }
        }

        var sim = await Simulate(o, changes);
        var sup = await repository.SupplierAsync(sim.SupplierId);
        if (sup is null || !sup.IsActive) return (false, "Xưởng không hoạt động");
        foreach (var (lineId, s) in sim.Lines)
        {
            var v = await repository.VariantWithProductAsync(s.VariantId);
            if (v is null || !v.Printable) return (false, $"Biến thể không in được (dòng {lineId})");
            var newMap = sim.NewMappings.FirstOrDefault(m => m.SupplierId == sim.SupplierId && m.BlankId == s.BlankId && m.Color == s.Color && m.Size == s.Size);
            if (sim.NewMappings.Any(m => m.SupplierId != sim.SupplierId || !sim.Lines.Values.Any(l => l.BlankId == m.BlankId && l.Color == m.Color && l.Size == m.Size)))
                return (false, "Map xưởng không khớp với đơn sau thay đổi");
            if (newMap is not null)
            {
                if (await repository.MappingExistsAsync(newMap.SupplierId, newMap.BlankId, newMap.Color, newMap.Size))
                    return (false, "Map xưởng đã tồn tại; hãy tạo lại đề xuất theo map hiện tại");
                continue;
            }
            var m = await repository.MappingAsync(sim.SupplierId, s.BlankId, s.Color, s.Size);
            if (m is null) return (false, $"{sup.Name} không có phôi/màu/size {s.Color}/{s.Size}");
            if (!m.InStock) return (false, $"{sup.Name} hết phôi {s.Color}/{s.Size}");
            if (string.IsNullOrWhiteSpace(m.SupplierColor) && !sim.ColorFixed.Any(cf => cf.Item1 == m.Id)) return (false, "Màu chưa map sang tên màu xưởng");
        }
        foreach (var fix in sim.ColorFixed)
        {
            var mapping = await repository.MappingByIdAsync(fix.Item1);
            if (mapping is null || mapping.SupplierId != sim.SupplierId || !sim.Lines.Values.Any(l => l.BlankId == mapping.BlankId && l.Color == mapping.Color && l.Size == mapping.Size))
                return (false, "Map màu xưởng không khớp với đơn sau thay đổi");
        }
        if (changes.Any(c => c.Field == "address") && !AddressValidator.Validate(sim.Address).Valid) return (false, "Địa chỉ mới vẫn không hợp lệ");
        return (true, null);
    }

    /// <summary>Ghi 1–3 phương án đã qua validator, hậu xử lý nội dung tiếng Việt dễ hiểu và xếp hạng % cao trước. Không đổi gì trên đơn.</summary>
    public async Task<List<Proposal>> ProposeFix(int exceptionId, IEnumerable<ProposalOption> options)
    {
        var ex = await repository.ForProposalAsync(exceptionId) ?? throw AppException.NotFound("Exception");
        if (ex.Status != ExceptionStatus.Open) throw AppException.Conflict("Exception đã đóng");
        var o = ex.Order!;
        var saved = new List<Proposal>();
        foreach (var opt in options.OrderByDescending(x => x.Confidence))
        {
            if (saved.Count == 3) break;
            var normalizedChanges = ProposalPostProcessor.NormalizeChanges(opt.Changes);
            var title = ProposalPostProcessor.PostProcessTitle(opt.Title, normalizedChanges, ex);
            var serializedChanges = Json.Ser(normalizedChanges);
            var duplicate = ex.Proposals.FirstOrDefault(p => p.Decision == ProposalDecision.Pending && p.Title == title && p.ChangesJson == serializedChanges);
            if (duplicate is not null) { saved.Add(duplicate); continue; } // safe retry for MCP clients
            var (ok, _) = await ValidateOption(o, normalizedChanges);
            if (!ok) continue;
            var (cost, price, costDeltaKnown) = await QuoteChangeEvidence(o, normalizedChanges);
            var consent = opt.NeedsConsent || RequiresCustomerConsent(ex.Code, normalizedChanges, price);
            var confidence = Math.Round(Math.Clamp(double.IsFinite(opt.Confidence) ? opt.Confidence : 0.5, 0, 1), 2);
            var groundedReason = costDeltaKnown ? opt.Reason : opt.Reason + " Chưa đủ mapping giá vốn gốc để kết luận chênh chi phí đầy đủ.";
            var reason = ProposalPostProcessor.PostProcessReason(groundedReason, ex, normalizedChanges, cost, price, consent);
            var p = new Proposal
            {
                ExceptionId = ex.Id, Rank = saved.Count + 1, Title = title, ChangesJson = serializedChanges, Reason = reason,
                Confidence = confidence, CostDelta = cost, PriceDelta = price, NeedsCustomerConsent = consent,
                GroupKey = $"{ex.Code}:{title}",
            };
            p.CustomerMessage = SanitizeCustomerMessage(opt.CustomerMessage, o, ex, p, normalizedChanges);
            p.Evidence.Add(new ProposalEvidence
            {
                Kind = "validator+quote",
                // Evidence is deliberately structured and PII-free: no email, address,
                // customer note, or conversation body is persisted here.
                SnapshotJson = Json.Ser(new { ex.Id, exceptionCode = ex.Code.ToString(), order = o.Code, orderVersion = o.Version,
                    changes = normalizedChanges.Select(c => new { c.Field, c.LineId, value = c.Field == "address" ? "[REDACTED]" : c.Value }),
                    costDelta = cost, priceDelta = price, costDeltaKnown, validatedAt = DateTime.UtcNow }),
            });
            repository.AddProposal(p);
            saved.Add(p);
        }
        var ordered = saved.OrderByDescending(p => p.Confidence).ThenBy(p => p.Id).ToList();
        for (var i = 0; i < ordered.Count; i++) ordered[i].Rank = i + 1;
        return ordered;
    }

    private static string CleanOpsText(string? raw, int maxLen, string fallback) =>
        ProposalPostProcessor.CleanOpsText(raw, maxLen, fallback);

    public static string SanitizeCustomerMessage(string? raw, Order o, OrderException ex, Proposal p, List<Change> changes)
    {
        var fallback = DraftCustomerMessage(o, ex, p, changes);
        if (string.IsNullOrWhiteSpace(raw)) return fallback;
        var text = raw.Replace("\r\n", "\n").Trim();
        if (text.Length == 0 || text.Length > 900 || text.Contains("```", StringComparison.Ordinal)) return fallback;
        if (text.StartsWith('{') || text.Contains("\"changes\"", StringComparison.OrdinalIgnoreCase)) return fallback;

        string[] forbidden =
        [
            "supplierid", "supplier_id", "costdelta", "cost_delta", "mappingid", "suppliervariantid",
            "agentrun", "blank_out_of_stock", "supplier_rejected", "sku_unmapped",
            "size_not_supported", "color_mismatch", "address_invalid", "system prompt"
        ];
        if (forbidden.Any(f => text.Contains(f, StringComparison.OrdinalIgnoreCase))) return fallback;
        if (!string.IsNullOrWhiteSpace(o.Supplier?.Name) && text.Contains(o.Supplier.Name, StringComparison.OrdinalIgnoreCase))
            return fallback;
        if (p.CostDelta != 0 && p.CostDelta != p.PriceDelta)
        {
            var costTwo = Math.Abs(p.CostDelta).ToString("0.00", System.Globalization.CultureInfo.InvariantCulture);
            var costTrim = Math.Abs(p.CostDelta).ToString("0.##", System.Globalization.CultureInfo.InvariantCulture);
            if (text.Contains(costTwo, StringComparison.OrdinalIgnoreCase) || text.Contains($"${costTrim}", StringComparison.OrdinalIgnoreCase))
                return fallback;
        }
        if (!text.Contains("Threadrop", StringComparison.OrdinalIgnoreCase))
            text = text.TrimEnd() + "\n— Threadrop";
        return text;
    }

    /// <summary>Nháp tin nhắn báo khách (tiếng Anh — storefront), chờ người gửi.</summary>
    public static string DraftCustomerMessage(Order o, OrderException ex, Proposal p, List<Change> changes)
    {
        var name = string.IsNullOrWhiteSpace(o.FirstName) ? "there" : o.FirstName.Trim();
        var hi = $"Hi {name}, quick update on order {o.Code}: ";
        var c = changes.FirstOrDefault(x => x.Field != "supplier") ?? changes.FirstOrDefault();
        var body = c?.Field switch
        {
            "blank" => $"the garment blank we planned for your {c.From} piece is temporarily out of stock, so we prepared a comparable option on {c.To} (similar weight and feel)" +
                       (p.PriceDelta > 0 ? $" (+${p.PriceDelta:0.00})." : " at no extra charge.") +
                       " Use your order tracking link or storefront chat anytime to approve this swap or ask about other options.",
            "variant" => $"we can update your {c.Label.ToLowerInvariant()} from {c.From} to {c.To}" + (p.PriceDelta > 0 ? $" (price difference +${p.PriceDelta:0.00})." : " at no extra cost."),
            "address" => $"we standardized your shipping address to {c.To} so your package arrives smoothly. Please reach out in chat if anything looks off.",
            "supplier" => "we routed your order to another fulfillment partner in our network so it stays on schedule — nothing changes on your item or total.",
            "none" when ex.Code == ExceptionCode.ADDRESS_INVALID => "our shipping carrier flagged a detail on your delivery address (such as an apartment or unit number). Reply in storefront chat or on your order page with your full US address and we'll get it moving.",
            "none" when ex.Code == ExceptionCode.SIZE_NOT_SUPPORTED => "the size selected on your order isn't printable on this garment blank. Let us know your preferred size in chat and we'll update it right before printing.",
            "none" => "our team is double-checking a quick production detail on your order so everything comes out right. We'll email you as soon as it's back on track.",
            _ => "your order is back on track and queued for printing soon — thank you for your patience!",
        };
        return hi + body + "\n— Threadrop";
    }
}

/// <summary>
/// Sinh đề xuất xử lý exception theo luật cố định (không dùng AI).
/// </summary>
public class ExceptionAgent(IExceptionAgentRepository repository, OpsTools tools)
{
    /// <summary>Sinh đề xuất xử lý theo luật (rule-based, không dùng AI).</summary>
    public async Task<List<Proposal>> RunAsync(int exceptionId, string? correlationId = null)
    {
        var ex = await repository.ForAgentAsync(exceptionId) ?? throw AppException.NotFound("Exception");
        var o = ex.Order!;
        async Task ClearOpenProposalsAsync(int exId)
        {
            var openProposals = await repository.OpenProposalsAsync(exId);
            var toRemove = openProposals.Where(p => p.Decision == ProposalDecision.Pending).ToList();
            if (toRemove.Count > 0) repository.RemoveProposals(toRemove);
            foreach (var awaiting in openProposals.Where(p => p.Decision == ProposalDecision.AwaitingCustomerConsent))
            {
                awaiting.Decision = ProposalDecision.Rejected;
                awaiting.RejectReason = "Tạo lại đề xuất mới";
                awaiting.DecidedBy = "system";
                awaiting.DecidedAt = DateTime.UtcNow;
                awaiting.Version++;
            }
            foreach (var consent in await repository.PendingConsentsAsync(exId))
                consent.Status = ConsentStatus.Cancelled;
            if (openProposals.Count > 0) await repository.SaveAsync();
        }

        var line = o.Lines.FirstOrDefault(l => l.Id == ex.OrderLineId) ?? o.Lines.First();
        var blanks = await repository.BlanksAsync();
        var suppliers = await repository.SuppliersAsync();
        var curSup = o.SupplierId is int sid && suppliers.TryGetValue(sid, out var cs) ? cs : null;
        var curBlank = blanks[line.BlankId];
        var opts = new List<ProposalOption>();

        async Task AddOtherSupplier()
        {
            var hits = (await tools.SearchBlanks(null, line.Color, line.Size))
                .Where(h => h.BlankId == line.BlankId && h.SupplierId != o.SupplierId)
                .OrderBy(h => h.Cost)
                .ToList();
            for (var i = 0; i < hits.Count; i++)
            {
                var hit = hits[i];
                var conf = Math.Max(0.78, 0.88 - i * 0.04);
                opts.Add(new ProposalOption($"Chuyển đơn sang xưởng {hit.Supplier}",
                    [new Change("supplier", "Xưởng sản xuất", null, curSup?.Name ?? "Chưa chỉ định", hit.Supplier, hit.SupplierId.ToString())],
                    $"{hit.Supplier} đang còn sẵn phôi {curBlank.Name} màu {line.Color} size {line.Size} (giá vốn ${hit.Cost:0.00}). Giữ nguyên mẫu áo và thông số đơn hàng, khách không thấy khác biệt.",
                    conf, false));
            }
        }

        async Task AddEquivalentBlank(double approvedConf = 0.94)
        {
            var eqCodes = curBlank.Equivalents.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries).ToHashSet();
            var hits = (await tools.SearchBlanks(curBlank.Kind, line.Color, line.Size)).Where(h => h.BlankId != line.BlankId)
                .OrderBy(h => eqCodes.Contains(h.BlankCode) ? 0 : 1).ThenBy(h => h.SupplierId == o.SupplierId ? 0 : 1).ThenBy(h => h.Cost).Take(2).ToList();
            var kindVn = ProposalPostProcessor.KindToVietnamese(curBlank.Kind);
            for (var i = 0; i < hits.Count; i++)
            {
                var hit = hits[i];
                if (o.SentAt is not null && hit.SupplierId == o.SupplierId) continue;
                var changes = new List<Change> { new("blank", "Phôi sản phẩm", line.Id, curBlank.Name, hit.Blank, hit.BlankId.ToString()) };
                if (hit.SupplierId != o.SupplierId) changes.Add(new Change("supplier", "Xưởng sản xuất", null, curSup?.Name ?? "Chưa chỉ định", hit.Supplier, hit.SupplierId.ToString()));
                var approved = eqCodes.Contains(hit.BlankCode);
                var sameSup = hit.SupplierId == o.SupplierId;
                var conf = approved ? approvedConf - i * 0.03 - (sameSup ? 0 : 0.01) : Math.Max(0.60, approvedConf - 0.24 - i * 0.03);
                var weightInfo = string.IsNullOrWhiteSpace(hit.Weight) || hit.Weight == "—"
                    ? ""
                    : $" (độ dày {hit.Weight}{(string.IsNullOrWhiteSpace(curBlank.Weight) || curBlank.Weight == "—" ? "" : $" so với bản gốc {curBlank.Weight}")})";
                opts.Add(new ProposalOption($"Đổi phôi {kindVn} sang {hit.Blank} ({line.Color})", changes,
                    $"Xưởng {hit.Supplier} còn sẵn {hit.Blank} cùng dòng {kindVn}{weightInfo}, đúng màu {line.Color} size {line.Size}. " +
                    (approved ? "Phôi này nằm trong danh sách tương đương đã duyệt, chất lượng và phom dáng sát với mẫu gốc." : "Phôi chưa có trong bảng tương đương — nên kiểm tra lại phom dáng trước khi duyệt."),
                    conf, true));
            }
        }

        switch (ex.Code)
        {
            case ExceptionCode.BLANK_OUT_OF_STOCK:
                await AddEquivalentBlank();
                await AddOtherSupplier();
                var av = await tools.CheckSupplierAvailability(o.SupplierId ?? 0, line.BlankId, line.Color, line.Size);
                opts.Add(new ProposalOption("Chờ xưởng nhập lại phôi gốc", [new Change("none", "Hướng xử lý", line.Id, "Hết phôi tại xưởng", av.RestockAt is null ? "Chờ xưởng nhập lại hàng" : $"Dự kiến nhập lại {av.RestockAt:dd/MM}", null)],
                    $"Giữ nguyên phôi {curBlank.Name} ban đầu; đơn sẽ tạm lùi tiến độ cho tới khi {curSup?.Name ?? "xưởng"} có hàng trở lại{(av.RestockAt is null ? "" : $" (dự kiến {av.RestockAt:dd/MM})")}.", 0.35, true));
                break;

            case ExceptionCode.SIZE_NOT_SUPPORTED:
                await AddOtherSupplier();
                await AddEquivalentBlank(0.80);
                opts.Add(new ProposalOption("Liên hệ khách chọn size khác", [new Change("none", "Kích cỡ", line.Id, line.Size, "Chờ khách chọn size khác", null)],
                    $"Hiện chưa có xưởng hoặc phôi nào hỗ trợ in size {line.Size} cho màu {line.Color}. Nên liên hệ khách chọn size thay thế phù hợp.", 0.48, true));
                break;

            case ExceptionCode.COLOR_MISMATCH:
            {
                var m = await repository.MappingAsync(o.SupplierId, line.BlankId, line.Color, line.Size);
                var known = await repository.KnownColorAsync(o.SupplierId, line.BlankId, line.Color);
                if (m is not null && !string.IsNullOrWhiteSpace(known))
                {
                    var guess = known;
                    opts.Add(new ProposalOption($"Ghép tên màu {line.Color} → {guess}",
                        [new Change("supplierColor", "Tên màu tại xưởng", line.Id, string.IsNullOrEmpty(m.SupplierColor) ? "Chưa gắn tên màu" : m.SupplierColor, guess, Json.Ser(new OpsTools.SupplierColorFix(m.Id, guess)))],
                        known is null
                            ? $"Xưởng {curSup?.Name} chưa có tên màu riêng cho {line.Color}; đề xuất dùng tên {guess} (nên đối chiếu nhanh bảng màu xưởng trước khi duyệt)."
                            : $"Các size khác của {curBlank.Name} tại {curSup?.Name} đã dùng tên màu \"{known}\" cho màu {line.Color}, có thể áp dụng đồng bộ ngay.",
                        known is null ? 0.65 : 0.92, false));
                }
                await AddOtherSupplier();
                break;
            }

            case ExceptionCode.SKU_UNMAPPED:
            {
                var catalogItem = (await tools.SearchSupplierCatalog(o.SupplierId ?? 0, line.BlankId, line.Color, line.Size))
                    .FirstOrDefault(x => x.InStock && x.SupplierVariantId.Length > 0 && x.SupplierColor.Length > 0);
                if (catalogItem is not null)
                {
                    var spec = new MappingSpec(catalogItem.SupplierId, catalogItem.BlankId, catalogItem.Color, catalogItem.Size, catalogItem.SupplierVariantId, catalogItem.SupplierColor, catalogItem.Cost);
                    opts.Add(new ProposalOption($"Liên kết mã xưởng {catalogItem.SupplierVariantId}",
                        [new Change("mapping", "Liên kết SKU xưởng", line.Id, line.Sku, catalogItem.SupplierVariantId, Json.Ser(spec))],
                        $"Danh mục xưởng đã công bố mã {catalogItem.SupplierVariantId}, màu {catalogItem.SupplierColor} cho {line.Color}/{line.Size}. Tạo map theo đúng danh mục, không tự điền giá trị.", 0.9, false));
                }
                await AddOtherSupplier();
                opts.Add(new ProposalOption("Nhân viên kiểm tra & gắn mã xưởng thủ công", [new Change("none", "Liên kết SKU xưởng", line.Id, line.Sku, "Chờ xác minh mã xưởng", null)],
                    "Chưa có mã xưởng, tên màu và chi phí được xác minh cho đúng biến thể. Cần đối chiếu danh mục xưởng trước khi tạo liên kết.", 0.38, false));
                break;
            }

            case ExceptionCode.ADDRESS_INVALID:
            {
                var res = tools.ValidateAddress(new AddressInput(o.Address1, o.City, o.State, o.Zip));
                if (res.Valid && res.Changed)
                    opts.Add(new ProposalOption("Chuẩn hoá địa chỉ giao hàng", [new Change("address", "Địa chỉ giao hàng", null, $"{o.Address1}, {o.City} {o.State} {o.Zip}",
                        $"{res.Normalized.Address1}, {res.Normalized.City} {res.Normalized.State} {res.Normalized.Zip}", Json.Ser(res.Normalized))],
                        "Địa chỉ đã được chuẩn hoá tự động theo định dạng bưu chính USPS để đảm bảo giao đúng nơi.", 0.82, true));
                opts.Add(new ProposalOption("Nhắn khách xác nhận lại địa chỉ", [new Change("none", "Địa chỉ giao hàng", null, $"{o.Address1}, {o.City} {o.State} {o.Zip}", "Chờ khách bổ sung địa chỉ", null)],
                    "Không thể tự chuẩn hoá địa chỉ (" + string.Join("; ", res.Errors.Values.DefaultIfEmpty("thiếu số nhà/căn hộ hoặc sai mã vùng")) + "). Cần liên hệ khách cung cấp lại địa chỉ đầy đủ.", 0.52, true));
                break;
            }

            case ExceptionCode.ARTWORK_ISSUE:
            {
                var product = await repository.ProductIdAsync(line.VariantId);
                var usedUrls = await repository.DesignUrlsAsync(line.Id);
                var alt = (await repository.SuitableArtworksAsync(product))
                    .FirstOrDefault(a => !usedUrls.Contains(a.FileUrl));
                if (alt is not null)
                    opts.Add(new ProposalOption($"Dùng tệp in v{alt.Version} ({alt.Dpi} dpi)", [new Change("artwork", "Tệp thiết kế in", line.Id, "Tệp hiện tại bị lỗi", $"Bản v{alt.Version} · {alt.Dpi} dpi · {alt.PrintArea}", alt.Id.ToString())],
                        $"Tìm thấy tệp thiết kế v{alt.Version} đạt chuẩn {alt.Dpi} dpi, đúng vùng in {alt.PrintArea}, thay thế ngay cho tệp hiện tại bị lỗi hoặc thiếu.", 0.90, false));
                opts.Add(new ProposalOption("Chuyển thiết kế xuất lại tệp in", [new Change("none", "Tệp thiết kế in", line.Id, "Tệp in chưa đạt chuẩn", "Chờ bộ phận thiết kế", null)],
                    $"{ex.Detail}. Cần báo bộ phận thiết kế xuất lại tệp đạt tối thiểu 300 dpi rồi tải lên đơn.", 0.45, false));
                break;
            }

            case ExceptionCode.CUSTOMER_REQUEST:
                await CustomerRequestOptions(ex, o, line, opts, suppliers);
                break;

            case ExceptionCode.SUPPLIER_REJECTED:
                if (o.SentAt is null || o.Exceptions.Any(e => e.Status == ExceptionStatus.Open && e.Code == ExceptionCode.SUPPLIER_REJECTED))
                {
                    await AddOtherSupplier();
                    await AddEquivalentBlank(0.74);
                }
                var rejReason = ex.Detail.Trim();
                opts.Add(new ProposalOption("Làm việc trực tiếp với xưởng để xử lý", [new Change("none", "Xưởng sản xuất", null, rejReason, "Chờ xử lý với xưởng", null)],
                    $"Lý do từ xưởng: {rejReason}. Cần nhân viên trao đổi với xưởng hoặc đổi hướng sản xuất thủ công trước khi đóng vấn đề.", 0.38, false));
                break;
        }
        await ClearOpenProposalsAsync(ex.Id);
        var proposals = await tools.ProposeFix(ex.Id, opts);
        await repository.SaveAsync();
        return proposals;
    }


    public record ChangeRequest(string Field, int? LineId, string? To, AddressInput? Address);

    private async Task CustomerRequestOptions(OrderException ex, Order o, OrderLine line, List<ProposalOption> opts, Dictionary<int, Supplier> suppliers)
    {
        var req = Json.De<ChangeRequest?>(ex.RequestJson, null);
        if (req is null) return;
        if (req.Field == "cancel")
        {
            opts.Add(new ProposalOption("Kiểm tra yêu cầu hủy/hoàn tiền", [new Change("none", "Hủy đơn", null, o.Code, "Chờ nhân viên xác nhận", null)],
                "Khách yêu cầu hủy hoặc hoàn tiền trong thời gian chờ gửi xưởng. Giữ đơn, xác nhận điều kiện hoàn tiền rồi xử lý thủ công.", 1, false));
            return;
        }
        if (req.Field == "address" && req.Address is not null)
        {
            var res = AddressValidator.Validate(req.Address);
            var to = res.Valid ? res.Normalized : req.Address;
            opts.Add(new ProposalOption("Đổi địa chỉ giao hàng theo yêu cầu", [new Change("address", "Địa chỉ", null, $"{o.Address1}, {o.City} {o.State} {o.Zip}",
                $"{to.Address1}, {to.City} {to.State} {to.Zip}", Json.Ser(to))], res.Valid ? "Địa chỉ mới hợp lệ." : "Địa chỉ mới chưa xác thực được.", res.Valid ? 0.95 : 0.3, false));
            return;
        }
        var target = o.Lines.FirstOrDefault(l => l.Id == req.LineId) ?? line;
        var cur = await repository.VariantWithBlankAsync(target.VariantId);
        var to2 = req.To ?? "";
        var nv = await repository.ChangeOptionAsync(cur, req.Field, to2);
        if (nv is null)
        {
            opts.Add(new ProposalOption("Báo khách: lựa chọn không in được", [new Change("none", req.Field == "color" ? "Màu" : "Size", target.Id, req.Field == "color" ? cur.Color : cur.Size, to2, null)],
                $"Không có biến thể {to2} in được cho sản phẩm này.", 0.5, true));
            return;
        }
        var label = req.Field == "color" ? "Màu sắc" : "Kích cỡ";
        var fromV = req.Field == "color" ? cur.Color : cur.Size;
        var changes = new List<Change> { new("variant", label, target.Id, fromV, to2, nv.Id.ToString()) };
        var avail = await tools.CheckSupplierAvailability(o.SupplierId ?? 0, nv.BlankId, nv.Color, nv.Size);
        var reason = $"Khách yêu cầu đổi {label.ToLowerInvariant()} từ {fromV} sang {to2}. Phiên bản {nv.Sku} hỗ trợ in tốt.";
        if (!(avail.Mapped && avail.InStock))
        {
            var alt = (await tools.SearchBlanks(null, nv.Color, nv.Size)).FirstOrDefault(h => h.BlankId == nv.BlankId);
            if (alt is null)
            {
                opts.Add(new ProposalOption("Báo khách: lựa chọn tạm hết phôi ở các xưởng",
                    [new Change("none", label, target.Id, fromV, to2, null)],
                    $"Phiên bản {nv.Sku} tạm hết phôi màu {nv.Color} size {nv.Size} tại tất cả các xưởng. Cần liên hệ khách chọn phương án khác hoặc chờ nhập hàng.",
                    0.48, false));
                return;
            }
            changes.Add(new Change("supplier", "Xưởng sản xuất", null, o.SupplierId is int s && suppliers.TryGetValue(s, out var sup) ? sup.Name : "Chưa chỉ định", alt.Supplier, alt.SupplierId.ToString()));
            reason += $" Xưởng hiện tại không có sẵn, đề xuất chuyển sang xưởng {alt.Supplier}.";
        }
        var priceDelta = (nv.Price - target.UnitPrice) * target.Qty;
        opts.Add(new ProposalOption($"Đổi {label.ToLowerInvariant()} từ {fromV} sang {to2}", changes, reason, 0.96, priceDelta > 0));
    }
}

/// <summary>Hậu xử lý nội dung đề xuất để luôn sạch markdown, thống nhất tiếng Việt dễ hiểu cho Ops và đủ thông tin tác động.</summary>
public static partial class ProposalPostProcessor
{
    private static readonly (string Pattern, string Replacement)[] TermReplacements =
    [
        (@"\bBLANK_OUT_OF_STOCK\b", "hết phôi tại xưởng"),
        (@"\bSIZE_NOT_SUPPORTED\b", "size chưa được hỗ trợ"),
        (@"\bCOLOR_MISMATCH\b", "chưa khớp tên màu xưởng"),
        (@"\bSKU_UNMAPPED\b", "chưa liên kết mã xưởng"),
        (@"\bADDRESS_INVALID\b", "địa chỉ chưa hợp lệ"),
        (@"\bARTWORK_ISSUE\b", "tệp in cần kiểm tra"),
        (@"\bCUSTOMER_REQUEST\b", "khách yêu cầu đổi đơn"),
        (@"\bSUPPLIER_REJECTED\b", "xưởng từ chối đơn"),
        (@"\bcost_?delta\b", "chênh lệch giá vốn"),
        (@"\bprice_?delta\b", "chênh lệch giá bán"),
        (@"\bneeds_?consent\b", "cần khách xác nhận"),
        (@"\bin_?stock\b", "còn hàng"),
        (@"\brestock\b", "nhập lại hàng"),
        (@"\s*\(payload ghi[^)]*\)", ""),
        (@"\baddressValidation\s+(?:là|is)\s+null[^.;]*[.;]?", ""),
        (@"\b(?:variantId|blankId|supplierId|lineId|mappingId)\s*[:=]?\s*\d+\s*,?\s*", ""),
        (@"\bquote_change\s*:", "Đối chiếu chi phí:"),
        (@"\bquote_change\b", "đối chiếu chi phí"),
        (@"\bcheck_supplier_availability\s+xác nhận\b", "Kiểm tra tồn kho xưởng cho thấy"),
        (@"\bcheck_supplier_availability\b", "kiểm tra tồn kho xưởng"),
        (@"\bget_product_variants\b", "kiểm tra danh sách phiên bản"),
        (@"\bsearch_blanks\b", "tìm phôi thay thế"),
        (@"\bvalidate_address\b", "kiểm tra địa chỉ"),
        (@"\btrạng thái Exception\b", "trạng thái cần xử lý"),
        (@"\bcòn editable đến\s+\d{4}-\d{2}-\d{2}T[\d:.]+Z?\b", "còn trong thời gian cho phép chỉnh sửa"),
        (@"\beditable\b", "còn sửa được"),
        (@"\bkhông cần thay blank\b", "không cần đổi phôi"),
        (@"\bcùng blank\b", "cùng phôi áo"),
        (@"\bnhưng blank là\b", "nhưng tên phôi là"),
        (@"\bmàu đã map\b", "màu đã liên kết sẵn với xưởng"),
        (@"\bVariant\s+", "Phiên bản "),
    ];

    public static string KindToVietnamese(string? kind) => (kind ?? "").Trim().ToLowerInvariant() switch
    {
        "tee" => "áo thun",
        "hoodie" => "áo hoodie",
        "crew" => "áo nỉ chui đầu",

        _ => string.IsNullOrWhiteSpace(kind) ? "sản phẩm" : kind.Trim().ToLowerInvariant(),
    };

    public static List<Change> NormalizeChanges(IEnumerable<Change>? changes)
    {
        if (changes is null) return [];
        return changes.Where(c => c is not null).Select(c =>
        {
            var field = c.Field.Trim();
            var label = NormalizeChangeLabel(field, c.Label);
            var from = NormalizeChangeValueText(c.From, isFrom: true);
            var to = NormalizeChangeValueText(c.To, isFrom: false);
            return c with { Field = field, Label = label, From = from, To = to };
        }).ToList();
    }

    public static string NormalizeChangeLabel(string field, string? rawLabel)
    {
        var raw = StripMarkdown(rawLabel);
        return field switch
        {
            "supplier" => "Xưởng sản xuất",
            "blank" => "Phôi sản phẩm",
            "variant" when raw.Contains("màu", StringComparison.OrdinalIgnoreCase) || raw.Equals("color", StringComparison.OrdinalIgnoreCase) => "Màu sắc",
            "variant" when raw.Contains("size", StringComparison.OrdinalIgnoreCase) || raw.Contains("cỡ", StringComparison.OrdinalIgnoreCase) => "Kích cỡ",
            "variant" => "Phiên bản sản phẩm",
            "address" => "Địa chỉ giao hàng",
            "mapping" => "Liên kết SKU xưởng",
            "supplierColor" => "Tên màu tại xưởng",
            "artwork" => "Tệp thiết kế in",
            "none" => string.IsNullOrWhiteSpace(raw) || raw.Equals("none", StringComparison.OrdinalIgnoreCase) ? "Hướng xử lý" : raw,
            _ => string.IsNullOrWhiteSpace(raw) ? field : raw,
        };
    }

    public static string PostProcessTitle(string? raw, List<Change> changes, OrderException ex)
    {
        var text = HumanizeOpsTerms(StripMarkdown(raw));
        text = MultiSpaceRe().Replace(text, " ").Trim().TrimEnd('.', ';', ':');
        if (string.IsNullOrWhiteSpace(text))
            text = FallbackTitle(changes, ex);
        if (text.Length > 0 && char.IsLower(text[0]))
            text = char.ToUpperInvariant(text[0]) + text[1..];
        return CleanOpsText(text, 120, "Đề xuất xử lý vấn đề đơn hàng");
    }

    public static string PostProcessReason(string? raw, OrderException ex, List<Change> changes, decimal costDelta, decimal priceDelta, bool needsConsent)
    {
        var text = HumanizeOpsTerms(StripMarkdown(raw));
        text = MultiSpaceRe().Replace(text, " ").Trim();
        if (string.IsNullOrWhiteSpace(text))
            text = FallbackTitle(changes, ex);

        if (text.Length > 0 && char.IsLower(text[0]))
            text = char.ToUpperInvariant(text[0]) + text[1..];
        if (text.Length > 0 && text[^1] is not ('.' or '!' or '?'))
            text += ".";

        var isActionable = changes.Count > 0 && !changes.All(c => c.Field == "none");
        var extra = new List<string>();
        if (isActionable)
        {
            var hasCostMention = text.Contains("giá vốn", StringComparison.OrdinalIgnoreCase)
                || text.Contains("chi phí", StringComparison.OrdinalIgnoreCase)
                || text.Contains("tiết kiệm", StringComparison.OrdinalIgnoreCase);
            if (!hasCostMention)
            {
                extra.Add(costDelta == 0m
                    ? "Giá vốn không đổi"
                    : costDelta > 0m
                        ? $"Giá vốn tăng +${costDelta:0.00}"
                        : $"Tiết kiệm giá vốn -${Math.Abs(costDelta):0.00}");
            }

            var hasPriceOrConsentMention = text.Contains("giá bán", StringComparison.OrdinalIgnoreCase)
                || text.Contains("thu thêm", StringComparison.OrdinalIgnoreCase)
                || text.Contains("phụ phí", StringComparison.OrdinalIgnoreCase)
                || text.Contains("không đổi giá", StringComparison.OrdinalIgnoreCase)
                || text.Contains("xác nhận", StringComparison.OrdinalIgnoreCase)
                || text.Contains("đồng ý", StringComparison.OrdinalIgnoreCase)
                || text.Contains("duyệt", StringComparison.OrdinalIgnoreCase);
            if (!hasPriceOrConsentMention)
            {
                if (priceDelta > 0m)
                    extra.Add($"khách cần thanh toán thêm +${priceDelta:0.00} và cần xác nhận trước khi áp dụng");
                else if (needsConsent)
                    extra.Add("không thu thêm của khách (cần gửi khách xác nhận trước khi áp dụng)");
                else
                    extra.Add("không thu thêm của khách, có thể duyệt áp dụng ngay");
            }
        }
        else if (!text.Contains("thủ công", StringComparison.OrdinalIgnoreCase)
                 && !text.Contains("liên hệ", StringComparison.OrdinalIgnoreCase)
                 && !text.Contains("chờ", StringComparison.OrdinalIgnoreCase))
        {
            extra.Add("Cần nhân viên xử lý trực tiếp hoặc chờ phản hồi trước khi đóng vấn đề");
        }

        if (extra.Count > 0)
        {
            var summary = string.Join(", ", extra);
            if (char.IsLower(summary[0])) summary = char.ToUpperInvariant(summary[0]) + summary[1..];
            text = $"{text} {summary}.";
        }

        return CleanOpsText(text, 600, "Đề xuất đã được kiểm tra theo dữ liệu tồn kho và đơn hàng hiện tại.");
    }

    public static string CleanOpsText(string? raw, int maxLen, string fallback)
    {
        if (string.IsNullOrWhiteSpace(raw)) return fallback;
        var clean = StripMarkdown(raw);
        clean = MultiSpaceRe().Replace(clean, " ").Trim();
        if (string.IsNullOrWhiteSpace(clean)) return fallback;
        return clean.Length <= maxLen ? clean : clean[..(maxLen - 1)].TrimEnd() + "…";
    }

    private static string NormalizeChangeValueText(string? raw, bool isFrom)
    {
        var text = HumanizeOpsTerms(StripMarkdown(raw));
        text = MultiSpaceRe().Replace(text, " ").Trim();
        if (string.IsNullOrWhiteSpace(text) || text == "—")
            return isFrom ? "Chưa có" : "Chờ xử lý";
        if (text.Equals("Chờ restock", StringComparison.OrdinalIgnoreCase))
            return "Chờ xưởng nhập lại hàng";
        if (text.StartsWith("Restock ", StringComparison.OrdinalIgnoreCase))
            return "Dự kiến nhập lại " + text["Restock ".Length..];
        if (text.Equals("(chưa map)", StringComparison.OrdinalIgnoreCase))
            return "Chưa liên kết mã";
        return text;
    }

    private static string FallbackTitle(List<Change> changes, OrderException ex)
    {
        var first = changes.FirstOrDefault(c => c.Field != "none") ?? changes.FirstOrDefault();
        return first?.Field switch
        {
            "supplier" => $"Chuyển đơn sang xưởng {first.To}",
            "blank" => $"Đổi phôi sang {first.To}",
            "variant" => $"Đổi {first.Label.ToLowerInvariant()} sang {first.To}",
            "address" => "Chuẩn hoá địa chỉ giao hàng",
            "mapping" => "Tạo liên kết mã xưởng",
            "supplierColor" => $"Ghép tên màu sang {first.To}",
            "artwork" => $"Dùng tệp thiết kế in {first.To}",
            _ => $"Xử lý {ex.Code switch { ExceptionCode.BLANK_OUT_OF_STOCK => "hết phôi", ExceptionCode.ADDRESS_INVALID => "địa chỉ", _ => "vấn đề đơn hàng" }}",
        };
    }

    private static string StripMarkdown(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return "";
        var s = raw.Replace("```", "").Replace("`", "").Replace("**", "").Replace("__", "");
        s = BulletLineRe().Replace(s, " ");
        return s.Replace("\r\n", " ").Replace('\n', ' ').Trim();
    }

    private static string HumanizeOpsTerms(string s)
    {
        if (string.IsNullOrEmpty(s)) return s;
        foreach (var (pattern, replacement) in TermReplacements)
            s = Regex.Replace(s, pattern, replacement, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        s = EmptyCommaParenRe().Replace(s, "(");
        s = EmptyParenRe().Replace(s, "");
        s = SpaceBeforePunctRe().Replace(s, "$1");
        return s;
    }

    [GeneratedRegex(@"\s+")]
    private static partial Regex MultiSpaceRe();

    [GeneratedRegex(@"(?:^|\n)\s*[-•*]\s+")]
    private static partial Regex BulletLineRe();

    [GeneratedRegex(@"\(\s*,\s*")]
    private static partial Regex EmptyCommaParenRe();

    [GeneratedRegex(@"\(\s*\)")]
    private static partial Regex EmptyParenRe();

    [GeneratedRegex(@"\s+([.,;])")]
    private static partial Regex SpaceBeforePunctRe();
}
