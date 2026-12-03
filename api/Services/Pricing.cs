using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Repositories;
using Threadrop.Api.Domain;
using Threadrop.Api.Infrastructure;

namespace Threadrop.Api.Services;

public record AddressInput(string Address1, string City, string State, string Zip);
public record AddressResult(bool Valid, Dictionary<string, string> Errors, AddressInput Normalized, bool Changed, string Source);

/// <summary>Xác thực địa chỉ Mỹ nội bộ (thay cho USPS/Smarty trong MVP).</summary>
public static partial class AddressValidator
{
    public static readonly HashSet<string> States = new(StringComparer.OrdinalIgnoreCase)
    {
        "AL","AK","AZ","AR","CA","CO","CT","DE","DC","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO",
        "MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY"
    };

    private static readonly (string Long, string Short)[] Abbr =
    {
        ("Street","St"),("Avenue","Ave"),("Boulevard","Blvd"),("Drive","Dr"),("Road","Rd"),("Lane","Ln"),("Court","Ct"),
        ("Place","Pl"),("Apartment","Apt"),("Suite","Ste"),("North","N"),("South","S"),("East","E"),("West","W"),("Highway","Hwy"),
    };

    public static AddressResult Validate(AddressInput a)
    {
        var errors = new Dictionary<string, string>();
        var addr = Collapse(a.Address1);
        var city = Collapse(a.City);
        var state = (a.State ?? "").Trim().ToUpperInvariant();
        var zip = (a.Zip ?? "").Trim();

        if (addr.Length == 0) errors["address1"] = "Address is required";
        else if (!StartsWithNumber().IsMatch(addr)) errors["address1"] = "Add the street number";
        else if (DanglingUnit().IsMatch(addr)) errors["address1"] = "Apartment or suite number is missing";
        if (city.Length == 0) errors["city"] = "City is required";
        if (!States.Contains(state)) errors["state"] = "Use a 2-letter US state code";
        if (!ZipRe().IsMatch(zip)) errors["zip"] = "ZIP must be 5 digits";

        var ti = CultureInfo.InvariantCulture.TextInfo;
        var normAddr = string.Join(' ', addr.Split(' ').Select(w =>
        {
            var clean = w.TrimEnd('.', ',');
            foreach (var (l, s) in Abbr)
                if (clean.Equals(l, StringComparison.OrdinalIgnoreCase) || clean.Equals(s, StringComparison.OrdinalIgnoreCase)) return s;
            if (clean.Any(char.IsDigit)) return clean.ToUpperInvariant();
            return ti.ToTitleCase(clean.ToLowerInvariant());
        }));
        var norm = new AddressInput(normAddr, ti.ToTitleCase(city.ToLowerInvariant()), state, zip);
        var changed = norm.Address1 != (a.Address1 ?? "").Trim() || norm.City != (a.City ?? "").Trim() || norm.State != (a.State ?? "").Trim();
        return new AddressResult(errors.Count == 0, errors, norm, changed, "Threadrop validator (USPS rules subset)");
    }

    private static string Collapse(string? s) => Regex.Replace((s ?? "").Trim(), @"\s+", " ");
    [GeneratedRegex(@"^\d+[A-Za-z]?\s")] private static partial Regex StartsWithNumber();
    [GeneratedRegex(@"\b(apt|apartment|suite|ste|unit|#)\.?\s*$", RegexOptions.IgnoreCase)] private static partial Regex DanglingUnit();
    [GeneratedRegex(@"^\d{5}(-\d{4})?$")] private static partial Regex ZipRe();
}

public record CartLineIn(int VariantId, int Qty);
public record QuoteIn(List<CartLineIn> Lines, string? DiscountCode, string? ShippingMethod, string? State);
public record QuoteLine(int VariantId, string Slug, string ProductName, string Blank, string BlankKind, string Color, string ColorHex, string Size, string AgeGroup,
    string Sku, decimal UnitPrice, int Qty, decimal LineTotal, string? Image, bool Available, string? Problem, string? ReasonCode = null, Dictionary<string, string>? OptionValues = null);
public record ShippingOption(string Method, decimal Fee, string Arrives);
public record Quote(List<QuoteLine> Lines, decimal Subtotal, decimal Discount, string? DiscountCode, string? DiscountError,
    string ShippingMethod, decimal Shipping, decimal TaxRate, decimal Tax, decimal Total, List<ShippingOption> ShippingOptions, string Arrives);

public class PricingService(IPricingRepository repository, VariantEligibility eligibility)
{
    public async Task<ShopSettings> SettingsAsync() => await repository.GetSettingsAsync() ?? new ShopSettings();

    public static string ArrivalRange(int min, int max, DateTime from)
    {
        var a = from.AddDays(min); var b = from.AddDays(max);
        return a.Month == b.Month ? $"{a:MMM d}–{b:%d}" : $"{a:MMM d}–{b:MMM d}";
    }

    public async Task<Quote> QuoteAsync(QuoteIn q)
    {
        var s = await SettingsAsync();
        var ids = q.Lines.Select(l => l.VariantId).Distinct().ToList();
        var variants = await repository.GetVariantsAsync(ids);
        var problems = await eligibility.ProblemsAsync(variants.Values, q.Lines.GroupBy(l => l.VariantId).ToDictionary(g => g.Key, g => g.Sum(x => x.Qty)));

        var lines = new List<QuoteLine>();
        foreach (var l in q.Lines.Where(l => l.Qty > 0))
        {
            if (!variants.TryGetValue(l.VariantId, out var v)) continue;
            string? problem = null;
            problem = problems[v.Id];
            var img = v.Product!.Images.OrderBy(i => i.Color == v.Color ? 0 : 1).ThenBy(i => i.Sort).FirstOrDefault()?.Url;
            var optVals = string.IsNullOrWhiteSpace(v.OptionValuesJson) || v.OptionValuesJson == "{}"
                ? null
                : Json.De<Dictionary<string, string>?>(v.OptionValuesJson, null);
            lines.Add(new QuoteLine(v.Id, v.Product.Slug, v.Product.Name, v.Blank!.Name, v.Blank.Kind, v.Color, v.ColorHex, v.Size, v.AgeGroup,
                v.Sku, v.Price, l.Qty, Money.R(v.Price * l.Qty), img, problem is null, problem is null ? null : VariantEligibility.Message(problem), problem, optVals));
        }

        var subtotal = lines.Where(l => l.Available).Sum(l => l.LineTotal);
        decimal discount = 0; string? dErr = null; string? dCode = null;
        if (!string.IsNullOrWhiteSpace(q.DiscountCode))
        {
            var code = q.DiscountCode.Trim().ToUpperInvariant();
            var dc = await repository.GetActiveDiscountAsync(code);
            if (dc is null) dErr = "Code not valid";
            else if (subtotal < dc.MinSubtotal) dErr = $"Spend ${dc.MinSubtotal:0.##} to use this code";
            else { discount = Money.R(Math.Min(subtotal, subtotal * dc.PercentOff / 100m + dc.AmountOff)); dCode = dc.Code; }
        }

        var now = DateTime.UtcNow;
        var afterDiscount = subtotal - discount;
        var stdFee = afterDiscount >= s.FreeShippingThreshold || subtotal == 0 ? 0 : s.StandardShippingFee;
        var options = new List<ShippingOption>
        {
            new("Standard", stdFee, ArrivalRange(s.StandardDaysMin, s.StandardDaysMax, now)),
            new("Express", s.ExpressShippingFee, ArrivalRange(s.ExpressDaysMin, s.ExpressDaysMax, now)),
        };
        var method = options.Any(o => o.Method == q.ShippingMethod) ? q.ShippingMethod! : "Standard";
        var ship = options.First(o => o.Method == method);
        var rate = TaxRate(s, q.State);
        var tax = Money.R(afterDiscount * rate);
        var total = Money.R(afterDiscount + ship.Fee + tax);
        return new Quote(lines, subtotal, discount, dCode, dErr, method, ship.Fee, rate, tax, total, options, ship.Arrives);
    }

    public static decimal TaxRate(ShopSettings s, string? state)
    {
        var map = Json.De(s.StateTaxJson, new Dictionary<string, decimal>());
        return state is not null && map.TryGetValue(state.Trim().ToUpperInvariant(), out var r) ? r : s.TaxRate;
    }
}
