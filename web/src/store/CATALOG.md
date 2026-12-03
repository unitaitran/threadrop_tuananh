# Drop 01 official preview catalog

Source of truth: official `designs.csv` + `collections.csv` from t_15c4a2b4, **35 designs / 5 aesthetics / 5 collections**. Prices: 25 tees $29, 5 longsleeves $39, 5 hoodies $54. This supersedes the 20-design v3 preview; do not regenerate using the old v3 importer.

Home/Shop/PDP/search use `catalog.sample.json`. Matching DB records serve ops: `IsPreview=true`, `IsVisible=false`, `PreviewPrice`, zero variants. Public filters and collection counts include previews without inventing stock or size information.

- Aesthetics include Cute, with exact official IDs (`anime-inspired`, not `anime`). Home links derive from the catalog.
- `colors` and `imagesByColor` contain only the approved mockup color; `proposedColors` retains other suggestions without claiming images exist.
- `sizes=[]`, `commerceSlug=null`, `bestSeller=false`. No fake SKU, variant, stock, size range, supplier mapping or sales ranking.
- Technical mockups are copied from designer `Threadrop_Drop_01_final_1.zip`, using the CSV front/back placement. They are not photographs or verified production previews. No old v3 print artwork is linked to new designs.
- Preview records cannot be enabled, edited or deleted through commerce actions. Reimport metadata; verify size/supplier/fulfillment separately before sales.
- Legacy Still Alive Electric and Hustle products/collections are hidden, not deleted. IDs, variants, supplier mappings, historical orders and print references remain intact.

See [DROP01-IMPORT.md](../../../docs/threadrop/DROP01-IMPORT.md) for exact import commands and safety checks.

## Checks

From `web/`: `npm run test:unit`, `npx tsc -b`, `npm run lint`, `npm run build`, `npm run test:browser`.

Browser tests default to localhost:5180. Use `PLAYWRIGHT_CHANNEL=msedge` if bundled Chromium is absent; `DROP_EVIDENCE_DIR` enables screenshots. The opt-in ops test uses `OPS_SNAPSHOT=<read-only-service-output.json>` and fixture auth: explicitly **DB snapshot replay, not authenticated live ops**. It never mutates DB.

From repo root: `python -m unittest scripts/test_import_drop01_catalog.py` and `dotnet test api.Tests/Threadrop.Api.Tests.csproj --artifacts-path <scratch-output>`.

Use isolated .NET output while the operator API runs. The operator must reload/restart an existing API process to load new code; never kill that shared process to unlock binaries.