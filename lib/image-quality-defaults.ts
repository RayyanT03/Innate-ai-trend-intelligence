import { getCuratedFallbackImageUrl } from "@/lib/fallback-images";

/**
 * Curated per-hub default beautiful images. Used by the image quality
 * verifier when every candidate (primary + alts) is rejected — the card
 * gets the curated default rather than a known-bad image or a gray
 * placeholder.
 *
 * Fallback assets should be visibly intentional defaults, not plausible trend
 * evidence. That keeps repeated fallback usage from looking like duplicate
 * sourced cards in client review.
 *
 * If you change a default, prefer URLs that:
 *   - serve real image bytes to anonymous browser-like clients (no
 *     hotlink protection, no auth wall),
 *   - are licensed for editorial / commercial use,
 *   - are at least ~1200px on the long edge.
 */

export type ImageQualityHub = "home" | "beauty";

const HOME_DEFAULT = getCuratedFallbackImageUrl("home", "default");
const BEAUTY_DEFAULT = getCuratedFallbackImageUrl("beauty", "default");

export const DEFAULT_IMAGE_URL = HOME_DEFAULT;

export function getCuratedDefaultImageUrl(hub: ImageQualityHub): string {
  return hub === "beauty" ? BEAUTY_DEFAULT : HOME_DEFAULT;
}
