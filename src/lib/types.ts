/** Ordering/menu platform a MenuItemData or DishPhoto was sourced from. */
export type DataSource =
  | "google"
  | "doordash"
  | "ubereats"
  | "grubhub"
  | "menufy"
  | "schema_org"
  | "toast"
  | "square"
  | "clover"
  | "chownow"
  | "olo"
  | "popmenu"
  | "bentobox"
  | "owner"
  | "spothopper"
  | "spoton"
  | "slice"
  | "flipdish"
  | "lightspeed"
  | "gloriafood"
  | "common_crawl"
  | "official_social"
  | "menu_ocr"
  | "merchant"
  | "user_upload"
  | "user_suggested";

export type PhotoAuthorType = "management" | "customer" | "unknown";
export type PhotoTrustLabel =
  | "management_photo"
  | "customer_photo"
  | "seefood_photo"
  | "google_photo"
  | "web_photo";
export type ModerationStatus = "pending" | "approved" | "rejected" | "flagged";

/**
 * A single menu item sourced from any data provider.
 * Carried through the pipeline so description and imageUrl travel
 * alongside the name and can be attached to a matched DishPhoto.
 */
export interface MenuItemData {
  name: string;
  description?: string;
  imageUrl?: string;    // photo URL when the source already provides one
  contentHash?: string; // verified image bytes, populated by acquisition workers
  perceptualHash?: string;
  imageWidth?: number;  // measured from downloaded bytes, when available
  imageHeight?: number;
  price?: number;       // captured for the corpus; NEVER displayed in the UI
  source?: DataSource;  // which platform this item was extracted from
}

export interface DishPhoto {
  id: string;
  url: string;
  /** Durable copy when the origin is short-lived (for example a social CDN). */
  storageUrl?: string;
  dishName: string | null;
  dishDescription: string | null; // menu item description when available
  /** Stable current-menu target used by known-dish contribution receipts. */
  menuItemId?: number;
  /** true = matched against the restaurant's actual menu (fuzzy or exact) */
  isMenuMatch: boolean;
  /** where this photo came from */
  source: DataSource;
  /** who contributed it — "owner" = restaurant/management, "user" = customer */
  attribution: "user" | "owner";
  /** Normalized provenance. Legacy attribution remains during the migration window. */
  sourcePlatform?: DataSource;
  photoAuthorType?: PhotoAuthorType;
  trustLabel?: PhotoTrustLabel;
  /** confidence pyramid (PRD §4.2/§4.3): 1 = menu-matched/pre-labeled (hero-eligible),
   *  2 = confident AI-identified, 3 = low-confidence — collapsed under "More photos". */
  tier: 1 | 2 | 3;
  width: number;
  height: number;
  /** "I Loved This" tap count — no accounts, so dedup is per-browser (localStorage) only. */
  loveCount: number;
  /** Thumbs-up count from browsing same-dish variants — see computePrimaryPhoto. */
  primaryVotes: number;
  /** Persisted signals used by the shared hero/grid/map ranking pipeline. */
  photoQualityScore?: number;
  dishPopularityScore?: number;
  /** Explicit rank supplied by verified management; separate from inferred popularity. */
  managementPopularityRank?: number;
  /** Explicit presentation order; never changes popularity or trust signals. */
  ownerDisplayRank?: number;
  isHeroCandidate?: boolean;
  isStorefront?: boolean;
  isMenuPhoto?: boolean;
  comparisonReady?: boolean;
  /** Future-compatible contribution integrity fields. */
  contributorId?: string | null;
  submittedAt?: string | null;
  moderationStatus?: ModerationStatus;
  duplicateHash?: string | null;
  /** Stable acquisition identity. Exact bytes drive automatic deduplication. */
  contentHash?: string | null;
  /** 64-bit dHash for conservative near-duplicate auditing only. */
  perceptualHash?: string | null;
  abuseFlags?: string[];
}

export interface Restaurant {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  placeId?: string;
  /** Google identity when one exists. SeeFood-owned IDs remain valid without it. */
  googlePlaceId?: string;
  rating?: number;
  reviewCount?: number;
  priceLevel?: number; // 0–4
  isOpen?: boolean;
  /** Stable shareable URL slug (PRD §4.4, `/r/[slug]`). */
  slug?: string;
  /** Product usefulness never controls whether a real restaurant is visible. */
  readiness?: "rich" | "partial" | "shell";
  menuItemCount?: number;
  dishPhotoCount?: number;
}

export interface DishesResponse {
  dishes: DishPhoto[];
  popularDishes: string[]; // dish names extracted from reviews, shown as chips
}
