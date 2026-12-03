import type { DishPhoto, Restaurant } from "./types";

/** This ID is a product-test fixture, never a server authorization credential. */
export const OWNER_PREVIEW_PLACE_ID = "ChIJa7SNNcl_24ARGN-49KRUqPI";
export const OWNER_PREVIEW_KEY = "seefood-owner-preview-v1";
export interface PublicOwnerLayout { order: string[]; showHero: boolean }
export interface OwnerPresentation {
  version: 1;
  enabled: boolean;
  order: string[];
  showHero?: boolean;
  descriptions: Record<string, string>;
  hidden: string[];
  deleted: string[];
}
export function emptyOwnerPresentation(): OwnerPresentation {
  return { version: 1, enabled: false, order: [], descriptions: {}, hidden: [], deleted: [] };
}
export function canPreviewOwnership(restaurant: Restaurant | null): boolean {
  return !!restaurant && (restaurant.placeId || restaurant.id) === OWNER_PREVIEW_PLACE_ID;
}
export function ownerDishKey(photo: DishPhoto): string {
  return photo.dishName ? `dish:${photo.dishName.toLowerCase().trim()}` : `photo:${photo.id}`;
}
export function parseOwnerPresentation(raw: string | null): OwnerPresentation {
  try {
    const value = JSON.parse(raw || "null");
    if (!value || value.version !== 1) return emptyOwnerPresentation();
    const strings = (list: unknown): string[] => Array.isArray(list)
      ? Array.from(new Set(list.filter((item): item is string => typeof item === "string" && item.length <= 500))).slice(0, 2000) : [];
    return {
      version: 1, enabled: value.enabled === true,
      ...(typeof value.showHero === "boolean" ? { showHero: value.showHero } : {}),
      order: strings(value.order), hidden: strings(value.hidden), deleted: strings(value.deleted),
      descriptions: Object.fromEntries(Object.entries(value.descriptions && typeof value.descriptions === "object" ? value.descriptions : {})
        .filter(([key, description]) => key.length <= 500 && typeof description === "string")
        .slice(0, 2000).map(([key, description]) => [key, (description as string).slice(0, 2000)])),
    };
  } catch { return emptyOwnerPresentation(); }
}

export function parsePublicOwnerLayout(value: unknown): PublicOwnerLayout | null {
  if (!value || typeof value !== "object") return null;
  const { order, showHero } = value as Record<string, unknown>;
  if (typeof showHero !== "boolean" || !Array.isArray(order) || order.length > 100 ||
      order.some((key) => typeof key !== "string" || key.length > 500 || !/^(dish|photo):[\s\S]+/.test(key)) ||
      new Set(order).size !== order.length) return null;
  return { order, showHero };
}
export function applyOwnerPresentation(photos: DishPhoto[], presentation: OwnerPresentation): DishPhoto[] {
  const excluded = new Set([...presentation.hidden, ...presentation.deleted]);
  const ranks = new Map(presentation.order.map((key, rank) => [key, rank]));
  return photos.filter((photo) => !excluded.has(ownerDishKey(photo))).map((photo) => {
    const key = ownerDishKey(photo);
    return {
      ...photo,
      ...(Object.hasOwn(presentation.descriptions, key) ? { dishDescription: presentation.descriptions[key] } : {}),
      ownerDisplayRank: ranks.get(key),
    };
  });
}

/** Move by stable key; unknown/stale drag targets leave the order untouched. */
export function moveOwnerItem(order: string[], from: string, to: string): string[] {
  const start = order.indexOf(from), end = order.indexOf(to);
  if (start < 0 || end < 0 || start === end) return order;
  const next = [...order];
  next.splice(end, 0, next.splice(start, 1)[0]);
  return next;
}
