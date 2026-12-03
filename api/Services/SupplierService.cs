using System.Security.Claims;
using Threadrop.Api.Domain;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public class SupplierService(ISupplierRepository repo, Audit audit)
{
    public async Task<object> ListAsync()
    {
        var suppliers = await repo.ListAsync(); var counts = await repo.CountsAsync();
        return suppliers.Select(s => new { s.Id, s.Code, s.Name, s.Integration, s.ProductionDays, s.IsActive,
            mappings = counts.FirstOrDefault(m => m.SupplierId == s.Id)?.Count ?? 0, outOfStock = counts.FirstOrDefault(m => m.SupplierId == s.Id)?.OutOfStock ?? 0 });
    }
    public async Task<Supplier> CreateAsync(SupplierIn r)
    {
        Validate(r); if (await repo.CodeExistsAsync(r.Code.Trim())) throw AppException.Conflict("Mã xưởng đã tồn tại");
        var s = new Supplier { Code = r.Code.Trim(), Name = r.Name.Trim(), Integration = r.Integration, ProductionDays = r.ProductionDays, IsActive = r.IsActive };
        repo.Add(s); await repo.SaveAsync(); return s;
    }
    public async Task<Supplier> UpdateAsync(int id, SupplierIn r, ClaimsPrincipal user)
    {
        Validate(r); var s = await repo.FindAsync(id) ?? throw AppException.NotFound("Supplier"); var before = Json.Ser(s);
        s.Code = r.Code.Trim(); s.Name = r.Name.Trim(); s.Integration = r.Integration; s.ProductionDays = r.ProductionDays; s.IsActive = r.IsActive;
        audit.Log(user.Actor(), "Supplier", id, "Sửa xưởng", before, Json.Ser(s)); await repo.SaveAsync(); return s;
    }
    private static void Validate(SupplierIn r) => new Validator().Req("code", r.Code).Max("code", r.Code, 20).Req("name", r.Name).Max("name", r.Name, 80)
        .Must(r.Integration is "Api" or "File", "integration", "Api hoặc File").Must(r.ProductionDays is >= 1 and <= 30, "productionDays", "1–30 ngày").ThrowIfInvalid();
}
