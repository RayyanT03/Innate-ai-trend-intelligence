import "server-only";

import type { BeautyDeepDiveData } from "@/types/deep-dive-beauty";
import { hashPrompt } from "@/lib/data";
import {
  HOME_AGENT_SDK_SECTION_IDS,
  type HomeAgentSdkSectionId,
} from "@/lib/home-agent-sdk-categories";
import {
  buildCategoryDeepDiveDataWithDebug,
  dedupeDeepDiveImages,
  type CategoryDeepDiveBuildOptions,
  extractInterestingMetricsFromClaim,
  getCategoryTrendBySlug,
  hydrateWithTimeoutFallback,
  type CategoryDeepDiveBuildResult,
  type CategoryDeepDiveDebugArtifact,
  type CategoryDeepDivePolicy,
} from "@/lib/category-deep-dive-builder-core";
import { discoverHomeCategoryTrendSupport } from "@/lib/category-deep-dive-support";
export {
  applyTrendSupportBackfillToTrend,
  buildCategoryTrendSupportQuery,
  buildTrendSupportBackfillManifest,
} from "@/lib/category-deep-dive-support";
import type { HydrateCitationImagesResult, SeedTrend } from "@/lib/trend-pipeline/providers/citation-image-hydration";
import { hydrateCitationImagesWithSummary } from "@/lib/trend-pipeline/providers/citation-image-hydration";
import type { EvidenceArticleRecord } from "@/lib/trend-evidence";
import { normalizeSourceName } from "@/lib/sources";

const PROMPT_HASH = hashPrompt(
  "home-category-deep-dive-builder:beauty-layout:citation-bounded:v1"
);
const HYDRATION_TIMEOUT_MS = Number(
  process.env.HOME_CATEGORY_DEEP_DIVE_HYDRATION_TIMEOUT_MS || 180_000
);

const HOME_POLICY: CategoryDeepDivePolicy = {
  strategicCategoryLabel: "Home",
  productImpactsSubtitle:
    "Articles that point most directly to product, vessel, or merchandising application.",
  isIndustryArticle(article: EvidenceArticleRecord): boolean {
    const source = normalizeSourceName(article.sourceName);
    const haystack = `${article.title} ${article.description}`.toLowerCase();
    return /wgsn|trend bible|future snoops|coloro|pantone|ambiente|dulux|benjamin moore|sherwin|little greene|farrow/.test(
      source
    ) || /report|forecast|trend|trade|palette|colour of the year|color of the year/.test(haystack);
  },
  isEditorialArticle(article: EvidenceArticleRecord): boolean {
    const source = normalizeSourceName(article.sourceName);
    return /cnn|npr|designboom|dezeen|wallpaper|livingetc|architectural digest|elle/.test(
      source
    );
  },
  isProductImpactArticle(article: EvidenceArticleRecord): boolean {
    const haystack = `${article.title} ${article.description} ${article.body.slice(0, 400)}`.toLowerCase();
    return /candle|diffuser|jar|vessel|glaze|ceramic|finish|packaging|homeware|tableware|gift/.test(
      haystack
    );
  },
};

export type HomeCategoryDeepDiveDebugArtifact =
  CategoryDeepDiveDebugArtifact<HomeAgentSdkSectionId>;
export type HomeCategoryDeepDiveBuildResult =
  CategoryDeepDiveBuildResult<HomeAgentSdkSectionId>;

const HOME_THEME_SECTION_IDS = ["sustained-themes", "emerging-themes"] as const;

async function getHomeAgentTrendBySlug(slug: string) {
  const found = await getCategoryTrendBySlug(slug, HOME_AGENT_SDK_SECTION_IDS, "home-overview");
  if (found) return found;
  // Also check theme section pools for promoted theme cards
  const themeFound = await getCategoryTrendBySlug(slug, HOME_THEME_SECTION_IDS, "home-overview");
  return themeFound ? { sectionId: themeFound.sectionId as unknown as HomeAgentSdkSectionId, trend: themeFound.trend } : null;
}

export async function hasHomeCategoryDeepDiveSlug(slug: string): Promise<boolean> {
  return Boolean(await getHomeAgentTrendBySlug(slug));
}

async function hydrateHomeCategoryDeepDive(
  seedTrends: SeedTrend[]
): Promise<HydrateCitationImagesResult> {
  // Keep Home aligned with the bounded citation-image timeout behavior used by
  // Beauty so one long Agent image pass cannot stall the full pilot/debug run.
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

export async function buildHomeCategoryDeepDiveDataWithDebug(
  slug: string
): Promise<HomeCategoryDeepDiveBuildResult | null> {
  const located = await getHomeAgentTrendBySlug(slug);
  if (!located) {
    return null;
  }

  return buildCategoryDeepDiveDataWithDebug({
    slug,
    category: "home",
    sectionId: located.sectionId,
    trend: located.trend,
    promptHash: PROMPT_HASH,
    policy: HOME_POLICY,
    hydrate: hydrateHomeCategoryDeepDive,
    discoverSupport: discoverHomeCategoryTrendSupport as CategoryDeepDiveBuildOptions<HomeAgentSdkSectionId>["discoverSupport"],
  });
}

export async function buildHomeCategoryDeepDiveData(
  slug: string
): Promise<BeautyDeepDiveData | null> {
  const result = await buildHomeCategoryDeepDiveDataWithDebug(slug);
  return result?.data || null;
}

export { dedupeDeepDiveImages, extractInterestingMetricsFromClaim };
