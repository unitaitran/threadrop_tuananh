using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Domain;

namespace Threadrop.Api.Data;

public class AppDb(DbContextOptions<AppDb> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<Blank> Blanks => Set<Blank>();
    public DbSet<Product> Products => Set<Product>();

    public DbSet<Collection> Collections => Set<Collection>();
    public DbSet<ProductCollection> ProductCollections => Set<ProductCollection>();
    public DbSet<Banner> Banners => Set<Banner>();
    public DbSet<ProductImage> ProductImages => Set<ProductImage>();
    public DbSet<Variant> Variants => Set<Variant>();
    public DbSet<Artwork> Artworks => Set<Artwork>();
    public DbSet<Supplier> Suppliers => Set<Supplier>();
    public DbSet<SupplierMapping> SupplierMappings => Set<SupplierMapping>();
    public DbSet<SupplierCatalogItem> SupplierCatalogItems => Set<SupplierCatalogItem>();
    public DbSet<Order> Orders => Set<Order>();
    public DbSet<OrderLine> OrderLines => Set<OrderLine>();
    public DbSet<OrderLineDesign> LineDesigns => Set<OrderLineDesign>();
    public DbSet<OrderException> Exceptions => Set<OrderException>();
    public DbSet<Proposal> Proposals => Set<Proposal>();
    public DbSet<ProposalEvidence> ProposalEvidence => Set<ProposalEvidence>();
    public DbSet<ConsentRequest> ConsentRequests => Set<ConsentRequest>();
    public DbSet<Conversation> Conversations => Set<Conversation>();
    public DbSet<ChatMessage> ChatMessages => Set<ChatMessage>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<EmailLog> EmailLogs => Set<EmailLog>();
    public DbSet<DiscountCode> DiscountCodes => Set<DiscountCode>();
    public DbSet<AnalyticsEvent> Events => Set<AnalyticsEvent>();
    public DbSet<Subscriber> Subscribers => Set<Subscriber>();
    public DbSet<ShopSettings> Settings => Set<ShopSettings>();
    public DbSet<CartSession> CartSessions => Set<CartSession>();
    public DbSet<CartConfirmation> CartConfirmations => Set<CartConfirmation>();
    public DbSet<CheckoutAttempt> CheckoutAttempts => Set<CheckoutAttempt>();
    public DbSet<StripeEventInbox> StripeEventInbox => Set<StripeEventInbox>();
    public DbSet<PaymentRefund> PaymentRefunds => Set<PaymentRefund>();

    protected override void ConfigureConventions(ModelConfigurationBuilder b)
    {
        // SQLite không ORDER BY / SUM được decimal → lưu dạng double khi chạy SQLite.
        if (Database.IsSqlite()) b.Properties<decimal>().HaveConversion<double>();
        b.Properties<Enum>().HaveConversion<string>();
    }

    protected override void OnModelCreating(ModelBuilder m)
    {
        m.Entity<User>().HasIndex(x => x.Email).IsUnique();
        m.Entity<User>().HasIndex(x => x.InviteToken);
        LegacyCatalogMigration.Configure(m);
        m.Entity<Collection>().HasIndex(x => x.Slug).IsUnique();
        m.Entity<ProductCollection>().HasKey(x => new { x.ProductId, x.CollectionId });
        m.Entity<ProductCollection>().HasOne(x => x.Product).WithMany(p => p.Collections).HasForeignKey(x => x.ProductId).OnDelete(DeleteBehavior.Cascade);
        m.Entity<ProductCollection>().HasOne(x => x.Collection).WithMany(c => c.Products).HasForeignKey(x => x.CollectionId).OnDelete(DeleteBehavior.Cascade);
        m.Entity<Product>().HasIndex(x => x.Slug).IsUnique();
        m.Entity<Product>().Property(x => x.Tags)
            .HasConversion(v => System.Text.Json.JsonSerializer.Serialize(v, (System.Text.Json.JsonSerializerOptions?)null),
                v => System.Text.Json.JsonSerializer.Deserialize<List<string>>(v, (System.Text.Json.JsonSerializerOptions?)null) ?? new())
            .Metadata.SetValueComparer(new Microsoft.EntityFrameworkCore.ChangeTracking.ValueComparer<List<string>>(
                (a, b) => a != null && b != null && a.SequenceEqual(b),
                a => a.Aggregate(0, (hash, value) => HashCode.Combine(hash, value.GetHashCode())),
                a => a.ToList()));
        m.Entity<Variant>().HasIndex(x => x.Sku).IsUnique();
        m.Entity<Blank>().HasIndex(x => x.Code).IsUnique();
        m.Entity<Supplier>().HasIndex(x => x.Code).IsUnique();
        m.Entity<Order>().HasIndex(x => x.Code).IsUnique();
        m.Entity<Order>().HasIndex(x => x.Status);
        m.Entity<Order>().HasIndex(x => x.Email);
        m.Entity<Order>().HasIndex(x => x.PaymentRef);
        m.Entity<Order>().HasIndex(x => new { x.CheckoutAttemptId, x.SplitKey }).IsUnique().HasFilter("\"CheckoutAttemptId\" IS NOT NULL");
        m.Entity<CheckoutAttempt>().HasIndex(x => x.AttemptKey).IsUnique();
        m.Entity<CheckoutAttempt>().HasIndex(x => x.StripePaymentIntentId).IsUnique();
        m.Entity<CheckoutAttempt>().HasIndex(x => x.CartSessionId);
        m.Entity<StripeEventInbox>().HasIndex(x => x.EventId).IsUnique();
        m.Entity<PaymentRefund>().HasIndex(x => x.IdempotencyKey).IsUnique();
        m.Entity<PaymentRefund>().HasIndex(x => x.StripeRefundId).IsUnique();
        m.Entity<PaymentRefund>().HasIndex(x => x.OrderId);
        m.Entity<PaymentRefund>().HasOne(x => x.Order).WithMany().HasForeignKey(x => x.OrderId).OnDelete(DeleteBehavior.Cascade);
        m.Entity<EmailLog>().HasIndex(x => x.NextAttemptAt);
        m.Entity<DiscountCode>().HasIndex(x => x.Code).IsUnique();
        m.Entity<Conversation>().HasIndex(x => x.PublicToken).IsUnique();
        m.Entity<CartSession>().HasIndex(x => x.Token).IsUnique();
        m.Entity<CartSession>().HasIndex(x => x.CustomerId);
        m.Entity<CartConfirmation>().HasIndex(x => x.Nonce).IsUnique();
        m.Entity<CartConfirmation>().HasIndex(x => x.CartSessionId);
        m.Entity<CartConfirmation>().HasIndex(x => new { x.CartSessionId, x.IdempotencyKey }).IsUnique();
        m.Entity<CartSession>().Property(x => x.Version).IsConcurrencyToken();
        m.Entity<SupplierMapping>().HasIndex(x => new { x.SupplierId, x.BlankId, x.ProductId, x.Color, x.Size });
        m.Entity<SupplierMapping>().HasOne(x => x.Product).WithMany().HasForeignKey(x => x.ProductId).OnDelete(DeleteBehavior.SetNull);
        m.Entity<SupplierCatalogItem>().HasIndex(x => new { x.SupplierId, x.BlankId, x.Color, x.Size });
        m.Entity<SupplierCatalogItem>().HasOne(x => x.Supplier).WithMany().HasForeignKey(x => x.SupplierId).OnDelete(DeleteBehavior.Cascade);
        m.Entity<AuditLog>().HasIndex(x => new { x.Entity, x.EntityId });
        m.Entity<ConsentRequest>().HasIndex(x => x.Token).IsUnique();
        m.Entity<ConsentRequest>().HasIndex(x => new { x.ProposalId, x.Status });
        m.Entity<Order>().Property(x => x.Version).IsConcurrencyToken();
        m.Entity<Proposal>().Property(x => x.Version).IsConcurrencyToken();

        m.Entity<Product>().HasMany(x => x.Images).WithOne().HasForeignKey(x => x.ProductId).OnDelete(DeleteBehavior.Cascade);
        m.Entity<Product>().HasMany(x => x.Variants).WithOne(x => x.Product).HasForeignKey(x => x.ProductId).OnDelete(DeleteBehavior.Cascade);
        m.Entity<Product>().HasMany(x => x.Artworks).WithOne().HasForeignKey(x => x.ProductId).OnDelete(DeleteBehavior.Cascade);
        m.Entity<Order>().HasMany(x => x.Lines).WithOne().HasForeignKey(x => x.OrderId).OnDelete(DeleteBehavior.Cascade);
        m.Entity<Order>().HasMany(x => x.Exceptions).WithOne(x => x.Order).HasForeignKey(x => x.OrderId).OnDelete(DeleteBehavior.Cascade);
        m.Entity<OrderLine>().HasMany(x => x.Designs).WithOne().HasForeignKey(x => x.OrderLineId).OnDelete(DeleteBehavior.Cascade);
        m.Entity<OrderLineDesign>().HasIndex(x => new { x.OrderLineId, x.Placement }).IsUnique();
        m.Entity<OrderLine>().HasOne(x => x.Variant).WithMany().HasForeignKey(x => x.VariantId).OnDelete(DeleteBehavior.Restrict);
        m.Entity<OrderException>().HasMany(x => x.Proposals).WithOne(x => x.Exception).HasForeignKey(x => x.ExceptionId).OnDelete(DeleteBehavior.Cascade);
        m.Entity<Proposal>().HasMany(x => x.Evidence).WithOne(x => x.Proposal).HasForeignKey(x => x.ProposalId).OnDelete(DeleteBehavior.Cascade);
        m.Entity<Proposal>().HasMany(x => x.ConsentRequests).WithOne(x => x.Proposal).HasForeignKey(x => x.ProposalId).OnDelete(DeleteBehavior.Cascade);
        m.Entity<Conversation>().HasMany(x => x.Messages).WithOne().HasForeignKey(x => x.ConversationId).OnDelete(DeleteBehavior.Cascade);
        m.Entity<Order>().Ignore(x => x.CustomerName);
    }
}
