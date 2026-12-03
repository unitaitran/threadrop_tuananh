using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;
using Threadrop.Api.Services;

namespace Threadrop.Api.Controllers;

[ApiController]
[Route("api/products")]
[Tags("Storefront")]
[EnableRateLimiting(RateLimitPolicies.PublicRead)]
public class ProductsController(ProductService service, CatalogReadService catalog) : ControllerBase
{
    [HttpGet("/api/catalog")]
    public async Task<IActionResult> Catalog() => Ok(await catalog.ReadAsync());
    [HttpGet]
    public async Task<IActionResult> Search(string? collection, string? type, string? color, string? size, string? age, string? aesthetic, string? q, string? sort, bool? isNew) =>
        Ok(await service.SearchAsync(new ProductFilter(collection, type, color, size, age, aesthetic, q, isNew), sort));
    [HttpGet("{slug}")]
    public async Task<IActionResult> Get(string slug) => Ok(await service.GetAsync(slug));
}
