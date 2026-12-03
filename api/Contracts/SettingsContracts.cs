using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Threadrop.Api.Data;
using Threadrop.Api.Domain;
using Threadrop.Api.Infrastructure;

namespace Threadrop.Api.Endpoints;

public record DiscountIn(string Code, decimal PercentOff, decimal AmountOff, decimal MinSubtotal, bool IsActive);
public record KnowledgeIn(string Kind, string Title, string? Keywords, string Body, bool IsActive, DateTime? EffectiveFrom);
public record UserIn(string Email, string? Name, Role Role, string? Password, bool IsActive);
public record InviteAcceptIn(string Token, string Password);

