using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;

namespace Threadrop.Api.Controllers;

[ApiController]
[Route("api/admin")]
[Tags("Admin · Storefront")]
[Authorize(Policy = Policies.Staff)]
public class AdminContentController(AdminContentService service) : ControllerBase
{
    [HttpGet("banners")]
    public async Task<IActionResult> Banners() => Ok(await service.BannersAsync());
    [HttpPost("banners"), Authorize(Policy = Policies.OpsOrAdmin)]
    public async Task<IActionResult> CreateBanner(BannerIn r) => Ok(await service.CreateBannerAsync(r, User));
    [HttpPut("banners/{id:int}"), Authorize(Policy = Policies.OpsOrAdmin)]
    public async Task<IActionResult> UpdateBanner(int id, BannerIn r) => Ok(await service.UpdateBannerAsync(id, r, User));
    [HttpDelete("banners/{id:int}"), Authorize(Policy = Policies.OpsOrAdmin)]
    public async Task<IActionResult> DeleteBanner(int id) { await service.DeleteBannerAsync(id, User); return NoContent(); }
    [HttpPost("banners/reorder"), Authorize(Policy = Policies.OpsOrAdmin)]
    public async Task<IActionResult> ReorderBanners(ReorderIn r) { await service.ReorderBannersAsync(r); return NoContent(); }
    [HttpGet("collections")]
    public async Task<IActionResult> Collections() => Ok(await service.CollectionsAsync());
    [HttpPost("collections"), Authorize(Policy = Policies.OpsOrAdmin)]
    public async Task<IActionResult> CreateCollection(CollectionIn r) => Ok(new { id = await service.CreateCollectionAsync(r, User) });
    [HttpPut("collections/{id:int}"), Authorize(Policy = Policies.OpsOrAdmin)]
    public async Task<IActionResult> UpdateCollection(int id, CollectionIn r) => Ok(new { id = await service.UpdateCollectionAsync(id, r, User) });
    [HttpDelete("collections/{id:int}"), Authorize(Policy = Policies.OpsOrAdmin)]
    public async Task<IActionResult> DeleteCollection(int id) { await service.DeleteCollectionAsync(id, User); return NoContent(); }
    [HttpPost("collections/reorder"), Authorize(Policy = Policies.OpsOrAdmin)]
    public async Task<IActionResult> ReorderCollections(ReorderIn r) { await service.ReorderCollectionsAsync(r); return NoContent(); }
}
