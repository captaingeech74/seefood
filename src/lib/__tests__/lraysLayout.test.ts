import { describe, expect, it } from "vitest";
import { emptyOwnerPresentation, parseOwnerPresentation, parsePublicOwnerLayout } from "../ownerPresentation";

describe("LRay's public layout", () => {
  it("accepts an empty default order or an explicit dish order and strips private fields", () => {
    expect(parsePublicOwnerLayout({ order: [], showHero: true })).toEqual({ order: [], showHero: true });
    expect(parsePublicOwnerLayout({ order: ["dish:salad", "photo:corpus-1"], showHero: false, hidden: ["dish:salad"] }))
      .toEqual({ order: ["dish:salad", "photo:corpus-1"], showHero: false });
  });
  it("rejects malformed, duplicate and oversized orders", () => {
    for (const order of [null, [null], ["salad"], ["dish:"], ["dish:x", "dish:x"], Array.from({ length: 101 }, (_, i) => `dish:${i}`)]) {
      expect(parsePublicOwnerLayout({ order, showHero: false })).toBeNull();
    }
    expect(parsePublicOwnerLayout({ order: [], showHero: "false" })).toBeNull();
  });
  it("keeps old local previews compatible and persists the hero setting", () => {
    const old = emptyOwnerPresentation();
    expect(parseOwnerPresentation(JSON.stringify(old))).toEqual(old);
    expect(parseOwnerPresentation(JSON.stringify({ ...old, showHero: false })).showHero).toBe(false);
  });
});
