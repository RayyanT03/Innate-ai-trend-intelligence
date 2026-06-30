import type { HomeTrend, TrendImage } from "@/types/home";
import {
  isCuratedFallbackImageUrl,
  isRejectedPrimaryAuditImage,
} from "@/lib/image-quality-audit";
import {
  deriveSourceLabelFromUrl,
  isUnusableTrendImageCandidate,
} from "@/lib/image-sourcing";

interface EvidenceMergeOptions {
  allowCrossCategoryEvidence?: boolean;
}

const BEAUTY_DRIFT_PATTERN =
  /\b(beauty-and-personal-care|beauty-industry|beauty-trend|grooming|skincare|makeup|cosmetic)\b/;

function getHostname(url: string | null | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function isRetailerOwnedEvidence(url: string | null | undefined): boolean {
  const host = getHostname(url);
  return [
    "marksandspencer.com",
    "www.marksandspencer.com",
    "next.co.uk",
    "www.next.co.uk",
    "tesco.com",
    "www.tesco.com",
    "libertylondon.com",
    "www.libertylondon.com",
    "westelm.com",
    "www.westelm.com",
    "anthropologie.com",
    "www.anthropologie.com",
    "hm.com",
    "www2.hm.com",
  ].includes(host);
}

function isCrossCategoryHomeEvidence(url: string | null | undefined): boolean {
  if (!url) return false;
  const normalized = url.toLowerCase();
  return [
    "/beauty",
    "beauty-and-personal-care",
    "/skincare",
    "/makeup",
    "/cosmetic",
    "/grooming",
    "/haircare",
  ].some((pattern) => normalized.includes(pattern));
}

function shouldRejectCrossCategoryEvidence(
  url: string | null | undefined,
  options?: EvidenceMergeOptions
): boolean {
  if (options?.allowCrossCategoryEvidence) {
    return false;
  }
  return isCrossCategoryHomeEvidence(url);
}

function isHomepageUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.pathname === "/" || parsed.pathname === "";
  } catch {
    return false;
  }
}

function isPreferredTrendEvidence(url: string | null | undefined): boolean {
  const host = getHostname(url);
  return [
    "www.wgsn.com",
    "www.mintel.com",
    "store.mintel.com",
    "www.thefuturelaboratory.com",
    "www.trendbible.com",
    "www.futuresnoops.com",
    "www.elledecoration.co.uk",
    "www.livingetc.com",
    "www.architecturaldigest.com",
    "www.sightunseen.com",
    "www.yellowtrace.com.au",
    "www.worldofinteriors.com",
    "www.houseandgarden.co.uk",
    "www.homesandgardens.com",
    "ambiente.messefrankfurt.com",
    "www.maison-objet.com",
  ].includes(host);
}

function isWeakPrimaryEvidence(url: string | null | undefined): boolean {
  if (!url) return true;
  const normalized = url.toLowerCase();
  return (
    isCrossCategoryHomeEvidence(url) ||
    isRetailerOwnedEvidence(url) ||
    isHomepageUrl(url) ||
    normalized.includes("/online-shopping-behaviors-") ||
    normalized.includes("/market-report") ||
    normalized.includes("og_banner_generic")
  );
}

function isGenericImage(url: string | null | undefined): boolean {
  if (!url) return true;
  const normalized = url.toLowerCase();
  return (
    normalized.includes("og_banner_generic") ||
    normalized.includes("og-banner") ||
    normalized.includes("default") ||
    normalized.includes("placeholder")
  );
}

function isTacticalLeadEvidence(url: string | null | undefined): boolean {
  if (!url) return false;
  const normalized = url.toLowerCase();
  return (
    normalized.includes("/advice/") ||
    normalized.includes("what-is-smellmaxxing") ||
    normalized.includes("home-wellness-trends-2026") ||
    normalized.includes("calm-color-palette")
  );
}

function pickBestEvidenceUrl(urls: string[]): string | undefined {
  const ranked = [...new Set(urls.filter(Boolean))].sort((left, right) => {
    const leftScore =
      (isPreferredTrendEvidence(left) ? 10 : 0) -
      (isWeakPrimaryEvidence(left) ? 10 : 0) -
      (isTacticalLeadEvidence(left) ? 6 : 0);
    const rightScore =
      (isPreferredTrendEvidence(right) ? 10 : 0) -
      (isWeakPrimaryEvidence(right) ? 10 : 0) -
      (isTacticalLeadEvidence(right) ? 6 : 0);

    if (rightScore !== leftScore) {
      return rightScore - leftScore;
    }
    return 0;
  });

  return ranked[0];
}

function pickBestAlternativeImage(
  trend: HomeTrend,
  preferredSourceUrl?: string,
  options?: EvidenceMergeOptions
): TrendImage | undefined {
  const alternatives = trend.alternativeImages || [];
  return [...alternatives]
    .filter(
      (image) =>
        Boolean(image.imageUrl) &&
        !isRejectedPrimaryAuditImage(image) &&
        !isGenericImage(image.imageUrl) &&
        !isUnusableTrendImageCandidate(image.imageUrl, image.originUrl) &&
        !isWeakPrimaryEvidence(image.originUrl) &&
        !shouldRejectCrossCategoryEvidence(image.originUrl, options) &&
        !isTacticalLeadEvidence(image.originUrl)
    )
    .sort((left, right) => {
      const leftScore =
        (preferredSourceUrl && left.originUrl === preferredSourceUrl ? 20 : 0) +
        (isPreferredTrendEvidence(left.originUrl) ? 10 : 0) -
        (isWeakPrimaryEvidence(left.originUrl) ? 10 : 0);
      const rightScore =
        (preferredSourceUrl && right.originUrl === preferredSourceUrl ? 20 : 0) +
        (isPreferredTrendEvidence(right.originUrl) ? 10 : 0) -
        (isWeakPrimaryEvidence(right.originUrl) ? 10 : 0);

      return rightScore - leftScore;
    })[0];
}

export function promoteBestPrimaryImage(
  trend: HomeTrend,
  options?: EvidenceMergeOptions
): HomeTrend {
  const alternatives = trend.alternativeImages || [];
  const currentIsWeak =
    !trend.imageUrl ||
    trend.imageUrl.includes("example.com/missing-image.jpg") ||
    isGenericImage(trend.imageUrl) ||
    isUnusableTrendImageCandidate(trend.imageUrl, trend.sourceUrl);

  if (!currentIsWeak) {
    return trend;
  }

  const promoted =
    pickBestAlternativeImage(trend, trend.sourceUrl, options) ||
    alternatives.find(
      (image) =>
        !isRejectedPrimaryAuditImage(image) && !isGenericImage(image.imageUrl)
    );
  if (!promoted) {
    return trend;
  }

  return {
    ...trend,
    imageUrl: promoted.imageUrl,
    imageAlt: `${trend.title} visual`,
  };
}

function normalizeEvidenceUrlKey(url: string | null | undefined): string {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return url.trim();
  }
}

export function getCanonicalEvidenceUrls(
  trend: HomeTrend,
  options?: EvidenceMergeOptions
): string[] {
  return [trend.sourceUrl || "", ...(trend.citationUrls || [])].filter(
    (url, index, arr): url is string =>
      Boolean(url) &&
      !shouldRejectCrossCategoryEvidence(url, options) &&
      arr.findIndex(
        (candidate) =>
          normalizeEvidenceUrlKey(candidate) === normalizeEvidenceUrlKey(url)
      ) === index
  );
}

function getCanonicalEvidenceUrlSet(
  trend: HomeTrend,
  options?: EvidenceMergeOptions
): Set<string> {
  return new Set(
    getCanonicalEvidenceUrls(trend, options).map((url) =>
      normalizeEvidenceUrlKey(url)
    )
  );
}

function filterAlternativeImagesToCanonicalEvidence(
  alternativeImages: TrendImage[] | undefined,
  canonicalUrls: Set<string>
): TrendImage[] {
  if (!alternativeImages?.length) {
    return [];
  }

  return alternativeImages.filter((image, index, arr) => {
    const originKey = normalizeEvidenceUrlKey(image.originUrl);
    if (!originKey || !canonicalUrls.has(originKey)) {
      return false;
    }
    return (
      arr.findIndex(
        (candidate) =>
          candidate.imageUrl === image.imageUrl &&
          normalizeEvidenceUrlKey(candidate.originUrl) === originKey
      ) === index
    );
  });
}

function mergeAlternativeImages(
  canonicalTrend: HomeTrend,
  canonicalUrls: Set<string>,
  preferred: TrendImage[],
  secondary: TrendImage[]
): TrendImage[] {
  const merged = [...preferred, ...secondary];
  const result: TrendImage[] = [];
  const seen = new Set<string>();

  for (const image of merged) {
    const originKey = normalizeEvidenceUrlKey(image.originUrl);
    if (!originKey || !canonicalUrls.has(originKey)) {
      continue;
    }
    const identity = `${image.imageUrl}::${originKey}`;
    if (seen.has(identity)) {
      continue;
    }
    seen.add(identity);
    result.push(image);
  }

  return result.length > 0
    ? result
    : filterAlternativeImagesToCanonicalEvidence(
        canonicalTrend.alternativeImages,
        canonicalUrls
      );
}

export function mergeHydratedMediaPreservingCanonicalEvidence(
  canonicalTrend: HomeTrend,
  hydratedTrend: HomeTrend | undefined,
  options?: EvidenceMergeOptions
): HomeTrend {
  if (!hydratedTrend) {
    return canonicalTrend;
  }

  const canonicalUrls = getCanonicalEvidenceUrlSet(canonicalTrend, options);
  const canonicalAlternatives = filterAlternativeImagesToCanonicalEvidence(
    canonicalTrend.alternativeImages,
    canonicalUrls
  );
  const hydratedAlternatives = filterAlternativeImagesToCanonicalEvidence(
    hydratedTrend.alternativeImages,
    canonicalUrls
  );
  const mergedAlternatives = mergeAlternativeImages(
    canonicalTrend,
    canonicalUrls,
    hydratedAlternatives,
    canonicalAlternatives
  );

  const preferredHydratedPrimary = hydratedTrend.imageUrl
    ? isCuratedFallbackImageUrl(hydratedTrend.imageUrl) ||
      mergedAlternatives.some(
        (image) =>
          image.imageUrl === hydratedTrend.imageUrl &&
          !isRejectedPrimaryAuditImage(image)
      )
      ? hydratedTrend.imageUrl
      : undefined
    : undefined;
  const preferredAlternativePrimary = mergedAlternatives.find(
    (image) =>
      !isRejectedPrimaryAuditImage(image) && !isGenericImage(image.imageUrl)
  )?.imageUrl;
  const imageUrl =
    preferredHydratedPrimary ||
    preferredAlternativePrimary ||
    canonicalTrend.imageUrl;

  return {
    ...canonicalTrend,
    imageUrl,
    imageAlt: `${canonicalTrend.title} visual`,
    alternativeImages: mergedAlternatives,
    sourceVerifiedAt:
      hydratedTrend.sourceVerifiedAt || canonicalTrend.sourceVerifiedAt,
  };
}

export function normalizeWeakPrimaryTrend(trend: HomeTrend): HomeTrend {
  const citationUrls = [...new Set((trend.citationUrls || []).filter((url) => !isCrossCategoryHomeEvidence(url)))];
  const currentSourceUrl =
    trend.sourceUrl && !isCrossCategoryHomeEvidence(trend.sourceUrl)
      ? trend.sourceUrl
      : undefined;
  const preferredSourceUrl = pickBestEvidenceUrl([
    currentSourceUrl || "",
    ...citationUrls,
  ]);
  const preferredSourceLabel = preferredSourceUrl
    ? deriveSourceLabelFromUrl(preferredSourceUrl) || trend.source
    : trend.source;

  const currentImageWeak =
    !trend.imageUrl ||
    trend.imageUrl.includes("example.com/missing-image.jpg") ||
    isGenericImage(trend.imageUrl) ||
    isUnusableTrendImageCandidate(trend.imageUrl, trend.sourceUrl) ||
    isWeakPrimaryEvidence(trend.sourceUrl) ||
    isTacticalLeadEvidence(trend.sourceUrl);
  const preferredImage = currentImageWeak
    ? pickBestAlternativeImage(trend, preferredSourceUrl)
    : undefined;

  return {
    ...trend,
    source: preferredSourceLabel,
    sourceUrl: preferredSourceUrl || currentSourceUrl,
    citationUrls:
      preferredSourceUrl && citationUrls.includes(preferredSourceUrl)
        ? [preferredSourceUrl, ...citationUrls.filter((url) => url !== preferredSourceUrl)]
        : citationUrls,
    imageUrl: preferredImage?.imageUrl || trend.imageUrl,
    imageAlt: `${trend.title} visual`,
  };
}

function countSourceLabels(trends: HomeTrend[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const trend of trends) {
    const label = trend.source || "Unknown";
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  return counts;
}

export function collectPrimarySourceCandidates(trend: HomeTrend): string[] {
  return getCanonicalEvidenceUrls(trend);
}

function chooseAlternativePrimarySource(
  trend: HomeTrend,
  counts: Map<string, number>
): { sourceUrl: string; source: string; imageUrl?: string } | null {
  const currentLabel = trend.source || "Unknown";
  const currentCount = counts.get(currentLabel) || 0;
  const candidates = collectPrimarySourceCandidates(trend)
    .map((url) => {
      const source = deriveSourceLabelFromUrl(url);
      if (!source) return null;
      const labelCount = counts.get(source) || 0;
      const matchingImage = (trend.alternativeImages || []).find(
        (image) =>
          image.originUrl === url &&
          !isRejectedPrimaryAuditImage(image) &&
          !isGenericImage(image.imageUrl)
      );
      const score =
        (source !== currentLabel ? 20 : 0) +
        (labelCount === 0 ? 14 : 0) +
        (labelCount < currentCount ? 10 : 0) +
        (isPreferredTrendEvidence(url) ? 8 : 0) -
        (isWeakPrimaryEvidence(url) ? 12 : 0) -
        (isTacticalLeadEvidence(url) ? 8 : 0);
      return { sourceUrl: url, source, imageUrl: matchingImage?.imageUrl, score };
    })
    .filter(
      (
        candidate
      ): candidate is {
        sourceUrl: string;
        source: string;
        imageUrl: string | undefined;
        score: number;
      } => Boolean(candidate)
    )
    .sort((left, right) => right.score - left.score);

  if (candidates.length === 0) {
    return null;
  }

  const best = candidates[0];
  if (best.source === currentLabel && !isTacticalLeadEvidence(trend.sourceUrl)) {
    return null;
  }

  return {
    sourceUrl: best.sourceUrl,
    source: best.source,
    imageUrl: best.imageUrl,
  };
}

export function rebalanceSectionPrimarySources(trends: HomeTrend[]): HomeTrend[] {
  let next = [...trends];

  for (let pass = 0; pass < 3; pass += 1) {
    const counts = countSourceLabels(next);
    const uniqueLabels = counts.size;
    const hasOverrepresented = [...counts.values()].some((count) => count > 2);
    if (!hasOverrepresented && uniqueLabels >= 4) {
      break;
    }

    next = next.map((trend) => {
      const currentCount = counts.get(trend.source || "Unknown") || 0;
      if (
        currentCount <= 2 &&
        !isTacticalLeadEvidence(trend.sourceUrl) &&
        uniqueLabels >= 4
      ) {
        return trend;
      }

      const alternative = chooseAlternativePrimarySource(trend, counts);
      if (!alternative) {
        return trend;
      }

      const citationUrls = [
        alternative.sourceUrl,
        ...(trend.citationUrls || []).filter((url) => url !== alternative.sourceUrl),
      ];

      return {
        ...trend,
        source: alternative.source,
        sourceUrl: alternative.sourceUrl,
        citationUrls,
        imageUrl: alternative.imageUrl || trend.imageUrl,
        imageAlt: `${trend.title} visual`,
      };
    });
  }

  return next;
}

export function applyHomeSustainedPostProcess(trends: HomeTrend[]): HomeTrend[] {
  return rebalanceSectionPrimarySources(
    trends.map((trend) => normalizeWeakPrimaryTrend(promoteBestPrimaryImage(trend)))
  ).map((trend) => normalizeWeakPrimaryTrend(promoteBestPrimaryImage(trend)));
}

export function applyAgentSdkCategoryPostProcess(
  trends: HomeTrend[],
  options?: EvidenceMergeOptions
): HomeTrend[] {
  return trends.map((trend) => promoteBestPrimaryImage(trend, options));
}

export function detectHomeSustainedPostProcessDrift(trend: HomeTrend): string[] {
  const issues: string[] = [];
  const joined = [
    trend.title,
    trend.description,
    trend.source,
    trend.sourceUrl,
    trend.imageUrl,
    ...(trend.citationUrls || []),
    ...(trend.proofSummary || []).map((item) => item.claim),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (BEAUTY_DRIFT_PATTERN.test(joined)) {
    issues.push("contains beauty-category drift");
  }
  if (
    trend.sourceUrl &&
    /(smell-good|wellness-trends-2026|advice\/how-to)/.test(
      trend.sourceUrl.toLowerCase()
    )
  ) {
    issues.push("uses tactical lifestyle/advice coverage as lead evidence");
  }
  return issues;
}
