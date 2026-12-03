"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DishPhoto } from "@/lib/types";
import { dedupeToPrimary } from "@/lib/dishGrouping";
import { formatPhotoSourceList } from "@/lib/labels";
import { balanceGalleryColumns } from "@/lib/galleryLayout";
import DishTile from "./DishTile";

const INITIAL_VISIBLE = 30;
const BATCH_SIZE = 20;
const MAX_VISIBLE = 100;

function viewportColumnCount() {
  if (typeof window === "undefined") return 2;
  if (window.innerWidth >= 1024) return 4;
  if (window.innerWidth >= 640) return 3;
  return 2;
}

/**
 * PRD §4.2 — the landing view. Masonry grid, hero tile for #1, confidence
 * pyramid ordering (Tier 1 → Tier 2 → Tier 3, all reachable by scrolling —
 * no manual "expand" gate). Tapping any tile opens The Reveal starting at
 * that dish, continuing vertically through the ranked list (deduped, so a
 * dish never appears twice) while still able to browse that dish's OTHER
 * photos horizontally (the undeduped `dishes` pool, passed through as
 * `onOpenReveal`'s third argument).
 *
 * One tile per distinct dish name (see dedupeToPrimary) — a dish with two
 * photos used to show up as two separate grid tiles, which read as two
 * different dishes. The representative photo shown is whichever variant has
 * the most thumbs-up votes from diners browsing the Reveal's horizontal
 * same-dish carousel, so the grid's primary photo improves over time.
 *
 * `finalized` distinguishes two real states, not just a loading spinner:
 * while streaming (stage 1 — raw, mostly-unlabeled photos), nothing is
 * confidently tiered yet, so every photo just goes tier 3 by construction —
 * applying the hero/tier-collapse layout to that would hide almost
 * everything behind "More photos" and look broken (confirmed live: this was
 * exactly what a founder walk-test flagged). So during streaming this
 * renders a flat, ungated grid of whatever's arrived so far; once stage 2
 * lands (`finalized`), it switches to the real tiered layout.
 */
export default function TopDishesGrid({
  dishes,
  loading,
  finalized,
  resetKey,
  onOpenReveal,
  onAddMissing,
  restaurantName,
  showHero = true,
}: {
  dishes: DishPhoto[];
  loading: boolean;
  finalized: boolean;
  /** Restaurant identity (e.g. placeId) — visible-count resets only when this changes, not on every dish-list mutation (e.g. a diner adding a missing dish shouldn't collapse the scroll position). */
  resetKey: string;
  onOpenReveal: (rankedList: DishPhoto[], startIndex: number, allPhotos: DishPhoto[]) => void;
  onAddMissing: () => void;
  restaurantName?: string;
  showHero?: boolean;
}) {
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE);
  const [columnCount, setColumnCount] = useState(2);
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE);
  }, [resetKey]);

  useEffect(() => {
    const syncColumns = () => setColumnCount(viewportColumnCount());
    syncColumns();
    window.addEventListener("resize", syncColumns);
    return () => window.removeEventListener("resize", syncColumns);
  }, []);

  // Dishes arrive pre-sorted by priority score from the server; dedupe to
  // one tile per dish, then bucket by tier without re-sorting within each.
  const { primary, variantCounts, sourceMixes } = useMemo(() => dedupeToPrimary(dishes), [dishes]);

  // `dedupeToPrimary` applies the shared hero score. Keep low-confidence tier
  // 3 at the end, but allow a beautiful, popular tier-2 customer photo to
  // outrank a mediocre tier-1 management image.
  const rankedList = useMemo(
    () => primary.some((dish) => dish.ownerDisplayRank !== undefined)
      ? primary
      : [...primary.filter((dish) => dish.tier !== 3), ...primary.filter((dish) => dish.tier === 3)],
    [primary]
  );
  const photoSourceList = useMemo(
    () => formatPhotoSourceList(dishes.map((dish) => dish.source)),
    [dishes]
  );

  const maxVisible = Math.min(rankedList.length, MAX_VISIBLE);
  const canGrow = visibleCount < maxVisible;

  // IntersectionObserver is the primary trigger, but some WebView/browser
  // combinations are unreliable about firing it reliably (confirmed one
  // such environment while building this) — a plain scroll-position check
  // is a robust fallback that doesn't depend on IO semantics at all, and at
  // this list size (max 100 items) the extra scroll listener costs nothing
  // measurable.
  useEffect(() => {
    if (!canGrow) return;
    const el = sentinelRef.current;
    if (!el) return;

    const tryGrow = () => {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight + 600) {
        setVisibleCount((v) => Math.min(v + BATCH_SIZE, MAX_VISIBLE));
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((v) => Math.min(v + BATCH_SIZE, MAX_VISIBLE));
        }
      },
      { rootMargin: "600px" }
    );
    observer.observe(el);

    window.addEventListener("scroll", tryGrow, { passive: true });
    window.addEventListener("resize", tryGrow);
    tryGrow(); // covers the case where the sentinel is already on-screen at mount

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", tryGrow);
      window.removeEventListener("resize", tryGrow);
    };
  }, [canGrow]);

  if (loading) {
    return (
      <div className="px-4 pt-3 pb-8">
        <div className="rounded-3xl shimmer mb-2.5" style={{ aspectRatio: "4 / 3" }} />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 items-start gap-2.5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="aspect-square rounded-2xl shimmer"
              style={{ animationDelay: `${i * 60}ms` }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (dishes.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 px-6 text-center">
        <div
          className="w-16 h-16 rounded-2xl flex items-center justify-center mb-5"
          style={{ background: "var(--surface-2)" }}
        >
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
            className="text-white/30">
            <rect width="18" height="18" x="3" y="3" rx="2"/>
            <circle cx="9" cy="9" r="2"/>
            <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>
          </svg>
        </div>
        <p className="text-white/85 text-[17px] font-semibold mb-1">You&apos;re in the right place</p>
        <p className="text-white/40 text-[13px] mb-6 max-w-sm leading-relaxed">
          {restaurantName ? `${restaurantName} needs its first dish photo.` : "This restaurant needs its first dish photo."} Be the person who helps the next diner see what to order.
        </p>
        <button
          type="button"
          onClick={onAddMissing}
          className="rounded-2xl bg-[var(--accent)] px-5 py-3.5 text-white text-[14px] font-bold active:scale-95 transition-transform"
        >
          Add the first dish
        </button>
      </div>
    );
  }

  // Stage 1 — flat streaming grid. Every distinct dish that's arrived so
  // far, in server order, no hero/tier treatment (nothing's confidently
  // identified yet so there's nothing real to tier). Tapping still opens
  // the Reveal.
  if (!finalized) {
    const streamingColumns = balanceGalleryColumns(primary, columnCount);
    return (
      <div className="px-4 pt-3 pb-12 fade-up">
        <div className="flex items-start gap-2.5">
          {streamingColumns.map((column, columnIndex) => (
            <div key={columnIndex} className="min-w-0 flex-1">
              {column.map((dish) => {
                const rankedIndex = primary.indexOf(dish);
                return (
                  <DishTile
                    key={dish.id}
                    dish={dish}
                    variantCount={variantCounts.get(dish.id) ?? 1}
                    sourceMix={sourceMixes.get(dish.id)}
                    onOpen={() => onOpenReveal(primary, rankedIndex, dishes)}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    );
  }

  const hero = showHero ? rankedList[0] : undefined;
  const visibleRest = rankedList.slice(hero ? 1 : 0, visibleCount);
  const explicitlyOrdered = rankedList.some((dish) => dish.ownerDisplayRank !== undefined);
  const visibleColumns = balanceGalleryColumns(visibleRest, columnCount);

  return (
    <div className="px-4 pt-3 pb-12 fade-up">
      {hero && (
        <div className="mb-2.5">
          <DishTile
            dish={hero}
            hero
            popularityRank={hero.ownerDisplayRank !== undefined ? undefined : (hero.managementPopularityRank && hero.managementPopularityRank <= 3
              ? hero.managementPopularityRank
              : 1) as 1 | 2 | 3}
            variantCount={variantCounts.get(hero.id) ?? 1}
            sourceMix={sourceMixes.get(hero.id)}
            onOpen={() => onOpenReveal(rankedList, 0, dishes)}
          />
        </div>
      )}

      {explicitlyOrdered && visibleRest.length > 0 ? (
        <div className="grid grid-cols-2 items-start gap-x-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {visibleRest.map((dish, index) => (
            <DishTile key={dish.id} dish={dish} variantCount={variantCounts.get(dish.id) ?? 1}
              sourceMix={sourceMixes.get(dish.id)} onOpen={() => onOpenReveal(rankedList, index + (hero ? 1 : 0), dishes)} />
          ))}
        </div>
      ) : visibleRest.length > 0 && (
        <div className="flex items-start gap-2.5">
          {visibleColumns.map((column, columnIndex) => (
            <div key={columnIndex} className="min-w-0 flex-1">
              {column.map((dish) => {
                const rankedIndex = rankedList.indexOf(dish);
                return (
                  <DishTile
                    key={dish.id}
                    dish={dish}
                    popularityRank={dish.managementPopularityRank && dish.managementPopularityRank <= 3
                      ? dish.managementPopularityRank as 1 | 2 | 3
                      : undefined}
                    variantCount={variantCounts.get(dish.id) ?? 1}
                    sourceMix={sourceMixes.get(dish.id)}
                    onOpen={() => onOpenReveal(rankedList, rankedIndex, dishes)}
                  />
                );
              })}
            </div>
          ))}
        </div>
      )}

      {canGrow && <div ref={sentinelRef} className="h-1" aria-hidden />}

      {!hero && visibleRest.length === 0 && (
        <div className="flex flex-col items-center justify-center py-16 px-6 text-center">
          <p className="text-white/50 text-[13px]">
            We found photos here, but couldn&apos;t confidently identify any dishes yet.
          </p>
        </div>
      )}

      {photoSourceList && (
        <p
          className="text-center text-white/30 text-[11px] mt-6 font-medium"
          style={{ paddingBottom: "max(4px, env(safe-area-inset-bottom))" }}
        >
          Photos via {photoSourceList}
        </p>
      )}
    </div>
  );
}
