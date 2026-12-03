using System.Globalization;
using Microsoft.AspNetCore.WebUtilities;
using Threadrop.Api.Domain;
using Threadrop.Api.Infrastructure;

namespace Threadrop.Api.Services;

public sealed class ShopNotifications(IEmailSender email, IConfiguration config)
{
    private string SiteUrl => (config["Notifications:StorefrontUrl"]
        ?? config["Cors:Origins"]?.Split(',')[0].Trim()
        ?? "http://localhost:5180").TrimEnd('/');

    private static string Usd(decimal amount) => amount.ToString("C", CultureInfo.GetCultureInfo("en-US"));

    public void OrderConfirmed(Order order, string arrival)
    {
        var items = string.Join("\n", order.Lines.Select(line =>
            $"{line.Qty} × {line.ProductName} · {line.Color} / {line.Size} · {Usd(line.UnitPrice * line.Qty)}"));
        OrderEmail(order, $"Order {order.Code} confirmed",
            $"Hi {order.FirstName},\n\nThanks for shopping with Threadrop. We received your order and will check it before printing.\n\n" +
            $"{items}\n\nTotal paid: {Usd(order.Total)}\nEstimated delivery: {arrival}\n\n" +
            "You have two hours from checkout to request a change or cancellation on the order tracking page.");
    }

    public void OrderUpdated(Order order, string? customerMessage = null) =>
        OrderEmail(order, $"Order {order.Code} updated", string.IsNullOrWhiteSpace(customerMessage)
            ? $"Hi {order.FirstName},\n\nWe’ve updated your order. You’ll find the latest details on the order tracking page."
            : customerMessage);

    public void StatusChanged(Order order)
    {
        var (label, description) = order.Status switch
        {
            OrderStatus.Paid => ("payment received", "We received your payment."),
            OrderStatus.NeedReview => ("in review", "We’re reviewing the details before sending your order to print."),
            OrderStatus.Exception => ("under review", "Our team is checking a detail on your order. We’ll contact you if we need anything."),
            OrderStatus.Pending => ("queued for print", "Your order has passed review and is queued for printing."),
            OrderStatus.SentToSupplier => ("sent to print", "Your order is with our print team. We’ll email you when it ships."),
            OrderStatus.Shipped => ("shipped", $"Your order is on its way.\n\nCarrier: {order.Carrier}\nTracking number: {order.TrackingNumber}"),
            OrderStatus.Delivered => ("delivered", "Your order has been marked as delivered. Thanks for shopping with Threadrop."),
            OrderStatus.Cancelled => ("cancelled", "Your order was cancelled. We’ll email you when any refund is processed."),
            OrderStatus.Refunded => ("refunded", $"We issued a refund of {Usd(order.Total)} for your order."),
            _ => throw new ArgumentOutOfRangeException(nameof(order)),
        };
        if (order.Status == OrderStatus.Shipped && Uri.TryCreate(order.TrackingUrl, UriKind.Absolute, out var url)
            && url.Scheme is "https" or "http")
            description += $"\n\nCarrier tracking:\n{url.AbsoluteUri}";
        OrderEmail(order, $"Order {order.Code} {label}", $"Hi {order.FirstName},\n\n{description}");
    }

    public void ChangeRequested(Order order) =>
        OrderEmail(order, $"Request received for order {order.Code}",
            $"Hi {order.FirstName},\n\nWe received your request. Our team will review it and email you with an update.");

    public void ConsentRequested(Order order, ConsentRequest request, string? customerMessage = null)
    {
        var intro = string.IsNullOrWhiteSpace(customerMessage)
            ? $"Hi {order.FirstName},\n\nWe need your confirmation before updating order {order.Code} for printing."
            : customerMessage.Trim();
        var url = QueryHelpers.AddQueryString($"{SiteUrl}/track", "token", request.Token);
        email.Queue(order.Email, $"Please confirm an update to {order.Code}",
            $"{intro}\n\nPlease review and confirm this update before {request.ExpiresAt:MMM d, HH:mm} UTC:\n{url}",
            order: order);
    }

    public void StaffReplied(Conversation conversation)
    {
        var recipient = conversation.OrderVerified
            ? conversation.CustomerEmail
            : (conversation.NotificationEmail ?? conversation.CustomerEmail);
        if (string.IsNullOrWhiteSpace(recipient)) return;
        var chatUrl = QueryHelpers.AddQueryString($"{SiteUrl}/", new Dictionary<string, string?>
        {
            ["chat"] = "1",
            ["chatToken"] = conversation.PublicToken,
        });
        email.Queue(recipient, "You have a reply from Threadrop",
            $"Our support team sent you a message. To read it and keep your conversation history, open the link below:\n\n{chatUrl}",
            conversation.OrderVerified ? conversation.OrderId : null);
    }

    public void CustomerReplied(Conversation conversation)
    {
        var recipient = config["Smtp:SupportInbox"];
        if (string.IsNullOrWhiteSpace(recipient)) recipient = config["Smtp:Username"];
        if (string.IsNullOrWhiteSpace(recipient)) return;
        email.Queue(recipient, $"New customer reply · Threadrop #{conversation.Id}",
            $"A customer sent a message in conversation #{conversation.Id}. Open the staff inbox to read it and respond.\n\n{SiteUrl}/ops/inbox?id={conversation.Id}",
            conversation.OrderVerified ? conversation.OrderId : null);
    }

    private void OrderEmail(Order order, string subject, string message) =>
        email.Queue(order.Email, subject, $"{message}\n\n{QueryHelpers.AddQueryString($"{SiteUrl}/track", "code", order.Code)}", order: order);
}
