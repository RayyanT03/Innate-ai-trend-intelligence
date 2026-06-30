export type FallbackImageHub = "home" | "beauty";

/**
 * Ultimate hard last-resort image. Not part of either cycling pool — it only
 * exists so legacy references and exports never resolve to nothing. Real
 * fallbacks are the per-hub curated photos below.
 */
export const GENERIC_DEFAULT_IMAGE =
  "/images/defaults/innate-beauty-default-square.png";

/**
 * Per-hub pools of curated, subject-neutral stock photos. A card with no
 * usable sourced image is assigned one of these deterministically by
 * `getCuratedFallbackImageUrl` (seeded on a stable card id), so the choice is
 * stable per card (no flicker) while varying across cards.
 */
export const CURATED_FALLBACK_IMAGES = {
  home: [
    "/images/defaults/innate-home-fallback-01.jpg",
    "/images/defaults/innate-home-fallback-02.jpg",
    "/images/defaults/innate-home-fallback-03.jpg",
    "/images/defaults/innate-home-fallback-04.jpg",
    "/images/defaults/innate-home-fallback-05.jpg",
  ],
  beauty: [
    "/images/defaults/innate-beauty-fallback-01.jpg",
    "/images/defaults/innate-beauty-fallback-02.jpg",
    "/images/defaults/innate-beauty-fallback-03.jpg",
    "/images/defaults/innate-beauty-fallback-04.jpg",
    "/images/defaults/innate-beauty-fallback-05.jpg",
  ],
} as const satisfies Record<FallbackImageHub, readonly string[]>;

export function getCuratedFallbackImageUrl(
  hub: FallbackImageHub,
  seed = ""
): string {
  const images = CURATED_FALLBACK_IMAGES[hub];
  const index = Math.abs(hashString(`${hub}:${seed}`)) % images.length;
  return images[index];
}

export function getCuratedFallbackImagePool(hub: FallbackImageHub): string[] {
  return [...CURATED_FALLBACK_IMAGES[hub]];
}

interface ThumbTrend {
  imageUrl?: string;
  cardId?: string;
  slug?: string;
  title?: string;
}

/**
 * Resolve a thumbnail image for a section's sidebar entry. Prefers the first
 * trend that actually has an image; if none do, returns a deterministic curated
 * fallback so the sidebar chip is never blank.
 */
export function getSectionThumbImageUrl(
  trends: ReadonlyArray<ThumbTrend>,
  hub: FallbackImageHub,
  seedFallback = ""
): string {
  const withImage = trends.find((trend) => trend.imageUrl);
  if (withImage?.imageUrl) return withImage.imageUrl;
  const first = trends[0];
  const seed = first?.cardId || first?.slug || first?.title || seedFallback;
  return getCuratedFallbackImageUrl(hub, seed);
}

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash << 5) - hash + value.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}
