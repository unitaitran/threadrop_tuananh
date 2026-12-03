# Home storefront — isolated implementation

## Scope

`HomePage.tsx` delegates to `home/HomeLanding.tsx`. Everything introduced here is Home-only. Existing Layout, listing, API, contracts, cart, shared product cards and shared styles are untouched by this task.

The `.storefront-root:has(.tr-home)` rules hide only the existing direct-child header/footer while Home is mounted. The Home header/footer replace them locally; navigating to any other route restores the existing chrome. Browser regression covers this boundary.

## Campaign imagery handoff

Edit `homeMedia` in `homeContent.ts` to replace hero, editorial and the five aesthetic images. These are filenames in the existing `store/assets/` directory, resolved by the existing `catalogAsset` helper. Update descriptive `alt` text in `HomeLanding.tsx` if the photography changes. The poster crops in `home.css` deliberately exclude captions baked into the temporary SVG studies; remove/tune those Home-only crops for final photography. No shared assets were altered.

Current imagery is the existing portrait/lookbook and existing concept mockups, not the designer's new campaign. The editorial is the existing Beautiful Noise collection. `getHomeContent` uses the current catalog's product names, prices, flags and destination slugs; it never invents inventory, sales rankings or commerce mappings.

The existing catalog includes Cute but Home excludes it. A dedicated Occult/Witchy collection is not currently in that catalog, so the tile opens its existing celestial Dark collection (After Hours). When an Occult/Witchy collection is added to the catalog, Home prefers its real collection slug automatically. This does not modify the shared catalog or listing taxonomy.

## Verification

From `web/`:

```sh
node --test tests/home-content.test.mjs src/store/catalog.test.mjs src/store/chatEvents.test.mjs
PLAYWRIGHT_MODULE=<absolute Playwright module URL> HOME_EVIDENCE_DIR=<directory> node --test tests/home.browser.test.mjs
npm exec -- tsc -b
npm run build
npm run lint
npm exec -- oxlint --deny-warnings src/store/home src/store/HomePage.tsx tests/home.browser.test.mjs tests/home-content.test.mjs
```

There is no `typecheck` npm script in the existing package; `tsc -b` is also part of `build`.

Browser checks render the real React Home, local catalog and asset files in Chromium at 390/1280/1440/2560. They verify image loading, no horizontal overflow, headings/controls not clipped, image/card widths, alternate-image hover/keyboard focus, native-dialog focus wrap/Escape/body-scroll restoration, existing listing destinations, and newsletter failure/retry/success. Test infrastructure stubs only public settings, cart reads and newsletter responses; it does not send marketing email, create real orders, or prove live backend availability. HMR/watch are disabled for the disposable test server so other workers' edits cannot reload the page mid-test. Browser and server close in teardown.

The full repo lint command exits successfully but reports warnings outside this task's Home files. The scoped Home command uses `--deny-warnings` and is clean. Do not fix unrelated shared files to silence them.

## Git coordination

This is a shared, dirty working tree. `git fetch origin` succeeded and the current branch was 0 ahead / 0 behind its upstream at handoff. `git pull --rebase` refused because unrelated work is uncommitted. No stash, reset, commit or push was performed.
