import type { EvidenceArticleRecord } from "@/lib/trend-evidence";

export type HomeDeepDiveSectionKey =
  | "proofPoints"
  | "designSignals"
  | "lifestyle"
  | "newsMedia"
  | "retailerObservations"
  | "tradeShows"
  | "socialTrends"
  | "socialGallery"
  | "fragranceTrends";

type SectionPoolMode = "seed-or-expanded" | "explicit-only";

const HOME_DEEP_DIVE_SECTION_POOL_MODE: Record<HomeDeepDiveSectionKey, SectionPoolMode> = {
  proofPoints: "seed-or-expanded",
  designSignals: "seed-or-expanded",
  lifestyle: "seed-or-expanded",
  newsMedia: "explicit-only",
  retailerObservations: "explicit-only",
  tradeShows: "explicit-only",
  socialTrends: "explicit-only",
  socialGallery: "explicit-only",
  fragranceTrends: "explicit-only",
};

export function mergeHomeDeepDiveArticles(
  ...groups: EvidenceArticleRecord[][]
): EvidenceArticleRecord[] {
  const byUrl = new Map<string, EvidenceArticleRecord>();
  for (const group of groups) {
    for (const article of group) {
      if (!byUrl.has(article.articleUrl)) {
        byUrl.set(article.articleUrl, article);
      }
    }
  }
  return [...byUrl.values()];
}

export function resolveHomeSectionSeedArticles(
  citedArticles: EvidenceArticleRecord[],
  strongCitedArticles: EvidenceArticleRecord[]
): EvidenceArticleRecord[] {
  return strongCitedArticles.length >= 2 ? strongCitedArticles : citedArticles;
}

export function resolveHomeDeepDiveSectionPool(params: {
  sectionKey: HomeDeepDiveSectionKey;
  sectionSeedArticles: EvidenceArticleRecord[];
  primaryMatches: EvidenceArticleRecord[];
  allowExpandedSectionSearch: boolean;
  extraArticles?: EvidenceArticleRecord[];
}): EvidenceArticleRecord[] {
  const {
    sectionKey,
    sectionSeedArticles,
    primaryMatches,
    allowExpandedSectionSearch,
    extraArticles = [],
  } = params;

  if (HOME_DEEP_DIVE_SECTION_POOL_MODE[sectionKey] === "explicit-only") {
    return primaryMatches;
  }

  if (allowExpandedSectionSearch) {
    return mergeHomeDeepDiveArticles(sectionSeedArticles, primaryMatches, extraArticles);
  }

  return sectionSeedArticles;
}
