# Owner visual-menu editing

November 6, 2026

## What is available

At LRay’s Kitchen, expand the restaurant header and select **Own this
restaurant?**. It toggles a paid-owner preview on that browser/device, with no
payment or subscription created. Select the same control to turn it off.
Other restaurants retain the ordinary merchant-claim flow.

**Edit menu** provides description editing, an explicit rearrange mode with
touch/mouse drag handles, keyboard sorting and tap-to-move arrows, reversible
Hide/Show, and deliberate deletion (type DELETE). Changes are drafted until
Save preview; closing with an unsaved draft asks before discarding it.
One card represents the dish and all its photo variants, matching diner-view
grouping. The first arranged card becomes the lead; editorial order never
changes popularity, votes, authorship, or source provenance.

Hidden sets remain in the editor’s Hidden view. Deleted sets are tombstoned in
the local preview and cannot be restored through Show. This is **not deletion
of public photo records, menu evidence, or customer contributions**.

Saved preview changes survive refresh. Turning preview off restores the actual
public restaurant view; turning it back on restores the saved preview. Storage
failures are surfaced, not falsely reported as saved. No image bytes or secrets
are stored in the preview settings.

## Authorization boundary

The existing management dashboard is an unauthenticated product sample, and
merchant claims are pending requests, not verified sessions. The browser
preview flag is never production authority. The preview allowlist is the
exact LRay Google place ID, not a name/slug match.

December 2 update: **Large first photo** controls whether the first tile is
featured or uses the regular grid. **Save preview** stays local. **Publish
layout** uses a separate private, LRay-only publishing key and saves only the
order and first-photo size to a singleton Postgres row. Descriptions, hiding,
and deletion remain preview-only. Explicit order is read left to right, top
to bottom, and also drives the diner swipe order. The app defaults to its
existing layout until a layout is published. The raw key is not stored in the
browser or server environment; the server has a production-only digest.
Do not extend this pilot capability to other restaurants; use verified
merchant accounts for that.

## Upload consent

Camera and library buttons are immediately enabled. The starred photo-rights
attestation remains visible and linked to both controls. Existing server-side
rights grants and automated photo checks remain unchanged; no checkbox is
required to choose a photo.

## Interaction references

- [W3C dragging alternatives](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements):
  arrows provide a single-tap alternative, not just keyboard support.
- [dnd-kit sortable](https://dndkit.com/legacy/presets/sortable/overview/):
  established React 18-compatible sortable package; handle-only activation
  leaves normal page scrolling intact. No perpetual shake animation.

## Highest-value follow-ons (proposals, not implemented)

1. Temporarily mark a dish sold out, with an automatic reset next service.
2. Choose a management cover photo per dish without displacing or deleting
   customer evidence; keep customer/management comparisons honest.
3. A short, real-data “next best improvement” list: popular menu items missing
   a useful photo, stale menu information, and possible wrong-dish matches.

Verified owner access and public persistence are prerequisites for launching
these controls to real merchants. Existing dashboard insights and offers are
also samples; don't present their fixed numbers as measured performance.

## Verification and rollback

- 218 Vitest tests pass; TypeScript and production build pass.
- `scripts/qa-owner-preview.py` exercises a real isolated Chrome browser at
  390×844 and 1440×1000: touch/mouse drag, tap moves, keyboard activation and
  cancellation, descriptions reaching the diner detail view, refresh
  persistence, Hide/Show, typed-confirmation deletion, toggle-off, the unchanged
  claim flow at Rainbow Oaks, and the immediately enabled photo chooser with
  starred attestation and no checkbox. Both pass without page errors.
- This QA writes only browser preview state, not public menu/photo records.
- Initial preview rollback code point: `rollback/pre-owner-visual-menu-20261106`.
  The December public-layout migration is additive. Reverting the code leaves
  public dish content untouched and stops reading the standalone layout row.
