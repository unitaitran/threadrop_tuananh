using Threadrop.Api.Domain;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;
namespace Threadrop.Api.Services;
public class SupplierWebhookService(ISupplierWebhookRepository repository, OrderService orders, ExceptionAgent agent)
{
    public async Task<object> HandleAsync(PublicEndpoints.SupplierWebhook w)
    {
        var order = await repository.FindOrderAsync(w.OrderCode) ?? throw AppException.NotFound("Order");
        switch (w.Event)
        {
            case "shipped": await orders.ChangeStatusAsync(order, OrderStatus.Shipped, "webhook:supplier", w.Carrier, w.TrackingNumber); break;
            case "delivered": await orders.ChangeStatusAsync(order, OrderStatus.Delivered, "webhook:supplier"); break;
            case "rejected":
                order.Exceptions.Add(new OrderException { Code = ExceptionCode.SUPPLIER_REJECTED, Source = ExceptionSource.Supplier, Detail = w.Error ?? "Xưởng từ chối", DueAt = DateTime.UtcNow.AddHours(4) });
                await orders.ChangeStatusAsync(order, OrderStatus.Exception, "webhook:supplier", force: true);
                await repository.SaveAsync();
                await agent.RunAsync(order.Exceptions.Last().Id);
                break;
            default: throw AppException.Bad("Unknown event");
        }
        await repository.SaveAsync();
        return new { order.Code, status = order.Status.ToString() };
    }
}
