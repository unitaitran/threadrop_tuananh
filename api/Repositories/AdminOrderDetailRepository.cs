using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
namespace Threadrop.Api.Repositories;
public interface IAdminOrderDetailRepository
{
    Task<Order?> FindAsync(int id); Task<List<AuditLog>> AuditAsync(int id); Task<List<EmailLog>> EmailsAsync(int id);
    Task<Conversation?> ConversationAsync(int id); Task<Variant> VariantAsync(int id); Task<List<Variant>> OptionsAsync(int productId);
    Task<SupplierMapping?> MappingAsync(int? supplierId, int blankId, string color, string size); Task<List<OrderLineDesign>> DesignsAsync(int lineId);
}
public class AdminOrderDetailRepository(AppDb db) : IAdminOrderDetailRepository
{
    public Task<Order?> FindAsync(int id) => db.Orders.Include(x => x.Lines).Include(x => x.Supplier).Include(x => x.Exceptions).ThenInclude(e => e.Proposals).FirstOrDefaultAsync(x => x.Id == id);
    public Task<List<AuditLog>> AuditAsync(int id) => db.AuditLogs.Where(a => a.Entity == "Order" && a.EntityId == id.ToString()).OrderByDescending(a => a.At).ToListAsync();
    public Task<List<EmailLog>> EmailsAsync(int id) => db.EmailLogs.Where(e => e.OrderId == id).OrderByDescending(e => e.SentAt).ToListAsync();
    public Task<Conversation?> ConversationAsync(int id) => db.Conversations.FirstOrDefaultAsync(c => c.OrderId == id);
    public Task<Variant> VariantAsync(int id) => db.Variants.Include(v => v.Blank).Include(v => v.Product!).ThenInclude(p => p.Images).FirstAsync(x => x.Id == id);
    public Task<List<Variant>> OptionsAsync(int productId) => db.Variants.Where(x => x.ProductId == productId && x.Printable).OrderBy(x => x.Id).ToListAsync();
    public Task<SupplierMapping?> MappingAsync(int? supplierId, int blankId, string color, string size) => db.SupplierMappings.FirstOrDefaultAsync(x => x.SupplierId == supplierId && x.BlankId == blankId && x.Color == color && x.Size == size);
    public Task<List<OrderLineDesign>> DesignsAsync(int lineId) => db.LineDesigns.Where(d => d.OrderLineId == lineId).ToListAsync();
}
