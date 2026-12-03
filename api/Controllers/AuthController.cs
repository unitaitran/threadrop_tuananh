using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Services;

namespace Threadrop.Api.Controllers;

[ApiController]
[Route("api/auth")]
[Tags("Auth")]
public class AuthController(AuthService auth) : ControllerBase
{
    [HttpPost("login"), EnableRateLimiting(RateLimitPolicies.OrderLookup)]
    public async Task<IActionResult> Login(LoginIn request) => Ok(await auth.LoginAsync(request));

    [HttpPost("register"), EnableRateLimiting(RateLimitPolicies.OrderLookup)]
    public async Task<IActionResult> Register(RegisterIn request) => Ok(await auth.RegisterAsync(request));

    [HttpGet("invite"), EnableRateLimiting(RateLimitPolicies.OrderLookup)]
    public async Task<IActionResult> InviteInfo([FromQuery] string token) => Ok(await auth.InviteInfoAsync(token));

    [HttpPost("accept-invite"), EnableRateLimiting(RateLimitPolicies.OrderLookup)]
    public async Task<IActionResult> AcceptInvite(InviteAcceptIn request) => Ok(await auth.AcceptInviteAsync(request));

    [Authorize]
    [HttpGet("me")]
    public async Task<IActionResult> Me()
    {
        var id = User.UserId();
        var user = id.HasValue ? await auth.GetUserAsync(id.Value) : null;
        return user is null ? Unauthorized() : Ok(user);
    }
}
