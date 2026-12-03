using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public record OpsHistory(DateTime At, string Actor, string Action);
public interface IExceptionAgentRepository
{
    Task<List<OrderException>> ListOpenAsync(string? code, string? supplier, int limit); Task<Order?> OrderByCodeAsync(string code); Task<List<OpsHistory>> HistoryAsync(int id); Task<Conversation?> ConversationAsync(string code);
    Task<List<SupplierMapping>> SearchMappingsAsync(string? kind, string color, string size, int? supplierId); Task<SupplierMapping?> MappingAsync(int? supplierId, int blankId, string color, string size);
    Task<Variant?> VariantAsync(int id); Task<Variant?> VariantWithProductAsync(int id); Task<Supplier?> SupplierAsync(int id); Task<OrderException?> ForProposalAsync(int id); void AddProposal(Proposal proposal); void AddEvidence(ProposalEvidence evidence);
    Task<OrderException?> ForAgentAsync(int id); Task<Dictionary<int, Blank>> BlanksAsync(); Task<Dictionary<int, Supplier>> SuppliersAsync();
    Task<string?> KnownColorAsync(int? supplierId, int blankId, string color); Task<List<SupplierMapping>> MappingsAsync(int supplierId, int blankId);
    Task<int> ProductIdAsync(int variantId); Task<List<string>> DesignUrlsAsync(int lineId); Task<List<Artwork>> SuitableArtworksAsync(int productId);
    Task<List<Proposal>> PendingAsync(int exceptionId); void RemoveProposals(List<Proposal> proposals);
    Task<List<Proposal>> OpenProposalsAsync(int exceptionId); Task<List<ConsentRequest>> PendingConsentsAsync(int exceptionId);
    Task<Variant> VariantWithBlankAsync(int id); Task<Variant?> ChangeOptionAsync(Variant current, string field, string to);
    Task<bool> BlankExistsAsync(int id); Task<Artwork?> ArtworkAsync(int id); Task<bool> MappingExistsAsync(int supplierId, int blankId, string color, string size); Task<SupplierMapping?> MappingByIdAsync(int id);
    Task SaveAsync();
    Task<List<SupplierCatalogItem>> CatalogAsync(int supplierId, int blankId, string color, string size);
}
public class ExceptionAgentRepository(AppDb db) : IExceptionAgentRepository
{
    public Task<List<OrderException>> ListOpenAsync(string? code, string? supplier, int limit)
    {
        var q = db.Exceptions.Include(e => e.Order!).ThenInclude(o => o.Supplier).Where(e => e.Status == ExceptionStatus.Open);
        if (Enum.TryParse<ExceptionCode>(code, true, out var c)) q = q.Where(e => e.Code == c);
        if (!string.IsNullOrWhiteSpace(supplier)) q = q.Where(e => e.Order!.Supplier!.Name.Contains(supplier));
        return q.OrderBy(e => e.DueAt).Take(Math.Clamp(limit, 1, 200)).ToListAsync();
    }
    public Task<Order?> OrderByCodeAsync(string code) => db.Orders.Include(x => x.Lines).Include(x => x.Supplier).Include(x => x.Exceptions).FirstOrDefaultAsync(x => x.Code == code);
    public Task<List<OpsHistory>> HistoryAsync(int id) => db.AuditLogs.Where(a => a.Entity == "Order" && a.EntityId == id.ToString()).OrderBy(a => a.At).Select(a => new OpsHistory(a.At, a.Actor, a.Action)).ToListAsync();
    public Task<Conversation?> ConversationAsync(string code) => db.Conversations.Include(x => x.Messages).Include(x => x.Order).Where(x => x.Order != null && x.Order.Code == code).OrderByDescending(x => x.LastMessageAt).FirstOrDefaultAsync();
    public Task<List<SupplierMapping>> SearchMappingsAsync(string? kind, string color, string size, int? supplierId)
    {
        var q = db.SupplierMappings.Include(m => m.Blank).Include(m => m.Supplier).Where(m => m.Color == color && m.Size == size && m.InStock && m.Supplier!.IsActive);
        if (!string.IsNullOrWhiteSpace(kind)) q = q.Where(m => m.Blank!.Kind == kind); if (supplierId is not null) q = q.Where(m => m.SupplierId == supplierId); return q.ToListAsync();
    }
    public Task<SupplierMapping?> MappingAsync(int? supplierId, int blankId, string color, string size) => db.SupplierMappings.FirstOrDefaultAsync(x => x.SupplierId == supplierId && x.BlankId == blankId && x.Color == color && x.Size == size);
    public async Task<Variant?> VariantAsync(int id) => await db.Variants.FindAsync(id);
    public Task<Variant?> VariantWithProductAsync(int id) => db.Variants.Include(x => x.Product).FirstOrDefaultAsync(x => x.Id == id);
    public async Task<Supplier?> SupplierAsync(int id) => await db.Suppliers.FindAsync(id);
    public Task<OrderException?> ForProposalAsync(int id) => db.Exceptions.Include(e => e.Proposals).Include(e => e.Order!).ThenInclude(o => o.Lines).Include(e => e.Order!).ThenInclude(o => o.Exceptions).FirstOrDefaultAsync(e => e.Id == id);
    public void AddProposal(Proposal p) => db.Proposals.Add(p);
    public void AddEvidence(ProposalEvidence evidence) => db.ProposalEvidence.Add(evidence);
    public Task<OrderException?> ForAgentAsync(int id) => db.Exceptions.Include(e => e.Order!).ThenInclude(o => o.Lines).Include(e => e.Order!).ThenInclude(o => o.Supplier).Include(e => e.Order!).ThenInclude(o => o.Exceptions).FirstOrDefaultAsync(e => e.Id == id);
    public Task<Dictionary<int, Blank>> BlanksAsync() => db.Blanks.ToDictionaryAsync(b => b.Id); public Task<Dictionary<int, Supplier>> SuppliersAsync() => db.Suppliers.ToDictionaryAsync(s => s.Id);
    public async Task<string?> KnownColorAsync(int? supplierId, int blankId, string color) => SupplierColorEvidence.Unique(
        await db.SupplierMappings.Where(x => x.SupplierId == supplierId && x.BlankId == blankId && x.Color == color && x.SupplierColor != "")
            .OrderBy(x => x.Id).Select(x => x.SupplierColor).ToListAsync());
    public Task<List<SupplierMapping>> MappingsAsync(int supplierId, int blankId) => db.SupplierMappings.Where(x => x.SupplierId == supplierId && x.BlankId == blankId).ToListAsync();
    public Task<int> ProductIdAsync(int variantId) => db.Variants.Where(v => v.Id == variantId).Select(v => v.ProductId).FirstAsync();
    public Task<List<string>> DesignUrlsAsync(int lineId) => db.LineDesigns.Where(d => d.OrderLineId == lineId).Select(d => d.FileUrl).ToListAsync();
    public Task<List<Artwork>> SuitableArtworksAsync(int productId) => db.Artworks.Where(a => a.ProductId == productId && a.Dpi >= 300).OrderByDescending(a => a.IsActive).ThenByDescending(a => a.Version).ToListAsync();
    public Task<List<Proposal>> PendingAsync(int id) => db.Proposals.Where(p => p.ExceptionId == id && p.Decision == ProposalDecision.Pending).ToListAsync(); public void RemoveProposals(List<Proposal> p) => db.Proposals.RemoveRange(p);
    public Task<List<Proposal>> OpenProposalsAsync(int id) => db.Proposals.Where(p => p.ExceptionId == id && (p.Decision == ProposalDecision.Pending || p.Decision == ProposalDecision.AwaitingCustomerConsent)).ToListAsync();
    public Task<List<ConsentRequest>> PendingConsentsAsync(int id) => db.ConsentRequests.Where(c => c.Proposal!.ExceptionId == id && c.Status == ConsentStatus.Pending).ToListAsync();
    public Task<Variant> VariantWithBlankAsync(int id) => db.Variants.Include(v => v.Blank).FirstAsync(v => v.Id == id);
    public Task<Variant?> ChangeOptionAsync(Variant cur, string field, string to) => db.Variants.Include(v => v.Blank).Where(v => v.ProductId == cur.ProductId && v.BlankId == cur.BlankId && v.AgeGroup == cur.AgeGroup && v.Printable).FirstOrDefaultAsync(v => field == "color" ? v.Color == to && v.Size == cur.Size : v.Size == to && v.Color == cur.Color);
    public Task<bool> BlankExistsAsync(int id) => db.Blanks.AnyAsync(x => x.Id == id);
    public async Task<Artwork?> ArtworkAsync(int id) => await db.Artworks.FindAsync(id);
    public Task<bool> MappingExistsAsync(int supplierId, int blankId, string color, string size) => db.SupplierMappings.AnyAsync(m => m.SupplierId == supplierId && m.BlankId == blankId && m.Color == color && m.Size == size);
    public async Task<SupplierMapping?> MappingByIdAsync(int id) => await db.SupplierMappings.FindAsync(id);
    public async Task SaveAsync() => await db.SaveChangesAsync();
    public Task<List<SupplierCatalogItem>> CatalogAsync(int supplierId, int blankId, string color, string size) =>
        db.SupplierCatalogItems.AsNoTracking().Where(c => c.SupplierId == supplierId && c.BlankId == blankId && c.Color == color && c.Size == size)
            .OrderBy(c => c.Id).ToListAsync();
}
