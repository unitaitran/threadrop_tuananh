using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public class CustomerOrderService(ICustomerOrderRepository repository)
{
    public async Task<object> ListAsync(int? customerId, string? email) => (await repository.ListAsync(customerId, email))
        .Select(o => new { o.Code, o.Email, status = o.Status.ToString(), o.Total, o.PlacedAt, items = o.Lines.Sum(l => l.Qty), o.TrackingNumber }).ToList();
}
