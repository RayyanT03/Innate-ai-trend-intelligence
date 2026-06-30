/**
 * Production wiring for the image quality verifier (TKT-0166 Phase 2 Stage 3).
 *
 * `verifyAndOrderTrendImages()` is the single integration hook for the
 * runtime image-sourcing path. It:
 *   - Short-circuits when the env flag `IMAGE_QUALITY_VERIFIER_ENABLED` is
 *     not "true", or when an optional `IMAGE_QUALITY_VERIFIER_SECTIONS`
 *     allowlist is set and the current section is not on it. This means
 *     adding the call to `sourceImagesForTrends()` is a true no-op until a
 *     section is explicitly opted in.
 *   - For each trend, calls `verifyAndSelectImage()`. If the verifier
 *     returns a different chosen image, the trend's `imageUrl` is swapped to
 *     that URL and the rejected primary moves into `alternativeImages[0]`
 *     (preserving everything for audit).
 *   - Honors `imagePinned: true` (verifier itself short-circuits on this).
 *   - Returns `cacheUpdates` via the optional `onCardVerified` callback so
 *     the caller (route handler / refresh path) can persist the section's
 *     `imageQualityCache` field on `card-pool.json`.
 *
 * The verifier is total-no-op-when-off — the existing image-sourcing
 * behavior is byte-identical to master when the flag is unset.
 */

import {
  verifyAndSelectImage,
  type ImageQualityCache,
  type VerifyResult,
} from "@/lib/image-quality-verifier";
import type { HomeTrend, TrendImage } from "@/types/home";

export interface VerifierSectionContext {
  /** Section slug, e.g. `colour-aesthetics`. Used by the per-section allowlist. */
  sectionId: string;
  /**
   * Existing per-section verdict cache loaded from `card-pool.json`. Read on
   * lookup; the verifier mutates an internal copy and returns updates via
   * `onCardVerified`. The caller owns persisting them back.
   */
  cache?: ImageQualityCache;
  /**
   * Called once per trend after verification. Use this to merge
   * `result.cacheUpdates` into the card-pool's `imageQualityCache` and/or to
   * record an audit log of decisions.
   */
  onCardVerified?: (trend: HomeTrend, result: VerifyResult) => void;
  /** Optional debug trace callback. */
  trace?: (line: string) => void;
}

export function isVerifierEnabledForSection(sectionId: string | undefined): boolean {
  if (process.env.IMAGE_QUALITY_VERIFIER_ENABLED !== "true") return false;
  const allowlist = process.env.IMAGE_QUALITY_VERIFIER_SECTIONS;
  if (!allowlist || allowlist.trim() === "") return true;
  const allowed = allowlist
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return Boolean(sectionId) && allowed.includes(sectionId!);
}

function reorderTrendForChosenImage(
  trend: HomeTrend,
  result: VerifyResult,
): HomeTrend {
  if (result.chosenImageUrl === trend.imageUrl) return trend;
  const newAlts: TrendImage[] = [];
  if (trend.imageUrl && trend.imageUrl !== result.chosenImageUrl) {
    newAlts.push({
      imageUrl: trend.imageUrl,
      originUrl: trend.sourceUrl ?? trend.imageUrl,
      provider:
        result.chosenRole === "default"
          ? "rejected-primary-curated-default-used"
          : "rejected-primary",
    });
  }
  for (const alt of trend.alternativeImages ?? []) {
    if (alt.imageUrl !== result.chosenImageUrl) {
      newAlts.push(alt);
    }
  }
  return { ...trend, imageUrl: result.chosenImageUrl, alternativeImages: newAlts };
}

export async function verifyAndOrderTrendImages(
  trends: HomeTrend[],
  hub: "home" | "beauty",
  context?: VerifierSectionContext,
): Promise<HomeTrend[]> {
  // Short-circuit if no section context provided. The image-sourcing path has
  // many callers (admin previews, scripts, etc.) that don't know which section
  // they're refreshing; we never run the verifier for those paths.
  if (!context) return trends;
  if (!isVerifierEnabledForSection(context.sectionId)) return trends;

  const cache: ImageQualityCache = { ...(context.cache ?? {}) };
  const out: HomeTrend[] = [];
  for (const trend of trends) {
    const result = await verifyAndSelectImage(
      {
        imageUrl: trend.imageUrl,
        imageAlt: trend.imageAlt,
        alternativeImages: trend.alternativeImages,
        imagePinned: trend.imagePinned,
        title: trend.title,
      },
      { hub, section: context.sectionId },
      { cache, trace: context.trace, forceEnabled: true },
    );
    if (context.onCardVerified) {
      try {
        context.onCardVerified(trend, result);
      } catch (err) {
        // Don't let an audit-callback failure abort the whole pipeline.
        if (context.trace) {
          context.trace(
            `[verify:onCardVerified] callback threw: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
    }
    // disabled / pinned / preserve → keep trend untouched.
    if (
      result.chosenRole === "disabled" ||
      result.chosenRole === "pinned" ||
      result.chosenRole === "preserve"
    ) {
      out.push(trend);
      continue;
    }
    out.push(reorderTrendForChosenImage(trend, result));
  }
  return out;
}
