namespace Threadrop.Api.Domain;

// Retained for additive compatibility only. Not part of any listing or public contract.
public partial class Product
{
    [System.Text.Json.Serialization.JsonIgnore]
    [System.ComponentModel.DataAnnotations.Schema.Column("MatchKicks")]
    public string LegacyCatalogLabel { get; set; } = "";
}
