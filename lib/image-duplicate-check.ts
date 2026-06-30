import { DEFAULT_IMAGE_URL } from "@/lib/image-quality-defaults";
import { getCuratedFallbackImagePool } from "@/lib/fallback-images";
import { getImageIdentityKey } from "@/lib/image-url-identity";
import type { CardStatus, HomeTrend, ManagedCard, TrendImage } from "@/types/home";

export type ImageDuplicateAction =
  | "accepted"
  | "swapped"
  | "fallback"
  | "rejected";

export interface ImageDuplicateDecision {
  candidateTitle: string;
  candidateSlug?: string;
  originalImageUrl: string;
  originalImageKey: string;
  action: ImageDuplicateAction;
  chosenImageUrl?: string;
  chosenImageKey?: string;
  duplicateOfCardId?: string;
  duplicateOfTitle?: string;
  duplicateOfStatus?: CardStatus;
  reason: string;
}

export interface ImageDuplicateResolution<T extends HomeTrend> {
  accepted: T[];
  rejected: T[];
  decisions: ImageDuplicateDecision[];
}

const DEFAULT_REFERENCE_STATUSES: ReadonlySet<CardStatus> = new Set([
  "promoted",
  "pending",
  "queued",
]);

function trendWithImage<T extends HomeTrend>(
  trend: T,
  image: TrendImage
): T {
  const alternatives: TrendImage[] = [];
  if (trend.imageUrl && trend.imageUrl !== image.imageUrl) {
    alternatives.push({
      imageUrl: trend.imageUrl,
      originUrl: trend.sourceUrl || trend.imageUrl,
      provider: "rejected-duplicate-primary",
    });
  }
  for (const alternative of trend.alternativeImages || []) {
    if (alternative.imageUrl !== image.imageUrl) {
      alternatives.push(alternative);
    }
  }

  const isDecorativeFallback =
    image.provider.includes("fallback") ||
    image.provider.includes("default") ||
    image.imageUrl.startsWith("/images/defaults/");

  const nextCitationUrls =
    !isDecorativeFallback && image.originUrl && image.originUrl !== trend.sourceUrl
      ? [
          image.originUrl,
          ...(trend.citationUrls || []).filter((url) => url !== image.originUrl),
        ]
      : trend.citationUrls;

  return {
    ...trend,
    imageUrl: image.imageUrl,
    alternativeImages: alternatives,
    sourceUrl: isDecorativeFallback ? trend.sourceUrl : image.originUrl || trend.sourceUrl,
    citationUrls: nextCitationUrls,
  };
}

function trendWithFallbackImage<T extends HomeTrend>(
  trend: T,
  fallbackImageUrl: string
): T {
  const alternatives: TrendImage[] = [];
  if (trend.imageUrl && trend.imageUrl !== fallbackImageUrl) {
    alternatives.push({
      imageUrl: trend.imageUrl,
      originUrl: trend.sourceUrl || trend.imageUrl,
      provider: "rejected-duplicate-primary",
    });
  }
  for (const alternative of trend.alternativeImages || []) {
    if (alternative.imageUrl !== fallbackImageUrl) {
      alternatives.push(alternative);
    }
  }

  return {
    ...trend,
    imageUrl: fallbackImageUrl,
    alternativeImages: alternatives,
  };
}

function referenceForCard(card: ManagedCard): {
  cardId: string;
  title: string;
  status: CardStatus;
  imageUrl: string;
} {
  return {
    cardId: card.cardId,
    title: card.title,
    status: card.status,
    imageUrl: card.imageUrl,
  };
}

export function resolveDuplicateTrendImages<T extends HomeTrend>({
  trends,
  existingCards,
  fallbackImageUrl = DEFAULT_IMAGE_URL,
  referenceStatuses = DEFAULT_REFERENCE_STATUSES,
}: {
  trends: T[];
  existingCards: ManagedCard[];
  fallbackImageUrl?: string;
  referenceStatuses?: ReadonlySet<CardStatus>;
}): ImageDuplicateResolution<T> {
  const fallbackImageKey = getImageIdentityKey(fallbackImageUrl);
  const curatedFallbackKeys = new Set(
    [
      fallbackImageUrl,
      ...getCuratedFallbackImagePool("home"),
      ...getCuratedFallbackImagePool("beauty"),
    ]
      .map((url) => getImageIdentityKey(url))
      .filter(Boolean)
  );
  const usedImageReferences = new Map<
    string,
    { cardId?: string; title: string; status?: CardStatus; imageUrl: string }
  >();

  for (const card of existingCards) {
    if (!referenceStatuses.has(card.status)) continue;
    const key = getImageIdentityKey(card.imageUrl);
    if (!key || curatedFallbackKeys.has(key) || usedImageReferences.has(key)) {
      continue;
    }
    usedImageReferences.set(key, referenceForCard(card));
  }

  const accepted: T[] = [];
  const rejected: T[] = [];
  const decisions: ImageDuplicateDecision[] = [];

  for (const trend of trends) {
    const primaryKey = getImageIdentityKey(trend.imageUrl);
    const duplicateReference = primaryKey
      ? usedImageReferences.get(primaryKey)
      : undefined;

    if (!primaryKey || curatedFallbackKeys.has(primaryKey) || !duplicateReference) {
      accepted.push(trend);
      if (primaryKey && !curatedFallbackKeys.has(primaryKey)) {
        usedImageReferences.set(primaryKey, {
          title: trend.title,
          imageUrl: trend.imageUrl,
        });
      }
      continue;
    }

    const replacement = (trend.alternativeImages || []).find((alternative) => {
      const key = getImageIdentityKey(alternative.imageUrl);
      return (
        Boolean(key) &&
        !curatedFallbackKeys.has(key) &&
        !usedImageReferences.has(key)
      );
    });

    if (replacement) {
      const replacementKey = getImageIdentityKey(replacement.imageUrl);
      const nextTrend = trendWithImage(trend, replacement);
      accepted.push(nextTrend);
      if (replacementKey && !curatedFallbackKeys.has(replacementKey)) {
        usedImageReferences.set(replacementKey, {
          title: trend.title,
          imageUrl: replacement.imageUrl,
        });
      }
      decisions.push({
        candidateTitle: trend.title,
        candidateSlug: trend.slug,
        originalImageUrl: trend.imageUrl,
        originalImageKey: primaryKey,
        action: "swapped",
        chosenImageUrl: replacement.imageUrl,
        chosenImageKey: replacementKey,
        duplicateOfCardId: duplicateReference.cardId,
        duplicateOfTitle: duplicateReference.title,
        duplicateOfStatus: duplicateReference.status,
        reason: `Primary image duplicates "${duplicateReference.title}"; selected a non-duplicate alternative.`,
      });
      continue;
    }

    const nextTrend = trendWithFallbackImage(trend, fallbackImageUrl);
    accepted.push(nextTrend);
    decisions.push({
      candidateTitle: trend.title,
      candidateSlug: trend.slug,
      originalImageUrl: trend.imageUrl,
      originalImageKey: primaryKey,
      action: "fallback",
      chosenImageUrl: fallbackImageUrl,
      chosenImageKey: fallbackImageKey,
      duplicateOfCardId: duplicateReference.cardId,
      duplicateOfTitle: duplicateReference.title,
      duplicateOfStatus: duplicateReference.status,
      reason: `Primary image duplicates "${duplicateReference.title}" and no non-duplicate alternative image was available; used the curated default fallback.`,
    });
  }

  return { accepted, rejected, decisions };
}
