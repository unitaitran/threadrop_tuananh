using System.Net;
using MailKit.Net.Smtp;
using MailKit.Security;
using Microsoft.EntityFrameworkCore;
using MimeKit;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;

namespace Threadrop.Api.Infrastructure;

public sealed class EmailDeliveryWorker(IServiceScopeFactory scopes, IConfiguration config, ILogger<EmailDeliveryWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var smtp = config.GetSection("Smtp").Get<SmtpOptions>();
        if (smtp is null || string.IsNullOrWhiteSpace(smtp.Host)) return;

        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(5));
        do
        {
            try
            {
                using var scope = scopes.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDb>();
                var now = DateTime.UtcNow;
                var batch = await db.EmailLogs.AsNoTracking().Where(x => x.NextAttemptAt <= now)
                    .OrderBy(x => x.Id).Take(20).ToListAsync(stoppingToken);
                foreach (var email in batch)
                    await DeliverAsync(db, smtp, email, stoppingToken);
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                log.LogError(ex, "Unable to process the email queue");
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    private async Task DeliverAsync(AppDb db, SmtpOptions smtp, EmailLog email, CancellationToken ct)
    {
        var leaseUntil = DateTime.UtcNow.AddMinutes(2);
        var claimed = await db.EmailLogs
            .Where(x => x.Id == email.Id && x.NextAttemptAt == email.NextAttemptAt)
            .ExecuteUpdateAsync(set => set.SetProperty(x => x.NextAttemptAt, leaseUntil), ct);
        if (claimed == 0) return;

        var attempts = email.DeliveryAttempts + 1;
        var sent = false;
        string? failure = null;
        var phase = "prepare";
        try
        {
            using var message = CreateMessage(email, smtp);
            using var client = new SmtpClient();
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(25));
            var security = !smtp.EnableSsl ? SecureSocketOptions.None
                : smtp.Port == 465 ? SecureSocketOptions.SslOnConnect : SecureSocketOptions.StartTls;
            phase = "connect";
            await client.ConnectAsync(smtp.Host, smtp.Port, security, timeout.Token);
            if (!string.IsNullOrWhiteSpace(smtp.Username))
            {
                phase = "authenticate";
                await client.AuthenticateAsync(smtp.Username, SmtpPassword(smtp), timeout.Token);
            }
            phase = "send";
            var result = await client.SendAsync(FormatOptions.Default, new SmtpSendRequest(message), timeout.Token);
            if (result.RejectedRecipients.Count > 0 || result.AcceptedRecipients.Count == 0)
                throw new InvalidOperationException("SMTP did not accept the recipient");
            sent = true;
            try { await client.DisconnectAsync(true, timeout.Token); }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                log.LogDebug(ex, "SMTP disconnect failed after email {EmailId} was accepted", email.Id);
            }
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            failure = $"{phase}: {ex.GetType().Name}: {ex.Message}";
            if (failure.Length > 500) failure = failure[..500];
            log.LogWarning(ex, "Email {EmailId} failed on attempt {Attempt} during {Phase}", email.Id, attempts, phase);
        }

        var now = DateTime.UtcNow;
        DateTime? next = sent || attempts >= 6 ? null : now.AddMinutes(Math.Pow(2, attempts));
        await db.EmailLogs.Where(x => x.Id == email.Id && x.NextAttemptAt == leaseUntil)
            .ExecuteUpdateAsync(set => set
                .SetProperty(x => x.DeliveryAttempts, attempts)
                .SetProperty(x => x.NextAttemptAt, next)
                .SetProperty(x => x.DeliveredAt, x => sent ? now : x.DeliveredAt)
                .SetProperty(x => x.LastDeliveryError, sent ? null : failure), ct);
    }

    internal static string SmtpPassword(SmtpOptions smtp) =>
        smtp.Host.Equals("smtp.gmail.com", StringComparison.OrdinalIgnoreCase)
            ? new string(smtp.Password.Where(c => !char.IsWhiteSpace(c)).ToArray())
            : smtp.Password;

    internal static MimeMessage CreateMessage(EmailLog email, SmtpOptions smtp)
    {
        var subject = WebUtility.HtmlEncode(email.Subject);
        var lines = email.Body.ReplaceLineEndings("\n").TrimEnd().Split('\n');
        var action = "";
        if (TryWebLink(lines[^1], out var destination))
        {
            var label = destination.AbsolutePath switch
            {
                "/track" when destination.Query.Contains("token=", StringComparison.OrdinalIgnoreCase) => "Review & confirm update",
                "/track" => "Track your order",
                "/ops/inbox" => "Open staff inbox",
                "/threadropadmin" => "Open Threadrop admin",
                "/" when destination.Query.Contains("chat=1", StringComparison.OrdinalIgnoreCase) => "Open your chat",
                _ => "Open Threadrop",
            };
            action = $"""<p style="margin:24px 0 0"><a href="{WebUtility.HtmlEncode(destination.AbsoluteUri)}" style="display:inline-block;background:#121212;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:13px 20px">{label}</a></p>""";
            lines = lines[..^1];
        }
        var body = string.Join("<br>", lines.Select(line =>
        {
            var escaped = WebUtility.HtmlEncode(line);
            return TryWebLink(line, out var link)
                ? $"""<a style="color:#145d4b;font-weight:bold" href="{WebUtility.HtmlEncode(link.AbsoluteUri)}">{escaped}</a>"""
                : escaped;
        }));
        var html = $$"""
            <!doctype html>
            <html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
            <body style="margin:0;background:#f1f1ed;color:#141414;font-family:Arial,sans-serif">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f1ed">
            <tr><td align="center" style="padding:28px 12px">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff">
            <tr><td style="background:#121212;color:#ffffff;padding:24px 28px;font-size:25px;font-weight:900;letter-spacing:1px">THREADROP</td></tr>
            <tr><td style="border-top:5px solid #84dfc4;padding:30px 28px">
            <h1 style="font-size:27px;line-height:1.2;margin:0 0 20px">{{subject}}</h1>
            <p style="font-size:16px;line-height:1.65;margin:0;overflow-wrap:anywhere">{{body}}</p>
            {{action}}
            </td></tr>
            <tr><td style="padding:18px 28px;border-top:1px solid #e5e5e1;font-size:13px;color:#545454">Threadrop &middot; Order and support notifications</td></tr>
            </table></td></tr></table></body></html>
            """;
        var message = new MimeMessage();
        message.From.Add(new MailboxAddress("Threadrop", string.IsNullOrWhiteSpace(smtp.From) ? smtp.Username : smtp.From));
        message.To.Add(MailboxAddress.Parse(email.To));
        message.Subject = email.Subject;
        message.Body = new BodyBuilder { TextBody = email.Body, HtmlBody = html }.ToMessageBody();
        return message;
    }

    private static bool TryWebLink(string line, [System.Diagnostics.CodeAnalysis.NotNullWhen(true)] out Uri? link) =>
        Uri.TryCreate(line, UriKind.Absolute, out link) && link.Scheme is "https" or "http";
}
