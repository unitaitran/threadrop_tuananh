using Threadrop.Api.Domain;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public class DiscountService(IDiscountRepository repo)
{
    public Task<List<DiscountCode>> ListAsync() => repo.ListAsync();
    public async Task<DiscountCode> CreateAsync(DiscountIn r)
    {
        Validate(r); var code = r.Code.Trim().ToUpperInvariant();
        if (await repo.CodeExistsAsync(code)) throw AppException.Conflict("Mã đã tồn tại");
        var d = new DiscountCode { Code = code, PercentOff = r.PercentOff, AmountOff = r.AmountOff, MinSubtotal = r.MinSubtotal, IsActive = r.IsActive };
        repo.Add(d); await repo.SaveAsync(); return d;
    }
    public async Task<DiscountCode> UpdateAsync(int id, DiscountIn r)
    {
        Validate(r); var d = await repo.FindAsync(id) ?? throw AppException.NotFound("Discount");
        d.Code = r.Code.Trim().ToUpperInvariant(); d.PercentOff = r.PercentOff; d.AmountOff = r.AmountOff; d.MinSubtotal = r.MinSubtotal; d.IsActive = r.IsActive;
        await repo.SaveAsync(); return d;
    }
    public async Task DeleteAsync(int id) { var d = await repo.FindAsync(id) ?? throw AppException.NotFound("Discount"); repo.Remove(d); await repo.SaveAsync(); }
    private static void Validate(DiscountIn r) => new Validator().Req("code", r.Code).Max("code", r.Code, 30).Range("percentOff", r.PercentOff, 0, 100)
        .Range("amountOff", r.AmountOff, 0, 1000).Range("minSubtotal", r.MinSubtotal, 0, 10000).Must(r.PercentOff > 0 || r.AmountOff > 0, "percentOff", "Nhập % hoặc số tiền giảm").ThrowIfInvalid();
}
