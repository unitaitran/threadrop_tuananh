using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
using Threadrop.Api.Infrastructure;

namespace Threadrop.Api.Endpoints;

public record BannerIn(string? Title, string? Text, string? Tag, string? Kicker, string? ImageUrl, string? MobileImageUrl, string? CtaText, string? CtaLink, bool IsActive, DateTime? StartsAt, DateTime? EndsAt);
public record CollectionIn(string Name, string? Slug, string? Description, string? ImageUrl, bool IsVisible, bool ShowOnHome, List<int>? ProductIds, string? Story = null, string? AccentColor = null, DateTime? DropDate = null);
public record ReorderIn(List<int> Ids);

