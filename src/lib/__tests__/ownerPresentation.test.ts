import { describe, expect, it } from "vitest";
import { applyOwnerPresentation, canPreviewOwnership, emptyOwnerPresentation, moveOwnerItem, OWNER_PREVIEW_PLACE_ID, ownerDishKey, parseOwnerPresentation } from "../ownerPresentation";
import { dedupeToPrimary } from "../dishGrouping";
import type { DishPhoto, Restaurant } from "../types";

const photo = (id: string, dishName: string | null, extra: Partial<DishPhoto> = {}): DishPhoto => ({
  id, dishName, dishDescription: "Original", url: "/test.webp", isMenuMatch: true,
  source: "merchant", attribution: "owner", tier: 1, width: 1000, height: 800,
  loveCount: 0, primaryVotes: 0, ...extra,
});

describe("owner presentation preview", () => {
  const a = photo("1", "Soup"), b = photo("2", "Soup", { source: "user_upload", attribution: "user" }), c = photo("3", "Salad");
  it("only enables the exact LRay identity, not a matching name or slug", () => {
    expect(canPreviewOwnership(null)).toBe(false);
    expect(canPreviewOwnership({ id: "other", name: "LRay's Kitchen", slug: "lrays-kitchen-temecula" } as Restaurant)).toBe(false);
    expect(canPreviewOwnership({ id: OWNER_PREVIEW_PLACE_ID } as Restaurant)).toBe(true);
    expect(canPreviewOwnership({ id: "other", placeId: OWNER_PREVIEW_PLACE_ID } as Restaurant)).toBe(true);
  });
  it("updates the whole matching photo set without mutating source or trust", () => {
    const original = [a, b, c];
    const result = applyOwnerPresentation(original, { ...emptyOwnerPresentation(), descriptions: { [ownerDishKey(a)]: "Owner’s soup" } });
    expect(result.map((p) => p.dishDescription)).toEqual(["Owner’s soup", "Owner’s soup", "Original"]);
    expect(result[1].source).toBe("user_upload");
    expect(result[1].attribution).toBe("user");
    expect(a.dishDescription).toBe("Original");
  });
  it("accepts explicitly blank descriptions", () => {
    expect(applyOwnerPresentation([a], { ...emptyOwnerPresentation(), descriptions: { [ownerDishKey(a)]: "" } })[0].dishDescription).toBe("");
  });
  it("hides every member of a set; deleted sets remain excluded when hidden sets are shown", () => {
    const value = { ...emptyOwnerPresentation(), hidden: [ownerDishKey(a)], deleted: [ownerDishKey(c)] };
    expect(applyOwnerPresentation([a, b, c], value)).toEqual([]);
    expect(applyOwnerPresentation([a, b, c], { ...value, hidden: [] }).map((p) => p.id)).toEqual(["1", "2"]);
  });
  it("keeps unnamed photos separate and new arrivals visible", () => {
    const unnamed = [photo("4", null), photo("5", null)];
    expect(applyOwnerPresentation(unnamed, { ...emptyOwnerPresentation(), hidden: [ownerDishKey(unnamed[0])] }).map((p) => p.id)).toEqual(["5"]);
    expect(applyOwnerPresentation([c], emptyOwnerPresentation())).toHaveLength(1);
  });
  it("preserves explicit ordering through grouping without manufacturing votes or popularity", () => {
    const result = dedupeToPrimary(applyOwnerPresentation([a, b, c], { ...emptyOwnerPresentation(), order: [ownerDishKey(c), ownerDishKey(a)] })).primary;
    expect(result.map((p) => p.dishName)).toEqual(["Salad", "Soup"]);
    expect(result[0].primaryVotes).toBe(0);
    expect(result[0].managementPopularityRank).toBeUndefined();
  });
  it("moves items deterministically and ignores stale targets", () => {
    expect(moveOwnerItem(["a", "b", "c"], "a", "c")).toEqual(["b", "c", "a"]);
    expect(moveOwnerItem(["a", "b"], "b", "missing")).toEqual(["a", "b"]);
  });
  it("fails safely on invalid, old or malformed saved state", () => {
    for (const raw of [null, "{", "null", '{"version":2}']) expect(parseOwnerPresentation(raw)).toEqual(emptyOwnerPresentation());
    expect(parseOwnerPresentation(JSON.stringify({ version: 1, enabled: "true", hidden: ["a", "a", 9], deleted: {}, descriptions: { x: 12, y: "ok" } }))).toEqual({ ...emptyOwnerPresentation(), hidden: ["a"], descriptions: { y: "ok" } });
  });
});
