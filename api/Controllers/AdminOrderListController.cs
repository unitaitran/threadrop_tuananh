using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;
using Threadrop.Api.Services;
namespace Threadrop.Api.Controllers;
[ApiController, Route("api/admin/orders"), Tags("Admin · Orders"), Authorize(Policy = Policies.Fulfillment)]
public class AdminOrderListController(AdminOrderListService service) : ControllerBase
{
    [HttpGet] public async Task<IActionResult> List(string? status, int? supplierId, string? exceptionCode, DateTime? from, DateTime? to, string? q, string? sort, int page = 1, int pageSize = 20) => Ok(await service.ListAsync(new OrderSearch(status, supplierId, exceptionCode, from, to, q), sort, page, pageSize));
    [HttpGet("export.csv")] public async Task<IActionResult> Export(string? status, int? supplierId, string? exceptionCode, DateTime? from, DateTime? to, string? q) => File(await service.ExportAsync(new OrderSearch(status, supplierId, exceptionCode, from, to, q)), "text/csv", $"orders-{DateTime.UtcNow:yyyyMMdd-HHmm}.csv");
}
