using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Domain;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;

namespace Threadrop.Api.Data;

/// <summary>Dữ liệu demo. Chỉ chạy khi DB chưa có user nào.</summary>
public static class Seed
{
    public static async Task EnsureProductionDefaultsAsync(AppDb db, IConfiguration config)
    {
        if (!await db.Settings.AnyAsync())
            db.Settings.Add(new ShopSettings());

        var email = config["BootstrapAdmin:Email"]?.Trim().ToLowerInvariant();
        var password = config["BootstrapAdmin:Password"];
        if (!string.IsNullOrWhiteSpace(email) && !string.IsNullOrEmpty(password) &&
            !await db.Users.AnyAsync(user => user.Role == Role.Admin))
        {
            if (password.Length < 16)
                throw new InvalidOperationException("BootstrapAdmin password must be at least 16 characters.");

            db.Users.Add(new User
            {
                Email = email,
                Name = "Threadrop Admin",
                Role = Role.Admin,
                PasswordHash = BCrypt.Net.BCrypt.HashPassword(password)
            });
        }

        await db.SaveChangesAsync();
    }

    static readonly Dictionary<string, string> Hex = new()
    {
        ["Black"] = "#0A0A0A", ["White"] = "#FFFFFF", ["Navy"] = "#2B3A55", ["Forest"] = "#3E4A3A", ["Heather Grey"] = "#B8B8B8",
        ["Sport Grey"] = "#9AA7B8", ["Ash"] = "#C8C8C8", ["Bone"] = "#E8E2D4", ["Brown"] = "#6B4F3A", ["Light Blue"] = "#9AB8D8",
        ["Cardinal"] = "#7A1E2B", ["Sand"] = "#C9B48A",
    };
    static readonly string[] Adult = ["S", "M", "L", "XL", "2XL"];
    static readonly string[] Youth = ["YS", "YM", "YL", "YXL"];

    static string SeedIntent(string body) => body switch
    {
        _ when body.StartsWith("I’d go") => "size",
        _ when body.StartsWith("Found it") => "order_status",
        _ when body.StartsWith("That order is editable") => "change_card",
        _ when body.StartsWith("Sent.") => "change_sent",
        _ when body.StartsWith("I’m sorry") => "complaint",
        _ when body.StartsWith("I’m not sure") => "fallback",
        _ when body.StartsWith("These sit") => "match",
        _ when body.Contains("Source: Bulk") => "kb:faq",
        _ when body.Contains("Source:") => "kb:policy",
        _ => "other",
    };

    // Ảnh PNG 1×1 hợp lệ dùng để lưu file in seed thông qua IFileStorage (Local hoặc R2)
    static readonly byte[] SeedArtworkPng = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=");

    public static async Task RunAsync(IServiceProvider sp)
    {
        var db = sp.GetRequiredService<AppDb>();
        if (await db.Users.AnyAsync()) return;
        var storage = sp.GetRequiredService<IFileStorage>();
        var now = DateTime.UtcNow;
        async Task<string> SaveSeedArtworkAsync(string fileName)
        {
            using var ms = new MemoryStream(SeedArtworkPng, writable: false);
            var stored = await storage.SaveAsync(ms, fileName, "image/png", "artwork");
            return stored.Url;
        }

        // ---------- Settings, users ----------
        db.Settings.Add(new ShopSettings
        {
            HeroText = "Graphic tees, long sleeves and hoodies across five aesthetics. Find the design that feels like you.",
            EditorialTitle = "style isn’t a rulebook — it’s how you show up.",
            ContactEmail = "help@threadrop.local", ContactPhone = "+1 (614) 555-0142", Address = "Threadrop, Inc. · Columbus, OH",
            Instagram = "https://instagram.com/threadrop", TikTok = "https://tiktok.com/@threadrop",
            StateTaxJson = Json.Ser(new Dictionary<string, decimal> { ["OH"] = 0.075m, ["CA"] = 0.0725m, ["NY"] = 0.04m, ["TX"] = 0.0625m, ["OR"] = 0m }),
            StatusLabelsJson = Json.Ser(new Dictionary<string, string>
            {
                ["Paid"] = "Paid", ["NeedReview"] = "In review", ["Exception"] = "In review", ["Pending"] = "Queued for print",
                ["SentToSupplier"] = "Sent to print", ["Shipped"] = "Shipped", ["Delivered"] = "Delivered", ["Cancelled"] = "Cancelled", ["Refunded"] = "Refunded",
            }),
        });
        User U(string email, string name, Role r, string pw) => new() { Email = email, Name = name, Role = r, PasswordHash = BCrypt.Net.BCrypt.HashPassword(pw) };
        var customer = U("customer@threadrop.local", "Jenna Ross", Role.Customer, "Customer@123");
        db.Users.AddRange(
            U("admin@threadrop.local", "Admin Threadrop", Role.Admin, "Admin@123"),
            U("ops@threadrop.local", "Linh Trần", Role.Ops, "Ops@12345"),
            U("cs@threadrop.local", "Minh Phạm", Role.Support, "Support@123"),
            customer);

        // ---------- Blanks ----------
        string Chart(string[] cols, params (string size, string age, string[] vals)[] rows) =>
            Json.Ser(new { columns = cols, rows = rows.Select(r => new { r.size, ageGroup = r.age, values = r.vals }) });
        var teeChart = Chart(["Chest", "Length", "Sleeve"],
            ("S", "Adult", ["19″", "27″", "8″"]), ("M", "Adult", ["21″", "28″", "8.5″"]), ("L", "Adult", ["23″", "29″", "9″"]),
            ("XL", "Adult", ["25″", "30″", "9.5″"]), ("2XL", "Adult", ["27″", "31″", "10″"]), ("3XL", "Adult", ["29″", "32″", "10.5″"]),
            ("YS", "Youth", ["16″", "20″", "6″"]), ("YM", "Youth", ["17″", "22″", "6.5″"]), ("YL", "Youth", ["18″", "25″", "7″"]), ("YXL", "Youth", ["19″", "26″", "7.5″"]));
        var fleeceChart = Chart(["Chest", "Length", "Sleeve"],
            ("S", "Adult", ["20″", "27″", "33.5″"]), ("M", "Adult", ["22″", "28″", "34.5″"]), ("L", "Adult", ["24″", "29″", "35.5″"]),
            ("XL", "Adult", ["26″", "30″", "36.5″"]), ("2XL", "Adult", ["28″", "31″", "37.5″"]));
        Blank B(string code, string name, string kind, string w, string mat, string fit, string chart, string eq) =>
            new() { Code = code, Name = name, Kind = kind, Weight = w, Material = mat, FitNote = fit, SizeChartJson = chart, Equivalents = eq };
        var blanks = new[]
        {
            B("CC1717", "Comfort Colors 1717", "Tee", "6.1 oz", "100% ring-spun cotton, garment-dyed", "Boxy fit. Shrinks ~3% after a hot wash.", teeChart, "GD5000"),
            B("GD5000", "Gildan Heavy Cotton 5000", "Tee", "5.3 oz", "100% cotton", "Classic fit, true to size.", teeChart, "CC1717"),
            B("GD18500", "Gildan 18500", "Hoodie", "8.5 oz", "50/50 cotton-poly fleece", "Regular fit. Size up for oversized.", fleeceChart, "SS4500"),
            B("SS4500", "Independent SS4500", "Hoodie", "8.5 oz", "70/30 cotton-poly fleece", "Relaxed fit, slightly longer body.", fleeceChart, "GD18500"),
            B("GD18000", "Gildan 18000", "Crew", "8 oz", "50/50 cotton-poly fleece", "Regular fit.", fleeceChart, "SS3000"),
            B("SS3000", "Independent SS3000", "Crew", "8.3 oz", "80/20 cotton-poly fleece", "Relaxed fit.", fleeceChart, "GD18000"),
        };
        db.Blanks.AddRange(blanks);
        await db.SaveChangesAsync();
        var bl = blanks.ToDictionary(b => b.Code);

        // ---------- Products ----------
        var products = new List<Product>();
        async Task<Product> P(string name, string type, string coll, string story, string desc, string aesthetic, bool isNew, double rating, int reviews, int daysAgo)
        {
            var p = new Product
            {
                Name = name, Slug = AdminCatalogEndpoints.Slugify(name), Type = type, Collection = coll, Story = story, Description = desc, Aesthetic = aesthetic,
                IsNew = isNew, Rating = rating, ReviewCount = reviews, CreatedAt = now.AddDays(-daysAgo),
            };
            p.Artworks.Add(new Artwork { FileUrl = await SaveSeedArtworkAsync($"{p.Slug}-front-v1.png"), PrintArea = "Front", Dpi = 300, Version = 1 });
            products.Add(p);
            return p;
        }
        void V(Product p, string blank, decimal price, string[] colors, string[] sizes, string age = "Adult", Dictionary<string, string>? blocked = null, string[]? blockedSizes = null)
        {
            var b = bl[blank];
            var kind = b.Kind switch { "Hoodie" => "HOOD", "Crew" => "CREW", _ => "TEE" };
            var code = new string(p.Name.Split(' ')[0].Where(char.IsLetter).Take(4).ToArray()).ToUpperInvariant();
            foreach (var c in colors)
                foreach (var s in sizes)
                {
                    string? reason = blocked is not null && blocked.TryGetValue(c, out var r) ? r : blockedSizes?.Contains(s) == true ? "Not printable at this size" : null;
                    var colorCode = new string(c.Replace(" ", "").Take(3).ToArray()).ToUpperInvariant();
                    p.Variants.Add(new Variant
                    {
                        BlankId = b.Id, Color = c, ColorHex = Hex[c], Size = s, AgeGroup = age, Price = price, Printable = reason is null, UnavailableReason = reason,
                        Sku = $"{kind}-{code}-{colorCode}-{s}",
                    });
                }
        }

        var bred = await P("Bred Heat Graphic", "Tee", "Drop 014 · Bred collection", "dark graphics, everyday expression.",
            "Fire red and cement grey in an original graphic, screen-printed on a 6.1 oz combed-cotton blank. Water-based ink, soft hand. Printed after you order, so nothing sits in a warehouse.",
            "Dark", true, 4.8, 212, 1);
        V(bred, "CC1717", 38, ["Black", "White", "Navy", "Ash"], [.. Adult, "3XL"], blocked: new() { ["Ash"] = "Ash unavailable — red ink loses contrast on this blank." }, blockedSizes: ["3XL"]);
        V(bred, "CC1717", 38, ["Black", "White", "Navy"], Youth, "Youth");
        V(bred, "SS4500", 68, ["Black", "Navy"], Adult);
        foreach (var v in bred.Variants.Where(v => v.BlankId == bl["SS4500"].Id)) v.Sku = v.Sku.Replace("HOOD-BRED", "HOOD-BRDH");
        V(bred, "GD18000", 58, ["Black"], Adult);

        var conc = await P("Concrete Hoodie", "Hoodie", "Drop 014", "heavy fleece, cement tones.", "Heather grey fleece with a tonal cement-crack print across the chest. A grunge-inspired everyday layer.", "Grunge", true, 4.7, 96, 2);
        V(conc, "SS4500", 68, ["Heather Grey", "Black"], Adult);
        foreach (var v in conc.Variants) v.Sku = v.Sku.Replace("HOOD-CONC-HEA", "HOOD-CONC-HGR");

        var panda = await P("Panda Pressure Crew", "Crew", "Drop 014", "black, white, nothing else.", "High-contrast crew with a playful monochrome graphic. Puff print on the chest, small back-neck hit.", "Y2K", true, 4.6, 74, 3);
        V(panda, "GD18000", 62, ["White", "Black"], Adult);
        foreach (var v in panda.Variants) v.Sku = v.Sku.Replace("CREW-PAND", "CREW-PNDA");

        var pine = await P("Pine 550 Tee", "Tee", "Drop 013", "forest green, court white.", "Forest green tee with an off-white court graphic, with an anime-inspired illustration.", "Anime-inspired", true, 4.8, 131, 9);
        V(pine, "CC1717", 38, ["Forest", "White"], Adult);
        V(pine, "CC1717", 38, ["Forest"], Youth, "Youth");

        var mdn = await P("Midnight Club Hoodie", "Hoodie", "Drop 013", "after hours, navy on navy.", "Navy hoodie with a tonal midnight-club crest. Low-key enough for every day.", "Dark", true, 4.5, 58, 10);
        V(mdn, "GD18500", 72, ["Navy", "Black"], Adult);
        foreach (var v in mdn.Variants) v.Sku = v.Sku.Replace("HOOD-MIDN-NAV", "HOOD-MDN-NVY").Replace("HOOD-MIDN-BLA", "HOOD-MDN-BLK");

        var cem = await P("Cement Grey Tee", "Tee", "Core", "the grey that goes with everything.", "Sport grey tee with a cement speckle print. Our best seller for kids and adults.", "Grunge", true, 4.7, 188, 12);
        V(cem, "GD5000", 36, ["Sport Grey"], Adult);
        V(cem, "GD5000", 36, ["Sport Grey"], Youth, "Youth");
        foreach (var v in cem.Variants) v.Sku = v.Sku.Replace("TEE-CEME-SPO", "TEE-CEMT-SGR");


        var night = await P("Night Run Sweatshirt", "Crew", "Drop 012", "reflective, after dark.", "Navy crew with a reflective night-run graphic down the sleeve.", "Y2K", true, 4.5, 41, 20);
        V(night, "GD18000", 58, ["Navy"], Adult);
        foreach (var v in night.Variants) v.Sku = v.Sku.Replace("CREW-NIGH-NAV", "SWT-NGHT-NVY");

        var mocha = await P("Mocha Drip Tee", "Tee", "Drop 012", "brown, but make it loud.", "Brown tee with a drip graphic with a distressed finish.", "Grunge", false, 4.6, 87, 24);
        V(mocha, "CC1717", 40, ["Brown", "Sand"], Adult);
        // File in v2 lỗi độ phân giải → ARTWORK_ISSUE; v1 vẫn dùng được
        mocha.Artworks[0].IsActive = false;
        mocha.Artworks.Add(new Artwork { FileUrl = await SaveSeedArtworkAsync("mocha-drip-tee-front-v2.png"), PrintArea = "Front", Dpi = 150, Version = 2, IsActive = true });

        var unc = await P("University Blue Tee", "Tee", "Core", "carolina on the chest.", "Light blue tee with a varsity script, with a soft pastel palette.", "Y2K", false, 4.6, 64, 30);
        V(unc, "CC1717", 38, ["Light Blue", "White"], Adult);

        var off = await P("Off-Court Hoodie", "Hoodie", "Core", "bone and black, for the off days.", "Relaxed hoodie with a small off-court chest hit and a big back print.", "Dark", false, 4.5, 52, 34);
        V(off, "SS4500", 72, ["Black", "Bone"], Adult);

        var chi = await P("Chicago Lost Tee", "Tee", "Core", "lost & found, chicago red.", "Cardinal tee with an aged lost-and-found print with a retro digital finish.", "Y2K", false, 4.7, 103, 40);
        V(chi, "GD5000", 36, ["Cardinal", "White"], Adult);

        // Brand display names after legacy slugs, artwork paths and SKUs have been generated.
        foreach (var p in products)
            if (!System.Text.RegularExpressions.Regex.IsMatch(p.Name, @"\bThreadrop\b", System.Text.RegularExpressions.RegexOptions.IgnoreCase))
                p.Name = "Threadrop " + p.Name;
        db.Products.AddRange(products);
        await db.SaveChangesAsync();

        // ---------- Suppliers + mapping ----------
        var pf = new Supplier { Code = "PFTX", Name = "Printful TX", Integration = "Api", ProductionDays = 4 };
        var gel = new Supplier { Code = "GLNC", Name = "Gelato NC", Integration = "Api", ProductionDays = 5 };
        var kl = new Supplier { Code = "KLCA", Name = "Kicklab CA", Integration = "File", ProductionDays = 6 };
        db.Suppliers.AddRange(pf, gel, kl);
        await db.SaveChangesAsync();

        var cost = new Dictionary<string, decimal> { ["CC1717"] = 9.8m, ["GD5000"] = 7.2m, ["GD18500"] = 16.4m, ["SS4500"] = 18.1m, ["GD18000"] = 13.2m, ["SS3000"] = 14m };
        var allVariants = await db.Variants.ToListAsync();
        var combos = allVariants.Where(v => v.Printable).Select(v => (v.BlankId, v.Color, v.Size)).Distinct().ToList();
        // SS3000 không có sản phẩm riêng — map như phôi thay thế cho crew
        foreach (var c in combos.Where(c => c.BlankId == bl["GD18000"].Id).ToList()) combos.Add((bl["SS3000"].Id, c.Color, c.Size));
        foreach (var c in combos.Where(c => c.BlankId == bl["GD18500"].Id).ToList()) combos.Add((bl["SS4500"].Id, c.Color, c.Size));
        combos = combos.Distinct().ToList();
        var codeOf = blanks.ToDictionary(b => b.Id, b => b.Code);
        var n = 4011;
        foreach (var (blankId, color, size) in combos)
        {
            var bc = codeOf[blankId];
            void M(Supplier s, string vid, string? scolor = null, bool inStock = true, DateTime? restock = null, decimal delta = 0) =>
                db.SupplierMappings.Add(new SupplierMapping { SupplierId = s.Id, BlankId = blankId, Color = color, Size = size, SupplierVariantId = vid, SupplierColor = scolor ?? color, Cost = cost[bc] + delta + (size is "2XL" or "3XL" ? 2m : 0), InStock = inStock, RestockAt = restock });
            // Printful TX: mọi phôi trừ GD18500 và trừ GD18000 White (→ SKU_UNMAPPED)
            if (bc != "GD18500" && !(bc == "GD18000" && color == "White"))
                M(pf, $"{n++}", color switch { "Forest" => "Forest Green", "Sport Grey" when size == "XL" => "", "Brown" => "Espresso", _ => null }, delta: 0.4m);
            // Danh mục Printful TX đã công bố GD18000 White nhưng chưa được liên kết → Ops/Agent có thể tạo map từ danh mục.
            else if (bc == "GD18000" && color == "White")
                db.SupplierCatalogItems.Add(new SupplierCatalogItem { SupplierId = pf.Id, BlankId = blankId, Color = color, Size = size, SupplierVariantId = $"pf_cat_{bc.ToLower()}_{size.ToLower()}", SupplierColor = "White", Cost = cost[bc] + 0.4m + (size is "2XL" or "3XL" ? 2m : 0), InStock = true });
            // Gelato NC: CC1717, GD5000, GD18500 (Navy hết hàng), GD18000 (không có 2XL)
            if (bc is "CC1717" or "GD5000" or "GD18500" || bc == "GD18000" && size != "2XL")
                M(gel, $"gel_{bc.ToLower()}_{color.Replace(" ", "").ToLower()}_{size.ToLower()}",
                    inStock: !(bc == "GD18500" && color == "Navy"), restock: bc == "GD18500" && color == "Navy" ? now.Date.AddDays(7) : null);
        }
        await db.SaveChangesAsync();


        // ---------- Banner + collection ----------
        db.Banners.AddRange(
            new Banner { Sort = 0, Tag = "New drop", Kicker = "DROP 014 · NOV 14", Title = "concrete season,\nprinted on demand.", Text = "Wear your aesthetic. Original graphics on heavyweight apparel, printed just for you.", CtaText = "Shop the drop", CtaLink = "/shop?collection=drop-014" },
            new Banner { Sort = 1, Tag = "Wear your aesthetic", Kicker = "DARK · GRUNGE · OCCULT", Title = "find your\nown expression.", Text = "Explore our latest graphics by aesthetic and collection.", CtaText = "Explore Dark", CtaLink = "/shop?aesthetic=Dark" },
            new Banner { Sort = 2, Tag = "Youth", Kicker = "BACK TO SCHOOL", Title = "sized for\nthe kids.", Text = "Youth tees YS–YXL. Ask the chat for a fit.", CtaText = "Shop youth", CtaLink = "/shop?age=Youth", IsActive = false });
        Collection Col(string name, string slug, string desc, bool home, int sort, params Product[] ps) =>
            new() { Name = name, Slug = slug, Description = desc, ShowOnHome = home, Sort = sort, Products = ps.Select((p, i) => new ProductCollection { ProductId = p.Id, Sort = i }).ToList() };
        db.Collections.AddRange(
            Col("Drop 014", "drop-014", "Concrete season — eleven graphics on heavyweight blanks.", true, 0, bred, conc, panda),
            Col("Bred collection", "bred", "Dark graphics in fire red and cement grey.", false, 1, bred),
            Col("Panda & monochrome", "panda", "Black, white, nothing else.", true, 2, panda, off, unc),
            Col("Youth", "youth", "Youth sizes YS–YXL.", false, 3, bred, pine, cem));

        db.DiscountCodes.AddRange(
            new DiscountCode { Code = "WELCOME10", PercentOff = 10 },
            new DiscountCode { Code = "DROP14", AmountOff = 5, MinSubtotal = 50 });
        await db.SaveChangesAsync();

        // ---------- Orders ----------
        var vmap = await db.Variants.Include(v => v.Product!).ThenInclude(p => p.Artworks).Include(v => v.Blank).ToListAsync();
        string[] missingDesign = ["TR-10485"]; // demo: đơn chưa có file in
        var settings = await db.Settings.FirstAsync();
        var created = new List<(Order o, bool check)>();
        Order O(string code, string first, string last, string email, string addr, string city, string state, string zip, Supplier sup, OrderStatus st, double minutesAgo,
            params (string sku, int qty)[] lines)
        {
            var placed = now.AddMinutes(-minutesAgo);
            var o = new Order
            {
                Code = code, FirstName = first, LastName = last, Email = email, Address1 = addr, City = city, State = state, Zip = zip,
                SupplierId = sup.Id, Status = st, PlacedAt = placed, EditableUntil = placed.AddMinutes(settings.EditWindowMinutes),
                PaymentRef = "sim_seed" + code[3..], CardLast4 = "4242", AddressVerified = true,
                CustomerId = email == "jenna.ross@example.com" ? customer.Id : null,
            };
            foreach (var (sku, qty) in lines)
            {
                var v = vmap.First(x => x.Sku == sku);
                var line = new OrderLine { VariantId = v.Id, ProductName = v.Product!.Name, Sku = v.Sku, BlankId = v.BlankId, BlankName = v.Blank!.Name, Color = v.Color, Size = v.Size, Qty = qty, UnitPrice = v.Price };
                var art = v.Product.Artworks.FirstOrDefault(a => a.IsActive);
                if (art is not null && !missingDesign.Contains(code))
                    line.Designs.Add(new OrderLineDesign { Placement = "Front", FileUrl = art.FileUrl, FileName = Path.GetFileName(art.FileUrl), Dpi = art.Dpi, Source = "Product", UploadedBy = "system", UploadedAt = placed });
                o.Lines.Add(line);
            }
            o.Subtotal = o.Lines.Sum(l => l.UnitPrice * l.Qty);
            o.ShippingFee = o.Subtotal >= settings.FreeShippingThreshold ? 0 : settings.StandardShippingFee;
            o.Tax = Money.R(o.Subtotal * PricingService.TaxRate(settings, state));
            o.Total = o.Subtotal + o.ShippingFee + o.Tax;
            if (st >= OrderStatus.SentToSupplier && st <= OrderStatus.Delivered) o.SentAt = placed.AddHours(3);
            if (st is OrderStatus.Shipped or OrderStatus.Delivered) { o.ShippedAt = placed.AddDays(3); o.Carrier = "USPS"; o.TrackingNumber = "9400 1118 9922 " + code[3..] + " 41"; }
            if (st == OrderStatus.Delivered) o.DeliveredAt = placed.AddDays(6);
            db.Orders.Add(o);
            created.Add((o, st is OrderStatus.NeedReview));
            return o;
        }
        string[] jenna = ["Jenna", "Ross", "jenna.ross@example.com", "1420 N High St Apt 3B", "Columbus", "OH", "43201"];
        var o482 = O("TR-10482", jenna[0], jenna[1], jenna[2], jenna[3], jenna[4], jenna[5], jenna[6], pf, OrderStatus.NeedReview, 18, ("TEE-BRED-BLA-YL", 1), ("HOOD-CONC-HGR-L", 1));
        O("TR-10481", "Marcus", "Thompson", "mthompson@example.com", "88 Peachtree St NE", "Atlanta", "GA", "30303", gel, OrderStatus.NeedReview, 82, ("HOOD-MDN-NVY-XL", 1));
        O("TR-10480", "Ava", "Martinez", "ava.m@example.com", "2150 Mission St", "San Francisco", "CA", "94110", pf, OrderStatus.NeedReview, 29, ("TEE-PINE-FOR-M", 2));
        O("TR-10479", "Devon", "King", "devonk@example.com", "2200 E 6th St Apt", "Austin", "TX", "78702", gel, OrderStatus.NeedReview, 69, ("CREW-PNDA-WHI-L", 1));
        O("TR-10478", "Olivia", "Chen", "olivia.chen@example.com", "410 Broadway", "New York", "NY", "10013", gel, OrderStatus.Pending, 160, ("TEE-CEMT-SGR-YM", 1));
        O("TR-10477", "Tyler", "Brooks", "tbrooks@example.com", "77 W Wacker Dr", "Chicago", "IL", "60601", gel, OrderStatus.NeedReview, 98, ("HOOD-MDN-NVY-M", 1));
        O("TR-10476", "Sophia", "Patel", "sophia.patel@example.com", "1600 Vine St", "Los Angeles", "CA", "90028", kl, OrderStatus.SentToSupplier, 60 * 26, ("TEE-BRED-BLA-M", 1));
        O("TR-10475", "Ethan", "Walker", "ewalker@example.com", "500 Pine St", "Seattle", "WA", "98101", gel, OrderStatus.NeedReview, 111, ("HOOD-MDN-NVY-L", 1));
        O("TR-10474", "Mia", "Johnson", "mia.j@example.com", "12 Elm St", "Boston", "MA", "02108", pf, OrderStatus.Shipped, 60 * 24 * 3, ("TEE-BRED-BLA-S", 1));
        O("TR-10473", "Noah", "Williams", "noahw@example.com", "900 Congress Ave", "Austin", "TX", "78701", pf, OrderStatus.Delivered, 60 * 24 * 6.5, ("HOOD-CONC-HGR-M", 1));
        O("TR-10469", "Liam", "Garcia", "liam.g@example.com", "321 Main St", "Denver", "CO", "80202", pf, OrderStatus.NeedReview, 10, ("CREW-PNDA-WHI-M", 1));
        O("TR-10466", "Emma", "Davis", "emma.d@example.com", "45 Water St", "Portland", "OR", "97209", pf, OrderStatus.NeedReview, 5, ("TEE-MOCH-BRO-M", 1));
        O("TR-10484", "James", "Miller", "jmiller@example.com", "1 Market St", "Philadelphia", "PA", "19103", gel, OrderStatus.NeedReview, 40, ("SWT-NGHT-NVY-2XL", 1));
        O("TR-10428", "Ella", "Moore", "ella.moore@example.com", "700 Pennsylvania Ave SE", "Washington", "DC", "20003", pf, OrderStatus.NeedReview, 55, ("TEE-CEMT-SGR-XL", 1));
        O("TR-10485", "Ben", "Clark", "ben.clark@example.com", "250 Fulton St", "Brooklyn", "NY", "11201", pf, OrderStatus.NeedReview, 4, ("TEE-UNIV-LIG-L", 1), ("TEE-PINE-FOR-YM", 1));
        var o431 = O("TR-10431", "Grace", "Lewis", "grace.l@example.com", "18 Ocean Dr", "Miami Beach", "FL", "33139", pf, OrderStatus.Exception, 60 * 5, ("HOOD-OFFC-BLA-M", 1));
        O("TR-10288", "Henry", "Young", "henryy@example.com", "60 State St", "Albany", "NY", "12207", gel, OrderStatus.SentToSupplier, 60 * 24 * 8.3, ("HOOD-CONC-HGR-L", 1));
        O("TR-10301", "Chloe", "Hall", "chloe.h@example.com", "1200 Main St", "Kansas City", "MO", "64105", pf, OrderStatus.SentToSupplier, 60 * 24 * 6.3, ("TEE-BRED-WHI-M", 2));
        O("TR-10270", "Lucas", "Allen", "lucas.a@example.com", "88 King St", "Charleston", "SC", "29401", kl, OrderStatus.SentToSupplier, 60 * 24 * 7.4, ("TEE-BRED-BLA-M", 1));
        O("TR-10460", "Zoe", "King", "zoe.k@example.com", "15 Union Sq", "San Francisco", "CA", "94108", pf, OrderStatus.Cancelled, 60 * 24 * 2, ("TEE-UNIV-WHI-S", 1));
        O("TR-10455", "Jack", "Scott", "jack.s@example.com", "400 Capitol Mall", "Sacramento", "CA", "95814", pf, OrderStatus.Refunded, 60 * 24 * 9, ("CREW-PNDA-BLA-L", 1));
        // Đơn đã giao trong 2 tuần để có số liệu biểu đồ
        O("TR-10452", "Aria", "Wright", "aria.w@example.com", "77 Summer St", "Boston", "MA", "02110", pf, OrderStatus.Delivered, 60 * 24 * 12, ("TEE-CHIC-CAR-M", 2), ("TEE-BRED-BLA-L", 1));
        O("TR-10458", "Mason", "Green", "mason.g@example.com", "2500 N Lincoln Ave", "Chicago", "IL", "60614", pf, OrderStatus.Delivered, 60 * 24 * 8, ("HOOD-OFFC-BON-L", 1));
        O("TR-10462", "Lily", "Baker", "lily.b@example.com", "31 Spring St", "Nashville", "TN", "37201", gel, OrderStatus.Shipped, 60 * 24 * 5, ("TEE-PINE-FOR-YL", 2), ("TEE-PINE-FOR-L", 1));
        O("TR-10465", "Owen", "Adams", "owen.a@example.com", "980 Peachtree St NE", "Atlanta", "GA", "30309", pf, OrderStatus.Shipped, 60 * 24 * 4, ("CREW-PNDA-BLA-XL", 1));
        O("TR-10468", "Nora", "Nelson", "nora.n@example.com", "640 N LaSalle Dr", "Chicago", "IL", "60654", kl, OrderStatus.SentToSupplier, 60 * 24 * 2.5, ("TEE-BRED-BLA-M", 1));
        O("TR-10470", "Leo", "Carter", "leo.c@example.com", "123 Lake St", "Minneapolis", "MN", "55408", pf, OrderStatus.Pending, 60 * 4, ("TEE-UNIV-LIG-M", 1));
        O("TR-10471", "Ivy", "Mitchell", "ivy.m@example.com", "20 W 34th St", "New York", "NY", "10001", gel, OrderStatus.Delivered, 60 * 24 * 7, ("HOOD-MDN-BLK-M", 1), ("TEE-CEMT-SGR-L", 1));
        await db.SaveChangesAsync();

        foreach (var (o, _) in created)
            db.AuditLogs.Add(new AuditLog { Actor = o.Email, Entity = "Order", EntityId = o.Id.ToString(), Action = "Đặt hàng & thanh toán", At = o.PlacedAt });
        await db.SaveChangesAsync();

        // Kiểm tra tự động cho đơn đang review → sinh exception + đề xuất agent
        var svc = sp.GetRequiredService<OrderService>();
        foreach (var (o, check) in created.Where(x => x.check)) await svc.AutoCheckAsync(o, "system");

        // Xưởng từ chối TR-10431
        o431.SentAt = o431.PlacedAt.AddHours(2.5);
        var rej = new OrderException { OrderId = o431.Id, Code = ExceptionCode.SUPPLIER_REJECTED, Source = ExceptionSource.Supplier, Detail = "Printful từ chối: màu ngoài dải (ERR_COLOR_RANGE)", DueAt = now.AddHours(3) };
        db.Exceptions.Add(rej);
        await db.SaveChangesAsync();
        await sp.GetRequiredService<ExceptionAgent>().RunAsync(rej.Id);
        await db.SaveChangesAsync();

        // ---------- Conversations ----------
        var agent = sp.GetRequiredService<ExceptionAgent>();
        var audit = sp.GetRequiredService<Audit>();
        Conversation C(string name, string? email, ConversationStatus st, double minutesAgo, string? summary, string? reason, Order? order, string? slug, params (Sender s, string body, double? conf)[] msgs)
        {
            var t = now.AddMinutes(-minutesAgo - msgs.Length * 2);
            var c = new Conversation
            {
                CustomerName = name, CustomerEmail = email, Status = st, BotSummary = summary, HandoffReason = reason, OrderId = order?.Id, OrderVerified = order is not null,
                ProductSlug = slug, CreatedAt = t, LastMessageAt = now.AddMinutes(-minutesAgo), UnreadForStaff = st == ConversationStatus.NeedsHuman ? 1 : 0,
            };
            foreach (var (s, body, conf) in msgs)
            {
                t = t.AddMinutes(2);
                c.Messages.Add(new ChatMessage { Sender = s, SenderName = s == Sender.Customer ? name.Split(' ')[0] : null, Body = body, Confidence = conf, CreatedAt = t, Intent = s == Sender.Bot ? SeedIntent(body) : null });
            }
            db.Conversations.Add(c);
            return c;
        }
        var cj = C("Jenna Ross", "jenna.ross@example.com", ConversationStatus.NeedsHuman, 2,
            "Bot đề xuất YXL (78%) cho con 12 tuổi, 5′1″; khách đã xác nhận đổi nhưng lo áo quá dài nên muốn hỏi người.", "Khách yêu cầu gặp người", o482, "bred-heat-graphic",
            (Sender.Customer, "My son is 12, 5′1″ and 95 lb. Youth L or XL for the Bred tee?", null),
            (Sender.Bot, "I’d go YXL. YL fits now, but this blank shrinks ~3% after a hot wash and runs slim.\nFrom the Comfort Colors 1717 size chart + 41 reviews, kids 5′0″–5′3″.", 0.78),
            (Sender.Customer, "I already ordered YL on TR-10482. jenna.ross@example.com", null),
            (Sender.Bot, "That order is editable for 1h 42m. Confirm and I’ll send it.", 1),
            (Sender.Customer, "Confirm change", null),
            (Sender.Bot, "Sent. We’ll confirm size YXL on TR-10482 by email within 15 minutes — before it goes to print.", 1),
            (Sender.Customer, "Ok, changed it. But will YXL be way too long on him? Can I talk to someone?", null),
            (Sender.System, "Chuyển người · Khách yêu cầu gặp người", null));
        var o481 = created.First(x => x.o.Code == "TR-10481").o;
        C("Marcus Thompson", "mthompson@example.com", ConversationStatus.NeedsHuman, 11, "Khách hỏi phôi mới có dày bằng phôi cũ không (đơn đang chờ đổi phôi SS4500).", "Bot không chắc câu trả lời", o481, "midnight-club-hoodie",
            (Sender.Customer, "Got an email that my hoodie blank might change. TR-10481 mthompson@example.com", null),
            (Sender.Bot, "Found it. TR-10481 is in review — we’re sorting out a detail before it prints.", 1),
            (Sender.Customer, "Is the new blank as thick as the old one?", null),
            (Sender.Bot, "I’m not sure I got that. I can help with sizing, aesthetics and collections, shipping, returns or an existing order — or connect you with a person.", 0.35),
            (Sender.System, "Chuyển người · Bot không chắc câu trả lời", null));
        C("Carla Diaz", "carla.d@example.com", ConversationStatus.NeedsHuman, 24, "Khách báo gói hàng hiện đã giao nhưng không có ở cửa.", "Khiếu nại / hoàn tiền", null, null,
            (Sender.Customer, "Package shows delivered, not at my door.", null),
            (Sender.Bot, "I’m sorry about that. I’m passing this to a person now — if you have a photo, send it here and they’ll take it from there.", 1),
            (Sender.System, "Chuyển người · Khiếu nại / hoàn tiền", null));
        C("Ryan O’Neil", "ryan.oneil@example.com", ConversationStatus.NeedsHuman, 38, "Khiếu nại in nứt sau lần giặt đầu, có ảnh.", "Khiếu nại / hoàn tiền", null, null,
            (Sender.Customer, "Print cracked after first wash, photo attached.", null),
            (Sender.Bot, "I’m sorry about that. I’m passing this to a person now — if you have a photo, send it here and they’ll take it from there.", 1),
            (Sender.System, "Chuyển người · Khiếu nại / hoàn tiền", null));
        C("Hannah Lee", "hannah.lee@example.com", ConversationStatus.NeedsHuman, 60, "Hỏi đơn số lượng lớn cho đội trường: 40 áo Youth.", "Khách yêu cầu gặp người", null, null,
            (Sender.Customer, "Bulk order for a school team — 40 youth tees.", null),
            (Sender.Bot, "For 24+ pieces we offer team pricing and a single ship-to address. A person from our team will follow up with a quote.\nSource: Bulk & team orders", 0.9),
            (Sender.Customer, "Great, can someone send me a quote?", null),
            (Sender.System, "Chuyển người · Khách yêu cầu gặp người", null));
        C("Sam Rivera", null, ConversationStatus.Bot, 90, null, null, null, "pine-550-tee",
            (Sender.Customer, "How long does shipping take?", null),
            (Sender.Bot, "Everything is printed to order in 3–5 business days, then ships from the US. Standard delivery takes 2–5 days after printing and is free over $75; Express takes 1–2 days for $12.\nSource: Shipping policy", 0.9));
        C("Priya Shah", null, ConversationStatus.Bot, 140, null, null, null, "cement-grey-tee",
            (Sender.Customer, "I'm 5'9 and 160 lb, what size?", null),
            (Sender.Bot, "I’d go M. Classic fit, true to size.\nFrom the Gildan Heavy Cotton 5000 size chart for Cement Grey Tee.", 0.73));
        C("Alex Kim", null, ConversationStatus.Closed, 300, "Hỏi áo theo gu Y2K.", null, null, null,
            (Sender.Customer, "Show me Y2K graphics.", null),
            (Sender.Bot, "These match your aesthetic:\n• Panda Pressure Crew — /p/panda-pressure-crew\n• Off-Court Hoodie — /p/off-court-hoodie", 0.85));
        await db.SaveChangesAsync();

        // Yêu cầu đổi size của Jenna (từ chatbot) → CUSTOMER_REQUEST
        await db.Entry(o482).Collection(x => x.Exceptions).LoadAsync();
        var bredLine = o482.Lines.First(l => l.Sku == "TEE-BRED-BLA-YL");
        await sp.GetRequiredService<OrderTrackingService>().CreateCustomerRequest(o482, "size", bredLine.Id, "YXL", null, null, ExceptionSource.Chatbot, cj.Id, "I already ordered YL on TR-10482. → Confirm change (YL → YXL)");

        // Lịch sử quyết định cho KPI "AI đề xuất được duyệt"
        var past = await db.Orders.Where(o => o.Status == OrderStatus.Delivered || o.Status == OrderStatus.Shipped).Take(5).ToListAsync();
        var decisions = new[] { ProposalDecision.Approved, ProposalDecision.Approved, ProposalDecision.Approved, ProposalDecision.EditedApproved, ProposalDecision.Rejected };
        for (var i = 0; i < past.Count; i++)
        {
            var ex = new OrderException { OrderId = past[i].Id, Code = i % 2 == 0 ? ExceptionCode.BLANK_OUT_OF_STOCK : ExceptionCode.ADDRESS_INVALID, Source = ExceptionSource.AutoCheck,
                Status = ExceptionStatus.Resolved, Detail = "Đã xử lý", DueAt = past[i].EditableUntil, CreatedAt = past[i].PlacedAt.AddMinutes(5), ResolvedAt = past[i].PlacedAt.AddMinutes(20) };
            ex.Proposals.Add(new Proposal { Rank = 1, Title = i % 2 == 0 ? "Đổi phôi tương đương" : "Chuẩn hoá địa chỉ", Reason = "Seed", Confidence = 0.85, Decision = decisions[i],
                DecidedBy = "ops@threadrop.local", DecidedAt = now.AddDays(-Math.Min(i + 1, 6)), RejectReason = decisions[i] == ProposalDecision.Rejected ? "Khách muốn chờ restock" : null });
            db.Exceptions.Add(ex);
        }

        // Sự kiện analytics
        foreach (var p in products.Take(6))
        {
            db.Events.Add(new AnalyticsEvent { Type = "view_item", ProductSlug = p.Slug, At = now.AddHours(-3) });
            db.Events.Add(new AnalyticsEvent { Type = "add_to_cart", ProductSlug = p.Slug, Sku = p.Variants.First().Sku, Value = p.Variants.First().Price, At = now.AddHours(-2) });
        }
        await db.SaveChangesAsync();
    }
}
