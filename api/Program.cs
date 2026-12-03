using System.Text;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;
using Threadrop.Api.Data;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;
using Threadrop.Api.Repositories;

// Nạp .env (ở thư mục api/ hoặc gốc repo) thành biến môi trường — biến đã đặt sẵn được ưu tiên.
DotEnv.Load(Path.Combine(Directory.GetCurrentDirectory(), ".env"), Path.Combine(Directory.GetCurrentDirectory(), "..", ".env"));

var builder = WebApplication.CreateBuilder(args);
var cfg = builder.Configuration;

// ---------- DB: PostgreSQL (mặc định, docker) hoặc SQLite ----------
var provider = cfg["Database:Provider"] ?? "Postgres";
builder.Services.AddDbContext<AppDb>(o =>
{
    if (provider.Equals("Sqlite", StringComparison.OrdinalIgnoreCase))
        o.UseSqlite(cfg.GetConnectionString("Sqlite") ?? "Data Source=threadrop.db");
    else
        o.UseNpgsql(cfg.GetConnectionString("Postgres") ?? throw new InvalidOperationException("Thiếu ConnectionStrings:Postgres"), npgsql => npgsql.EnableRetryOnFailure());
});

// ---------- Auth ----------
var jwt = cfg.GetSection("Jwt").Get<JwtOptions>() ?? new JwtOptions();
if (string.IsNullOrWhiteSpace(jwt.Key) || jwt.Key.Length < 32)
{
    if (!builder.Environment.IsDevelopment()) throw new InvalidOperationException("Jwt:Key phải ≥ 32 ký tự (đặt qua biến môi trường Jwt__Key).");
    jwt.Key = "dev-only-key-change-me-0123456789abcdef";
}
builder.Services.AddSingleton(jwt);
builder.Services.AddSingleton<JwtService>();
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
{
    o.TokenValidationParameters = new TokenValidationParameters
    {
        ValidIssuer = jwt.Issuer,
        ValidAudience = jwt.Audience,
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.Key)),
        RoleClaimType = System.Security.Claims.ClaimTypes.Role,
        NameClaimType = System.Security.Claims.ClaimTypes.Name,
    };
});
builder.Services.AddAuthorizationBuilder()
    .AddPolicy(Policies.Staff, p => p.RequireRole("Admin", "Listing", "Fulfill", "Ops", "Support"))
    .AddPolicy(Policies.Catalog, p => p.RequireRole("Admin", "Listing", "Ops"))
    .AddPolicy(Policies.Fulfillment, p => p.RequireRole("Admin", "Fulfill", "Ops"))
    .AddPolicy(Policies.OpsOrAdmin, p => p.RequireRole("Admin", "Ops"))
    .AddPolicy(Policies.Admin, p => p.RequireRole("Admin"));

// ---------- Storage: Local hoặc Cloudflare R2 ----------
var storage = cfg.GetSection("Storage").Get<StorageOptions>() ?? new StorageOptions();
builder.Services.AddSingleton(storage);
if (storage.Provider.Equals("R2", StringComparison.OrdinalIgnoreCase))
    builder.Services.AddSingleton<IFileStorage, R2FileStorage>();
else
    builder.Services.AddSingleton<IFileStorage, LocalFileStorage>();

// ---------- Services ----------
builder.Services.AddScoped<ILogRepository, LogRepository>();
builder.Services.AddScoped<Audit>();
builder.Services.AddScoped<StorageCleanup>();
builder.Services.AddScoped<StorageMigrationService>();
builder.Services.AddScoped<IEmailSender, LogEmailSender>();
builder.Services.AddScoped<ShopNotifications>();
builder.Services.AddHostedService<EmailDeliveryWorker>();
builder.Services.AddScoped<IPricingRepository, PricingRepository>();
builder.Services.AddScoped<PricingService>();
builder.Services.AddScoped<VariantEligibility>();
builder.Services.AddScoped<CartService>();
builder.Services.AddScoped<IExceptionAgentRepository, ExceptionAgentRepository>();
builder.Services.AddScoped<OpsTools>();
builder.Services.AddScoped<ExceptionAgent>();
builder.Services.AddScoped<IOrderRepository, OrderRepository>();
builder.Services.AddScoped<OrderService>();
var stripeOptions = cfg.GetSection("Stripe").Get<StripeOptions>() ?? new StripeOptions();
builder.Services.AddSingleton(sp => sp.GetRequiredService<IConfiguration>().GetSection("Stripe").Get<StripeOptions>() ?? stripeOptions);
builder.Services.AddScoped<IStripeGateway, StripeGateway>();
builder.Services.AddScoped<StripePaymentService>();
builder.Services.AddScoped<ShipmentService>();
builder.Services.AddScoped<IUserRepository, UserRepository>();
builder.Services.AddScoped<AuthService>();
builder.Services.AddScoped<AdminUserService>();
builder.Services.AddScoped<ISettingsRepository, SettingsRepository>();
builder.Services.AddScoped<SettingsService>();
builder.Services.AddScoped<ICustomerOrderRepository, CustomerOrderRepository>();
builder.Services.AddScoped<CustomerOrderService>();
builder.Services.AddScoped<ISupplierWebhookRepository, SupplierWebhookRepository>();
builder.Services.AddScoped<SupplierWebhookService>();
builder.Services.AddScoped<IUploadRepository, UploadRepository>();
builder.Services.AddScoped<UploadService>();
builder.Services.AddScoped<IOrderTrackingRepository, OrderTrackingRepository>();
builder.Services.AddScoped<OrderTrackingService>();
builder.Services.AddScoped<IBlankRepository, BlankRepository>();
builder.Services.AddScoped<BlankService>();
builder.Services.AddScoped<ISupplierRepository, SupplierRepository>();
builder.Services.AddScoped<SupplierService>();
builder.Services.AddScoped<IAdminOverviewRepository, AdminOverviewRepository>();
builder.Services.AddScoped<AdminOverviewService>();
builder.Services.AddScoped<IAdminProductRepository, AdminProductRepository>();
builder.Services.AddScoped<AdminProductService>();
builder.Services.AddScoped<ISupplierMappingRepository, SupplierMappingRepository>();
builder.Services.AddScoped<SupplierMappingService>();
builder.Services.AddScoped<IDashboardRepository, DashboardRepository>();
builder.Services.AddScoped<DashboardService>();
builder.Services.AddScoped<IAdminOrderNoteRepository, AdminOrderNoteRepository>();
builder.Services.AddScoped<AdminOrderNoteService>();
builder.Services.AddScoped<IAdminExceptionRepository, AdminExceptionRepository>();
builder.Services.AddScoped<AdminExceptionService>();
builder.Services.AddScoped<IAdminExceptionReadRepository, AdminExceptionReadRepository>();
builder.Services.AddScoped<AdminExceptionReadService>();
builder.Services.AddScoped<IAdminOrderDetailRepository, AdminOrderDetailRepository>();
builder.Services.AddScoped<AdminOrderDetailService>();
builder.Services.AddScoped<IAdminOrderListRepository, AdminOrderListRepository>();
builder.Services.AddScoped<AdminOrderListService>();
builder.Services.AddScoped<IAdminOrderMutationRepository, AdminOrderMutationRepository>();
builder.Services.AddScoped<AdminOrderMutationService>();
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<CatalogReadService>();
builder.Services.AddScoped<IStorefrontContentRepository, StorefrontContentRepository>();
builder.Services.AddScoped<StorefrontContentService>();
builder.Services.AddScoped<IProductRepository, ProductRepository>();
builder.Services.AddScoped<ProductService>();
builder.Services.AddScoped<IPublicRepository, PublicRepository>();
builder.Services.AddScoped<PublicService>();
builder.Services.AddScoped<IAdminContentRepository, AdminContentRepository>();
builder.Services.AddScoped<AdminContentService>();
builder.Services.AddScoped<IDiscountRepository, DiscountRepository>();
builder.Services.AddScoped<DiscountService>();
builder.Services.AddControllers().AddJsonOptions(o =>
{
    o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter());
    o.JsonSerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.Never;
});
builder.Services.AddScoped<ILifecycleRepository, LifecycleRepository>();
builder.Services.AddHostedService<LifecycleWorker>();
builder.Services.AddHttpClient();

builder.Services.Configure<JsonOptions>(o =>
{
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
    o.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.Never;
});
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<AppExceptionHandler>();
builder.Services.AddThreadropRateLimiting(cfg);
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins((cfg["Cors:Origins"] ?? "http://localhost:5180").Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
    .AllowAnyHeader().AllowAnyMethod()));

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(o =>
{
    o.SwaggerDoc("v1", new OpenApiInfo { Title = "Threadrop API", Version = "v1" });
    o.CustomSchemaIds(t => t.FullName!.Replace("+", "."));
    o.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme { Type = SecuritySchemeType.Http, Scheme = "bearer", BearerFormat = "JWT" });
    o.AddSecurityRequirement(new OpenApiSecurityRequirement
    {
        [new OpenApiSecurityScheme { Reference = new OpenApiReference { Type = ReferenceType.SecurityScheme, Id = "Bearer" } }] = Array.Empty<string>(),
    });
});

var app = builder.Build();

// Kiểm tra cấu hình storage ngay khi khởi động (R2 thiếu key → báo rõ thay vì lỗi 500 khi upload)
var fileStorage = app.Services.GetRequiredService<IFileStorage>();
app.Logger.LogInformation("Storage: {Provider}", fileStorage.Provider);

app.UseExceptionHandler();
app.UseStatusCodePages();
app.UseForwardedHeaders();
app.Use(async (ctx, next) =>
{
    var correlationId = ctx.Request.Headers["X-Correlation-Id"].ToString();
    if (correlationId.Length is 0 or > 80) correlationId = ctx.TraceIdentifier;
    ctx.Items["CorrelationId"] = correlationId;
    ctx.Response.Headers["X-Correlation-Id"] = correlationId;
    await next();
});
if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}
app.UseCors();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        if (ctx.Context.Request.Path.StartsWithSegments("/uploads", StringComparison.OrdinalIgnoreCase))
            ctx.Context.Response.Headers.CacheControl = R2FileStorage.ImmutableCacheControl;
    },
}); // wwwroot/uploads khi Storage:Provider=Local
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

app.MapControllers();











// ---------- Tạo schema + seed ----------
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDb>();
    for (var i = 0; ; i++)
    {
        try { await db.Database.EnsureCreatedAsync(); break; }
        catch (Exception e) when (i < 10 && provider != "Sqlite")
        {
            app.Logger.LogWarning("Chờ PostgreSQL... ({Msg})", e.Message);
            await Task.Delay(2000);
        }
    }
    // Offline catalog upgrades do not run unrelated legacy upgrades or start lifecycle/email workers.
    if (args.Contains("--catalog-migrate-only", StringComparer.OrdinalIgnoreCase))
    {
        await AestheticCatalogMigration.ApplyAsync(db);
        return;
    }
    var prepareVariants = Array.IndexOf(args, "--prepare-drop01-variants");
    if (prepareVariants >= 0)
        {
            if (!app.Environment.IsDevelopment()) throw new InvalidOperationException("Drop 01 preparation is local Development-only.");
        if (prepareVariants + 2 >= args.Length) throw new ArgumentException("Provide catalog JSON and web/public directory.");
        using var source = System.Text.Json.JsonDocument.Parse(await File.ReadAllTextAsync(args[prepareVariants + 1]));
        await Drop01Variants.ApplyAsync(db, source.RootElement, args[prepareVariants + 2]);
        db.ChangeTracker.Clear();
        var dropSlugs = source.RootElement.GetProperty("products").EnumerateArray().Select(p => p.GetProperty("slug").GetString()!).ToList();
        var verified = await db.Products.AsNoTracking().Include(p => p.Variants).Include(p => p.Images).AsSplitQuery().Where(p => dropSlugs.Contains(p.Slug)).OrderBy(p => p.Id).ToListAsync();
        var report = verified.Select(p => new {
            p.Id, p.Slug, p.IsPreview, p.IsVisible,
            variants = p.Variants.Select(v => new { v.Id, v.Color, v.AgeGroup, v.Size, v.Price, v.SupplierId }),
            images = p.Images.Select(i => new { i.Url, i.Color }),
        }).ToList();
        if (prepareVariants + 3 < args.Length)
            await File.WriteAllTextAsync(args[prepareVariants + 3], System.Text.Json.JsonSerializer.Serialize(report, new System.Text.Json.JsonSerializerOptions { WriteIndented = true }));
        app.Logger.LogInformation("Read-back: {Products} designs, {Variants} variants, {Previews} still Preview, {Images} color images.", verified.Count, verified.Sum(p => p.Variants.Count), verified.Count(p => p.IsPreview), verified.Sum(p => p.Images.Count));
        app.Logger.LogInformation("Prepared Drop 01 variants and available color images. No products published; no supplier mappings created.");
        return;
    }
    var previewImport = Array.IndexOf(args, "--import-preview-catalog");
    if (previewImport >= 0)
    {
        if (previewImport + 1 >= args.Length) throw new ArgumentException("Provide the generated preview catalog JSON path.");
        await AestheticCatalogMigration.ApplyAsync(db);
        using var catalog = System.Text.Json.JsonDocument.Parse(await File.ReadAllTextAsync(args[previewImport + 1]));
        await PreviewCatalogImport.ApplyAsync(db, catalog.RootElement);
        app.Logger.LogInformation("Imported 35 preview designs and 5 collections; no commerce variants created.");
        return;
    }
    if (cfg.GetValue("Seed:Enabled", true)) await Seed.RunAsync(scope.ServiceProvider);
    await AestheticCatalogMigration.ApplyAsync(db);
    if (!app.Environment.IsDevelopment())
        await Seed.EnsureProductionDefaultsAsync(db, cfg);

    if (args.Any(a => a.Equals("--migrate-r2", StringComparison.OrdinalIgnoreCase)))
    {
        var dryRun = args.Any(a => a.Equals("--dry-run", StringComparison.OrdinalIgnoreCase));
        var deleteLocal = args.Any(a => a.Equals("--delete-local", StringComparison.OrdinalIgnoreCase));
        var migrator = scope.ServiceProvider.GetRequiredService<StorageMigrationService>();
        var report = await migrator.MigrateLocalUploadsToR2Async(dryRun, deleteLocal);
        Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(report, new System.Text.Json.JsonSerializerOptions { WriteIndented = true }));
        return;
    }
}

app.Run();

public partial class Program { }
