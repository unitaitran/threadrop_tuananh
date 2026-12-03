using Threadrop.Api.Domain;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;

namespace Threadrop.Api.Services;

public class AuthService(IUserRepository users, JwtService jwt, Audit audit)
{
    public async Task<object> LoginAsync(LoginIn request)
    {
        new Validator().Req("email", request.Email).Req("password", request.Password).ThrowIfInvalid();
        var user = await users.FindByEmailAsync(request.Email.Trim().ToLowerInvariant());
        if (user is null || !user.IsActive)
            throw new AppException(401, "Email hoặc mật khẩu không đúng");
        if (user.Role == Role.Customer)
            throw new AppException(403, "Chỉ tài khoản nhân sự cửa hàng mới được phép đăng nhập");
        if (string.IsNullOrWhiteSpace(user.PasswordHash))
            throw new AppException(403, "Tài khoản chưa đặt mật khẩu. Vui lòng mở link trong email mời để kích hoạt.");
        if (!BCrypt.Net.BCrypt.Verify(request.Password, user.PasswordHash))
            throw new AppException(401, "Email hoặc mật khẩu không đúng");
        return new { token = jwt.Issue(user), user = Dto.User(user) };
    }

    public Task<object> RegisterAsync(RegisterIn _) =>
        throw new AppException(403, "Đăng ký tài khoản khách hàng đã được tắt. Vui lòng liên hệ quản trị viên để được mời.");

    public async Task<object> InviteInfoAsync(string token)
    {
        if (string.IsNullOrWhiteSpace(token)) throw AppException.Bad("Thiếu mã lời mời");
        var user = await users.FindByInviteTokenAsync(token.Trim())
            ?? throw AppException.NotFound("Lời mời không tồn tại hoặc đã được sử dụng");
        if (!user.IsActive || user.Role == Role.Customer)
            throw new AppException(403, "Tài khoản không khả dụng");
        if (user.InviteExpiresAt is null || user.InviteExpiresAt < DateTime.UtcNow)
            throw AppException.Bad("Lời mời đã hết hạn. Vui lòng yêu cầu quản trị viên gửi lại.");
        return new { email = user.Email, username = user.Name, role = user.Role };
    }

    public async Task<object> AcceptInviteAsync(InviteAcceptIn request)
    {
        new Validator()
            .Req("token", request.Token)
            .Must((request.Password ?? "").Length >= 8, "password", "Mật khẩu ≥ 8 ký tự")
            .ThrowIfInvalid();
        var user = await users.FindByInviteTokenAsync(request.Token.Trim())
            ?? throw AppException.NotFound("Lời mời không tồn tại hoặc đã được sử dụng");
        if (!user.IsActive || user.Role == Role.Customer)
            throw new AppException(403, "Tài khoản không khả dụng");
        if (user.InviteExpiresAt is null || user.InviteExpiresAt < DateTime.UtcNow)
            throw AppException.Bad("Lời mời đã hết hạn. Vui lòng yêu cầu quản trị viên gửi lại.");
        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password);
        user.InviteToken = null;
        user.InviteExpiresAt = null;
        user.InviteAcceptedAt = DateTime.UtcNow;
        audit.Log(user.Email, "User", user.Id, "Kích hoạt tài khoản qua email mời");
        await users.SaveAsync();
        return new { token = jwt.Issue(user), user = Dto.User(user) };
    }

    public async Task<object?> GetUserAsync(int id)
    {
        var user = await users.FindByIdAsync(id);
        return user is null || user.Role == Role.Customer ? null : Dto.User(user);
    }
}
