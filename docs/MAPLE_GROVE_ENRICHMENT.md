# Maple Grove website enrichment — November 5, 2026

The earlier launch made restaurants findable without making most of them useful
visual menus. This pass fixes collection/publication gaps rather than changing
the map's visibility policy. Thin real restaurants remain visible.

## Measured live outcome

Fixed baseline: November 5, 20:09:35 UTC. Use `logs/maple-grove-enrichment/` for
the ignored row-level evidence, not the older October 29 rollout totals.

| Metric | Before | After |
| --- | ---: | ---: |
| Live restaurants | 166 | 165 |
| Restaurants with useful photos | 45 | 79 |
| Restaurants with at least 5 useful photos | 8 | 43 |
| Restaurants with at least 10 useful photos | 6 | 28 |
| Useful photo records / exact byte identities within each venue | 313 | 871 |
| Directly pictured menu dishes | 276 | 449 |
| Active menu entries | 769 | 943 |

**559 new useful photos at 68 restaurants; 35 previously empty restaurants gained
photos.** Net photo growth is 558: Hometowne Pizza's official site explicitly
announces that its Maple Grove location closed. That listing, which previously
had one photo, is no longer shown as open. Its underlying data is retained.
No first-party contributions were affected.

Examples from the first publication checkpoint: APA Sushi 0 → 21 photos;
The Lookout 0 → 22; Malone's 0 → 11; CRAVE 0 → 12 (later depth pass adds more);
P.F. Chang's 0 → 28; Perkins 0 → 28. These are actual live records, not links.

The attribution audit separates campaign snapshots from background acquisitions.
All previously useful photo counts at still-open restaurants were preserved;
216 preimage-backed individual records were also checked, with zero lost.
One confirmed closure is reported separately. Byte uniqueness is not a claim
that every visually similar shot across different source URLs is different.
Known provider variants and obvious reviewed repeats were withheld.

**Remaining limitation: 86 live restaurants still have no useful photos.** This
was a completed enrichment pass, not proof of complete city/photo coverage.

## What failed, and what changed

1. Nightly collection had already recovered substantial menus/photos but often
   published zero because the exact page lacked matching JSON-LD. Visible
   official brand, complete street and locality now provide another tested
   identity path. A city or brand match alone still cannot publish a menu.
2. Rendered content was discarded when it had fewer menu items than raw HTML,
   even if it had more photos. Raw and rendered evidence now merge.
3. Explicit branch ordering links with opaque platform IDs were missed. The
   collector can follow an official, branch-labeled link or a tightly scoped
   address/link container. Neighboring branch links remain excluded.
4. Deep passes can actually use their 12-page budget instead of silently
   stopping at six or shrinking the budget before ordering links are visited.
   Light scheduled jobs retain their existing four-page setting and 60-route
   limit. Other acquisition sources/jobs were not disabled or rescheduled.
5. WordPress lightbox originals, additional publisher fingerprints, and common
   responsive-image identities are recognized. BentoBox, SpotHopper, Yext,
   WordPress, Cold Stone and Next.js/Sanity variants now dedupe on their known
   asset paths. Different assets are not merged on perceptual resemblance.
6. Useful gallery food no longer has to stop at the old first-photo lane's one
   unmatched photo. A separate scoped enrichment batch can publish multiple
   positive food photos without inventing dish names. Local Vision/OCR rejects
   weak/non-food/text-heavy content; additional checks withhold drink-only shots,
   raw topping close-ups, dubious labels and obvious duplicates. Selected image
   contact sheets were visually reviewed. This is coarse screening, not proof
   of dish identity or an infallible classifier.
7. Explicit permanent-closure notices hold automatic identity proof. Ordinary
   closed business hours do not. Adjudicated closures remain separate from
   photo publication and preserve the underlying records.

## Platform catalog: capability is not proof of yield

- Existing restaurant platforms remain supported: Owner, Popmenu, SpotHopper,
  BentoBox, Toast, SpotOn, Menufy/HungerRush, Square, Clover, ChowNow, Olo, Slice,
  Flipdish, Lightspeed and GloriaFood. In this pass, APA Sushi demonstrates Owner
  dish/photo evidence, The Lookout demonstrates SpotOn, and The Great Greek
  demonstrates Popmenu. Galleries also produced valuable unmatched food.
- MenuSifu was found on Ten Sushi; its official shared gallery supplied food
  for the two separately verified locations. Khamu/KulaCart was found on
  Hometowne Pizza, but its closure prevents publication. Aloha ordering links
  were observed on Lotus; its published gallery must not be misattributed to
  an unbuilt Aloha API integration.
- Sociavore, iMenuPro, MustHaveMenus, Heartland/eHungry, Lunchbox, TouchBistro,
  Chowbus, BeyondMenu and QMenu are cataloged publisher/discovery signals.
  Recognition does **not** claim a complete proprietary API adapter or proven
  Maple Grove gains. Use ordinary public HTML/JSON/gallery/document extraction
  and inspect evidence before building a bespoke integration.
- General builders retain the same path: WordPress, Wix, Squarespace, Webflow,
  GoDaddy and custom Next.js/Sanity sites. Publisher discovery is stored apart
  from actual menu provenance; no delivery provider receives false credit.

Primary references reviewed: [BentoBox menu management](https://help.getbento.com/en/articles/406785),
[Owner menus](https://www.owner.com/online-menu),
[Sociavore menu formats](https://sociavore.co/help/article/how-do-i-add-a-menu),
[iMenuPro food photos](https://help.imenupro.com/foods-and-headings/food-items/),
[MustHaveMenus publishing](https://www.musthavemenus.com/feature/restaurant-menu-management.html),
[MenuSifu ordering](https://www.menusifu.com/products/restaurant-online-ordering-system),
[Khamu/KulaCart](https://www.khamu.com/online-ordering).

## Reusable execution and recovery

Use a new ignored output directory per campaign. Collection and screening are
read-only against production; only the separate publishers mutate data.

1. `acquisition:enrich-market -- --market=KEY --output=logs/RUN/http --collect --http-only`
   records a fixed baseline and visits active websites, gap-first. Use
   `--selection=ids.json --output=logs/RUN/render --collect` without `--http-only`
   for the bounded rendered recovery cohort. Requests serialize per domain.
2. `scripts/screen-market-galleries.ts --output=logs/RUN --screen` reuses recent
   saved structured captures and both new passes. It verifies bytes/dimensions,
   locally screens images and creates inspectable contact sheets. PDF/OCR jobs
   remain available in the existing durable asset pipeline; this photo pass
   does not replace or disable them.
3. `scripts/review-market-website-identities.ts --output=logs/RUN` records exact
   location evidence; exceptional reviewed routes use an explicit config.
4. `scripts/prepare-market-gallery-publication.ts --output=logs/RUN --review=REVIEW`
   emits separate menu-linked and unnamed-gallery manifests. Previously seen
   or quarantined content is not reactivated. Use `--check-only` after publishing
   or `--batch=NAME` for a separate reviewed depth checkpoint. Preserve manifests.
5. `scripts/publish-structured-platforms.ts --manifest=.../menu-manifest.json --publish`
   and `scripts/publish-reviewed-website-galleries.ts --manifest=.../gallery-manifest.json --publish`
   use additive reconciliation, preimages and completion journals. An interrupted
   journal requires inspection, not automatic overwrite.
6. Measure again with `acquisition:enrich-market` (no `--collect`, fresh
   `--snapshot=completed`) and `scripts/audit-market-enrichment.ts --output=logs/RUN`.
   Verify rendered photos on phone/desktop, not only successful HTTP responses.

Rollback code point: pushed tag
`rollback/pre-maple-grove-gallery-enrichment-20261105` at `36d80f6`.
Menu imports retain per-group snapshots/preimages under `publication/` and
`depth/publication/`. Unnamed-gallery runs use the existing reversible action log:
`9222d341-19e0-4e90-bc41-4c3828c76e62` and
`dfc8a59b-e9f6-443c-a40d-926b574d296d`; use the existing
`acquisition:complete-zero-photo -- --rollback-run=UUID` command if needed.
Closure status preimages are in `closures.before.json`; restore only those
reviewed fields if reversing that decision. Never delete provenance or replay
old full-table state over later customer contributions.

Verification: 210 tests, TypeScript and production build pass. Live phone and
desktop checks render APA Sushi, The Lookout and Malone's with loaded food
images and no JavaScript exceptions. No paid API/scraper/model was used, and
no credentials, paid capacity, DataLab controls or unrelated automations changed.
