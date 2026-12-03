using Threadrop.Api.Domain;
using Threadrop.Api.Endpoints;
using Threadrop.Api.Infrastructure;
using Threadrop.Api.Repositories;

namespace Threadrop.Api.Services;

public class ProductService(IProductRepository repository, VariantEligibility eligibility)
{
    public async Task<object> SearchAsync(ProductFilter filter, string? sort)
    {
        var list = await repository.SearchAsync(filter);
        var problems = await eligibility.ProblemsAsync(list.SelectMany(p => p.Variants.Select(v => { v.Product = p; return v; })));
        foreach (var product in list)
            foreach (var variant in product.Variants)
            {
                if (problems[variant.Id] is not null) variant.Printable = false;
            }
        IEnumerable<Product> sorted = sort switch
        {
            "price_asc" => list.OrderBy(p => p.Variants.Where(v => v.Printable).Select(v => v.Price).DefaultIfEmpty(0).Min()),
            "price_desc" => list.OrderByDescending(p => p.Variants.Where(v => v.Printable).Select(v => v.Price).DefaultIfEmpty(0).Min()),
            _ => list.OrderByDescending(p => p.IsNew).ThenByDescending(p => p.CreatedAt),
        };
        return sorted.Where(p => p.Variants.Any(v => v.Printable)).Select(Dto.Card);
    }
    public async Task<object> GetAsync(string slug)
    {
        var product = await repository.FindVisibleAsync(slug) ?? throw AppException.NotFound("Product");
        var problems = await eligibility.ProblemsAsync(product.Variants);
        foreach (var variant in product.Variants)
            if (problems[variant.Id] is { } problem)
            {
                variant.Printable = false;
                variant.UnavailableReason = VariantEligibility.Message(problem);
            }
        return Dto.ProductDetail(product);
    }
}
