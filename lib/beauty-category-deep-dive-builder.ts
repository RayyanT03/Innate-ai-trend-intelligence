import "server-only";

import type { BeautyDeepDiveData } from "@/types/deep-dive-beauty";
import { hashPrompt } from "@/lib/data";
import {
  BEAUTY_AGENT_SDK_SECTION_IDS,
  type BeautyAgentSdkSectionId,
} from "@/lib/beauty-agent-sdk-categories";
import {
  buildCategoryDeepDiveDataWithDebug,
  getCategoryTrendBySlug,
  hydrateWithTimeoutFallback,
  type CategoryDeepDiveBuildOptions,
  type CategoryDeepDiveBuildResult,
  type CategoryDeepDiveDebugArtifact,
  type CategoryDeepDivePolicy,
} from "@/lib/category-deep-dive-builder-core";
import { discoverBeautyCategoryTrendSupport } from "@/lib/category-deep-dive-support";
import type { HydrateCitationImagesResult, SeedTrend } from "@/lib/trend-pipeline/providers/citation-image-hydration";
import { hydrateCitationImagesWithSummary } from "@/lib/trend-pipeline/providers/citation-image-hydration";
import type { EvidenceArticleRecord } from "@/lib/trend-evidence";
import { normalizeSourceName } from "@/lib/sources";

const PROMPT_HASH = hashPrompt(
  "beauty-category-deep-dive-builder:beauty-layout:citation-bounded:v1"
);
const HYDRATION_TIMEOUT_MS = Number(
  process.env.BEAUTY_CATEGORY_DEEP_DIVE_HYDRATION_TIMEOUT_MS || 180_000
);

const BEAUTY_POLICY: CategoryDeepDivePolicy = {
  strategicCategoryLabel: "Beauty",
  productImpactsSubtitle:
    "Articles that point most directly to product, format, or merchandising application.",
  isIndustryArticle(article: EvidenceArticleRecord): boolean {
    const source = normalizeSourceName(article.sourceName);
    const haystack = `${article.title} ${article.description}`.toLowerCase();
    return /mintel|wgsn|euromonitor|spate|beauty matter|beauty independent|cosmetics business|circana|nielsen/.test(
      source
    ) || /report|forecast|trend|trade|market|consumer|retail/.test(haystack);
  },
  isEditorialArticle(article: EvidenceArticleRecord): boolean {
    const source = normalizeSourceName(article.sourceName);
    return /vogue|who what wear|byrdie|allure|glossy|wwd|refinery29|hypebae|elle|cosmopolitan/.test(
      source
    );
  },
  isProductImpactArticle(article: EvidenceArticleRecord): boolean {
    const haystack = `${article.title} ${article.description} ${article.body.slice(0, 400)}`.toLowerCase();
    return /launch|format|fragrance|perfume|parfum|body mist|hair perfume|spray|refill|allergen|reformulation/.test(
      haystack
    );
  },
};

export type BeautyCategoryDeepDiveDebugArtifact =
  CategoryDeepDiveDebugArtifact<BeautyAgentSdkSectionId>;
export type BeautyCategoryDeepDiveBuildResult =
  CategoryDeepDiveBuildResult<BeautyAgentSdkSectionId>;

const BEAUTY_THEME_SECTION_IDS = ["sustained-themes", "emerging-themes"] as const;

async function getBeautyAgentTrendBySlug(slug: string) {
  const found = await getCategoryTrendBySlug(slug, BEAUTY_AGENT_SDK_SECTION_IDS, "beauty-overview");
  if (found) return found;
  // Also check theme section pools for promoted theme cards
  const themeFound = await getCategoryTrendBySlug(slug, BEAUTY_THEME_SECTION_IDS, "beauty-overview");
  return themeFound ? { sectionId: themeFound.sectionId as unknown as BeautyAgentSdkSectionId, trend: themeFound.trend } : null;
}

export async function hasBeautyCategoryDeepDiveSlug(slug: string): Promise<boolean> {
  return Boolean(await getBeautyAgentTrendBySlug(slug));
}

async function hydrateBeautyCategoryDeepDive(
  seedTrends: SeedTrend[]
): Promise<HydrateCitationImagesResult> {
  // The citation universe is already bounded and fetched before hydration. If
  // the optional Agent image pass hangs, finish the deep dive from first-party
  // citation-page images instead of blocking the rollout indefinitely.
  return hydrateWithTimeoutFallback({
    seedTrends,
    timeoutMs: HYDRATION_TIMEOUT_MS,
    hydrate: (nextSeedTrends) =>
      hydrateCitationImagesWithSummary({
        seedTrends: nextSeedTrends,
        repairOrder: ["agent", "webfetch"],
      }),
  });
}

export async function buildBeautyCategoryDeepDiveDataWithDebug(
  slug: string
): Promise<BeautyCategoryDeepDiveBuildResult | null> {
  const located = await getBeautyAgentTrendBySlug(slug);
  if (!located) {
    return null;
  }

  return buildCategoryDeepDiveDataWithDebug({
    slug,
    category: "beauty",
    sectionId: located.sectionId,
    trend: located.trend,
    promptHash: PROMPT_HASH,
    policy: BEAUTY_POLICY,
    hydrate: hydrateBeautyCategoryDeepDive,
    discoverSupport:
      discoverBeautyCategoryTrendSupport as CategoryDeepDiveBuildOptions<BeautyAgentSdkSectionId>["discoverSupport"],
  });
}

export async function buildBeautyCategoryDeepDiveData(
  slug: string
): Promise<BeautyDeepDiveData | null> {
  const result = await buildBeautyCategoryDeepDiveDataWithDebug(slug);
  return result?.data || null;
}
