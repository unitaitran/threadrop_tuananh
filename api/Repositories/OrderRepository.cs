using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public interface IOrderRepository
{
    Task<Dictionary<int, Variant>> CheckoutVariantsAsync(List<int> ids); void AddOrder(Order order); void AddEvent(AnalyticsEvent item); Task<List<string>> CodesAsync();
    Task LoadLinesAsync(Order order); Task LoadExceptionsAsync(Order order); Task<Supplier?> SupplierAsync(int id); Task<Blank?> BlankAsync(int id);
    Task<List<SupplierMapping>> MappingsAsync(int? supplierId, int blankId); Task<SupplierMapping?> MappingAsync(int? supplierId, int blankId, string color, string size);
    Task<List<OrderLineDesign>> DesignsAsync(int lineId); Task<List<Supplier>> ActiveSuppliersAsync(); Task<Proposal?> ProposalForApprovalAsync(int id); Task<Proposal?> ProposalAsync(int id);
    Task<OrderException?> ExceptionAsync(int id); Task<Artwork?> ActiveArtworkAsync(int productId); Task<OrderLineDesign?> DesignAsync(int lineId, string placement);
    void AddDesign(OrderLineDesign design); void RemoveDesign(OrderLineDesign design); Task<List<Proposal>> PendingProposalsAsync(int exceptionId);
    Task<Variant> VariantWithBlankAsync(int id); void AddMapping(SupplierMapping mapping); Task<SupplierMapping?> MappingByIdAsync(int id); Task<List<SupplierMapping>> UnmappedColorsAsync(SupplierMapping mapping);
    Task<Artwork?> ArtworkAsync(int id); Task<List<Artwork>> ArtworksAsync(int productId); Task<Conversation?> ConversationAsync(int id); Task<Conversation?> LatestConversationAsync(int orderId);
    void AddMessage(ChatMessage message); Task<Dictionary<string, string>> DesignUrlsAsync(int lineId); Task SaveAsync();
    Task<Proposal?> ProposalWithConsentAsync(int id); void AddConsent(ConsentRequest request); Task<ConsentRequest?> ConsentByTokenAsync(string token);
    Task<List<Proposal>> SiblingPendingProposalsAsync(int exceptionId, int excludeId); Task<List<ConsentRequest>> PendingConsentsForExceptionAsync(int exceptionId, int? excludeProposalId = null); Task<List<ConsentRequest>> PendingConsentsForProposalAsync(int proposalId);
}
public class OrderRepository(AppDb db) : IOrderRepository
{
    public Task<Dictionary<int, Variant>> CheckoutVariantsAsync(List<int> ids) => db.Variants.Include(x => x.Blank).Include(x => x.Supplier).Where(x => ids.Contains(x.Id)).ToDictionaryAsync(x => x.Id);
    public void AddOrder(Order o) => db.Orders.Add(o); public void AddEvent(AnalyticsEvent e) => db.Events.Add(e);
    public Task<List<string>> CodesAsync() => db.Orders.Select(x => x.Code).ToListAsync();
    public Task LoadLinesAsync(Order o) => db.Entry(o).Collection(x => x.Lines).LoadAsync(); public Task LoadExceptionsAsync(Order o) => db.Entry(o).Collection(x => x.Exceptions).LoadAsync();
    public async Task<Supplier?> SupplierAsync(int id) => await db.Suppliers.FindAsync(id); public async Task<Blank?> BlankAsync(int id) => await db.Blanks.FindAsync(id);
    public Task<List<SupplierMapping>> MappingsAsync(int? supplierId, int blankId) => db.SupplierMappings.Where(m => m.SupplierId == supplierId && m.BlankId == blankId).ToListAsync();
    public Task<SupplierMapping?> MappingAsync(int? supplierId, int blankId, string color, string size) => db.SupplierMappings.FirstOrDefaultAsync(x => x.SupplierId == supplierId && x.BlankId == blankId && x.Color == color && x.Size == size);
    public Task<List<OrderLineDesign>> DesignsAsync(int lineId) => db.LineDesigns.Where(d => d.OrderLineId == lineId).ToListAsync();
    public Task<List<Supplier>> ActiveSuppliersAsync() => db.Suppliers.Where(s => s.IsActive).OrderBy(s => s.Id).ToListAsync();
    public Task<Proposal?> ProposalForApprovalAsync(int id) => db.Proposals.Include(x => x.Exception!).ThenInclude(e => e.Order!).ThenInclude(o => o.Lines).Include(x => x.Exception!).ThenInclude(e => e.Order!).ThenInclude(o => o.Exceptions).Include(x => x.ConsentRequests).FirstOrDefaultAsync(x => x.Id == id);
    public async Task<Proposal?> ProposalAsync(int id) => await db.Proposals.FindAsync(id);
    public Task<OrderException?> ExceptionAsync(int id) => db.Exceptions.Include(e => e.Order!).ThenInclude(o => o.Lines).FirstOrDefaultAsync(e => e.Id == id);
    public Task<Artwork?> ActiveArtworkAsync(int productId) => db.Artworks.Where(a => a.ProductId == productId && a.IsActive).OrderByDescending(a => a.Version).FirstOrDefaultAsync();
    public Task<OrderLineDesign?> DesignAsync(int lineId, string placement) => db.LineDesigns.FirstOrDefaultAsync(x => x.OrderLineId == lineId && x.Placement == placement);
    public void AddDesign(OrderLineDesign d) => db.LineDesigns.Add(d); public void RemoveDesign(OrderLineDesign d) => db.LineDesigns.Remove(d);
    public Task<List<Proposal>> PendingProposalsAsync(int id) => db.Proposals.Where(p => p.ExceptionId == id && (p.Decision == ProposalDecision.Pending || p.Decision == ProposalDecision.AwaitingCustomerConsent)).ToListAsync();
    public Task<Variant> VariantWithBlankAsync(int id) => db.Variants.Include(x => x.Blank).FirstAsync(x => x.Id == id);
    public void AddMapping(SupplierMapping m) => db.SupplierMappings.Add(m); public async Task<SupplierMapping?> MappingByIdAsync(int id) => await db.SupplierMappings.FindAsync(id);
    public Task<List<SupplierMapping>> UnmappedColorsAsync(SupplierMapping m) => db.SupplierMappings.Where(x => x.SupplierId == m.SupplierId && x.BlankId == m.BlankId && x.Color == m.Color && x.SupplierColor == "").ToListAsync();
    public async Task<Artwork?> ArtworkAsync(int id) => await db.Artworks.FindAsync(id); public Task<List<Artwork>> ArtworksAsync(int id) => db.Artworks.Where(x => x.ProductId == id).ToListAsync();
    public async Task<Conversation?> ConversationAsync(int id) => await db.Conversations.FindAsync(id);
    public Task<Conversation?> LatestConversationAsync(int orderId) => db.Conversations.Where(c => c.OrderId == orderId).OrderByDescending(c => c.LastMessageAt).FirstOrDefaultAsync();
    public void AddMessage(ChatMessage m) => db.ChatMessages.Add(m); public Task<Dictionary<string, string>> DesignUrlsAsync(int id) => db.LineDesigns.Where(d => d.OrderLineId == id).ToDictionaryAsync(d => d.Placement, d => d.FileUrl);
    public async Task SaveAsync() => await db.SaveChangesAsync();
    public Task<Proposal?> ProposalWithConsentAsync(int id) => db.Proposals.Include(x => x.Exception!).ThenInclude(e => e.Order).Include(x => x.ConsentRequests).FirstOrDefaultAsync(x => x.Id == id);
    public void AddConsent(ConsentRequest request) => db.ConsentRequests.Add(request);
    public Task<ConsentRequest?> ConsentByTokenAsync(string token) => db.ConsentRequests.Include(x => x.Proposal!).ThenInclude(p => p.Exception!).ThenInclude(e => e.Order).FirstOrDefaultAsync(x => x.Token == token);
    public Task<List<Proposal>> SiblingPendingProposalsAsync(int exceptionId, int excludeId) => db.Proposals.Where(x => x.ExceptionId == exceptionId && x.Id != excludeId && (x.Decision == ProposalDecision.Pending || x.Decision == ProposalDecision.AwaitingCustomerConsent)).ToListAsync();
    public Task<List<ConsentRequest>> PendingConsentsForExceptionAsync(int exceptionId, int? excludeProposalId = null) => db.ConsentRequests.Where(c => c.Proposal!.ExceptionId == exceptionId && c.Status == ConsentStatus.Pending && (!excludeProposalId.HasValue || c.ProposalId != excludeProposalId.Value)).ToListAsync();
    public Task<List<ConsentRequest>> PendingConsentsForProposalAsync(int proposalId) => db.ConsentRequests.Where(c => c.ProposalId == proposalId && c.Status == ConsentStatus.Pending).ToListAsync();
}
