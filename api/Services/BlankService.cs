using System.Security.Claims;
using Threadrop.Api.Domain;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public class BlankService(IBlankRepository repo, Audit audit)
{
    public Task<List<Blank>> ListAsync() => repo.ListAsync();
    public async Task<Blank> CreateAsync(BlankIn r, ClaimsPrincipal user)
    {
        var b = new Blank(); await ApplyAsync(b, r); repo.Add(b); await repo.SaveAsync();
        audit.Log(user.Actor(), "Blank", b.Id, "Tạo phôi", null, b.Code); await repo.SaveAsync(); return b;
    }
    public async Task<Blank> UpdateAsync(int id, BlankIn r, ClaimsPrincipal user)
    {
        var b = await repo.FindAsync(id) ?? throw AppException.NotFound("Blank"); var before = Json.Ser(b); await ApplyAsync(b, r);
        audit.Log(user.Actor(), "Blank", b.Id, "Sửa phôi", before, Json.Ser(b)); await repo.SaveAsync(); return b;
    }
    public async Task DeleteAsync(int id)
    {
        if (await repo.IsUsedAsync(id)) throw AppException.Conflict("Phôi đang được dùng bởi sản phẩm");
        var b = await repo.FindAsync(id) ?? throw AppException.NotFound("Blank"); await repo.RemoveMappingsAsync(id); repo.Remove(b); await repo.SaveAsync();
    }
    private async Task ApplyAsync(Blank b, BlankIn r)
    {
        var v = new Validator().Req("code", r.Code).Max("code", r.Code, 30).Req("name", r.Name).Max("name", r.Name, 120)
            .Must(new[] { "Tee", "Hoodie", "Crew" }.Contains(r.Kind), "kind", "Tee / Hoodie / Crew");
        try { if (!string.IsNullOrWhiteSpace(r.SizeChartJson)) using (System.Text.Json.JsonDocument.Parse(r.SizeChartJson)) { } }
        catch { v.Add("sizeChartJson", "Bảng size không hợp lệ"); }
        v.ThrowIfInvalid();
        if (await repo.CodeExistsAsync(r.Code.Trim(), b.Id)) throw AppException.Conflict("Mã phôi đã tồn tại");
        b.Code = r.Code.Trim(); b.Name = r.Name.Trim(); b.Kind = r.Kind; b.Weight = r.Weight?.Trim() ?? ""; b.Material = r.Material?.Trim() ?? "";
        b.FitNote = r.FitNote?.Trim() ?? ""; b.SizeChartJson = string.IsNullOrWhiteSpace(r.SizeChartJson) ? "{}" : r.SizeChartJson; b.Equivalents = r.Equivalents?.Trim() ?? "";
    }
}
