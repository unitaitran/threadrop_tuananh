using System.Security.Claims;
using System.Security.Cryptography;
using Microsoft.Extensions.Configuration;
using Threadrop.Api.Domain;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;

namespace Threadrop.Api.Services;

public class AdminUserService(IUserRepository users, Audit audit, IEmailSender mail, IConfiguration cfg)
{
    public async Task<object> ListAsync(string? role) => (await users.ListStaffAsync(role)).Select(u => new
    {
        u.Id,
        u.Email,
        u.Name,
        role = u.Role,
        u.IsActive,
        pendingInvite = !string.IsNullOrEmpty(u.InviteToken),
        u.InviteAcceptedAt,
        u.CreatedAt,
    }).ToList();

    public async Task<object> CreateAsync(UserIn r, ClaimsPrincipal actor)
    {
        new Validator()
            .Req("email", r.Email)
            .Email("email", r.Email)
            .Must(r.Role != Role.Customer, "role", "Chỉ cấp tài khoản cho nhân sự cửa hàng")
            .Must(string.IsNullOrEmpty(r.Password) || r.Password.Length >= 8, "password", "Mật khẩu ≥ 8 ký tự")
            .ThrowIfInvalid();

        var email = r.Email.Trim().ToLowerInvariant();
        if (await users.FindByEmailAsync(email) is not null) throw AppException.Conflict("Email đã tồn tại");

        var atIdx = email.IndexOf('@');
        var username = atIdx > 0 ? email[..atIdx] : email;
        if (username.Length > 80) username = username[..80];

        var hasPassword = !string.IsNullOrWhiteSpace(r.Password);
        var inviteToken = hasPassword ? null : NewInviteToken();
        var inviteExpires = hasPassword ? (DateTime?)null : DateTime.UtcNow.AddDays(7);

        var user = new User
        {
            Email = email,
            Name = username,
            Role = r.Role,
            IsActive = r.IsActive,
            PasswordHash = hasPassword ? BCrypt.Net.BCrypt.HashPassword(r.Password) : "",
            InviteToken = inviteToken,
            InviteExpiresAt = inviteExpires,
            InviteAcceptedAt = hasPassword ? DateTime.UtcNow : null,
        };
        await users.AddAsync(user);

        var inviteUrl = inviteToken is null ? null : BuildInviteUrl(inviteToken);
        if (inviteUrl is not null) SendInviteEmail(user, inviteUrl);

        audit.Log(actor.Actor(), "User", user.Id, "Mời tài khoản", null, new { user.Email, user.Name, role = user.Role.ToString(), invited = inviteUrl is not null });
        await users.SaveAsync();
        return new { id = user.Id, username = user.Name, inviteUrl };
    }

    public async Task UpdateAsync(int id, UserIn r, ClaimsPrincipal actor)
    {
        new Validator()
            .Must(r.Role != Role.Customer, "role", "Không thể chuyển sang quyền khách hàng")
            .Must(string.IsNullOrEmpty(r.Password) || r.Password.Length >= 8, "password", "Mật khẩu ≥ 8 ký tự")
            .ThrowIfInvalid();
        var user = await users.FindByIdAsync(id) ?? throw AppException.NotFound("User");
        if (user.Id == actor.UserId() && (r.Role != Role.Admin || !r.IsActive)) throw AppException.Conflict("Không tự hạ quyền/khoá chính mình");
        var before = new { user.Name, role = user.Role.ToString(), user.IsActive };
        user.Role = r.Role;
        user.IsActive = r.IsActive;
        if (!string.IsNullOrWhiteSpace(r.Name)) user.Name = r.Name.Trim();
        if (!string.IsNullOrEmpty(r.Password))
        {
            user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(r.Password);
            user.InviteToken = null;
            user.InviteExpiresAt = null;
            user.InviteAcceptedAt ??= DateTime.UtcNow;
        }
        audit.Log(actor.Actor(), "User", user.Id, "Sửa tài khoản", before, new { user.Name, role = user.Role.ToString(), user.IsActive, passwordChanged = !string.IsNullOrEmpty(r.Password) });
        await users.SaveAsync();
    }

    public async Task<object> ResendInviteAsync(int id, ClaimsPrincipal actor)
    {
        var user = await users.FindByIdAsync(id) ?? throw AppException.NotFound("User");
        if (user.Role == Role.Customer) throw AppException.Bad("Không hỗ trợ gửi lời mời cho tài khoản khách");
        user.InviteToken = NewInviteToken();
        user.InviteExpiresAt = DateTime.UtcNow.AddDays(7);
        user.IsActive = true;
        var inviteUrl = BuildInviteUrl(user.InviteToken);
        SendInviteEmail(user, inviteUrl);
        audit.Log(actor.Actor(), "User", user.Id, "Gửi lại email mời", null, new { user.Email, role = user.Role.ToString() });
        await users.SaveAsync();
        return new { inviteUrl };
    }

    private static string NewInviteToken() => Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant();

    private string BuildInviteUrl(string token)
    {
        var origins = (cfg["Cors:Origins"] ?? "http://localhost:5180")
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        var baseUrl = origins.FirstOrDefault() ?? "http://localhost:5180";
        return $"{baseUrl.TrimEnd('/')}/threadropadmin?invite={token}";
    }

    private void SendInviteEmail(User user, string inviteUrl)
    {
        var roleLabel = user.Role switch
        {
            Role.Admin => "Quản trị viên (Admin)",
            Role.Listing => "Listing (Quản lý sản phẩm)",
            Role.Fulfill => "Fulfill (Xử lý đơn & ngoại lệ)",
            Role.Ops => "Vận hành (Ops)",
            _ => user.Role.ToString()
        };
        var subject = "[Threadrop] Lời mời tham gia hệ thống quản trị";
        var body =
            $"Xin chào {user.Name},\n\n" +
            $"Bạn đã được mời tham gia hệ thống vận hành Threadrop với vai trò: {roleLabel}.\n" +
            $"Tên đăng nhập (username): {user.Name}\n" +
            $"Email đăng nhập: {user.Email}\n\n" +
            $"Vui lòng mở liên kết bên dưới để đặt mật khẩu và kích hoạt tài khoản (hiệu lực 7 ngày):\n" +
            $"{inviteUrl}\n";
        mail.Queue(user.Email, subject, body);
    }
}
