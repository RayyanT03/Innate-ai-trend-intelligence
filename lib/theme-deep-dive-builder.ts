import "server-only";

import type { HomeTrend, TrendImage } from "@/types/home";
import type {
  BeautyDeepDiveData,
  BeautyDeepDiveMetric,
  ThemeCategorySection,
  ThemeSupportingTrendCard,
} from "@/types/deep-dive-beauty";
import type { ThemeDraft, ThemeSynthesisResult } from "@/lib/theme-synthesis";
import { resolveThemeImages } from "@/lib/theme-synthesis";
import { getSectionData, getCardPool } from "@/lib/data";
import { hasGeneratedDeepDive } from "@/lib/data";
import { generateStructuredJSON } from "@/lib/openai";
import {
  collectEvidenceForUrls,
} from "@/lib/supplemental-evidence";
import type { EvidenceArticleRecord } from "@/lib/trend-evidence";
import {
  getCategoryTrendBySlug,
  extractInterestingMetricsFromClaim,
  dedupeDeepDiveImages,
  toCitationCard,
  sortArticlesForSections,
  selectSectionArticles,
  latestTimestamp,
  normalizeCitationArticle,
  collectArticleImages,
  type CategoryDeepDiveCategory,
  type LocatedCategoryTrend,
} from "@/lib/category-deep-dive-builder-core";
import {
  BEAUTY_AGENT_SDK_SECTION_IDS,
  getBeautyAgentSdkCategoryConfig,
  isBeautyAgentSdkSectionId,
} from "@/lib/beauty-agent-sdk-categories";
import {
  HOME_AGENT_SDK_SECTION_IDS,
  getHomeAgentSdkCategoryConfig,
  isHomeAgentSdkSectionId,
} from "@/lib/home-agent-sdk-categories";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ResolvedSupportingTrend {
  sectionId: string;
  trend: HomeTrend;
}

// ---------------------------------------------------------------------------
// 1. Theme draft lookup
// ---------------------------------------------------------------------------

async function getThemeDraftBySlug(
  slug: string,
  hub: "beauty" | "home"
): Promise<ThemeDraft | null> {
  const overviewCategory = `${hub}-overview` as const;
  const result = await getSectionData<ThemeSynthesisResult>(
    "draft-themes",
    overviewCategory
  );
  if (result?.data?.themes) {
    const found = result.data.themes.find((theme) => theme.themeId === slug);
    if (found) return found;
  }

  // Fallback: check theme card pools for promoted cards that aren't in draft-themes
  // (happens when theme cards are added via incremental refresh)
  for (const themeSection of ["sustained-themes", "emerging-themes"] as const) {
    const pool = await getCardPool(themeSection, overviewCategory);
    if (!pool) continue;
    const card = pool.cards.find((c) => c.status === "promoted" && c.slug === slug);
    if (!card) continue;

    // Build a synthetic ThemeDraft from the card data
    // Use all promoted category card slugs as potential supporting cards
    const sectionIds = hub === "beauty" ? BEAUTY_AGENT_SDK_SECTION_IDS : HOME_AGENT_SDK_SECTION_IDS;
    const allCategorySlugs: string[] = [];
    for (const sectionId of sectionIds) {
      const catPool = await getCardPool(sectionId as string, overviewCategory);
      if (catPool) {
        for (const c of catPool.cards) {
          if (c.status === "promoted") allCategorySlugs.push(c.slug);
        }
      }
    }

    return {
      themeId: slug,
      themeName: card.title,
      why: card.description,
      temporalTag: themeSection === "sustained-themes" ? "SUSTAINED" : "EMERGING",
      confidence: (card.confidence?.toUpperCase() as "HIGH" | "MEDIUM" | "LOW") || "MEDIUM",
      supportingCardSlugs: allCategorySlugs,
      supportingCardTitles: [],
      dimensions: {},
      thinIntelligence: false,
      status: "APPROVED",
      generatedAtUtc: card.addedAt || new Date().toISOString(),
    };
  }

  return null;
}

// ---------------------------------------------------------------------------
// 2. Resolve supporting trend cards from hub sections
// ---------------------------------------------------------------------------

async function resolveThemeSupportingTrends(
  themeDraft: ThemeDraft,
  sectionIds: readonly string[],
  overviewCategory: "home-overview" | "beauty-overview"
): Promise<ResolvedSupportingTrend[]> {
  const results = await Promise.all(
    themeDraft.supportingCardSlugs.map((cardSlug) =>
      getCategoryTrendBySlug(cardSlug, sectionIds, overviewCategory)
    )
  );
  return results.filter(
    (result): result is LocatedCategoryTrend<string> => result !== null
  );
}

// ---------------------------------------------------------------------------
// 3. Aggregate citation universe across all supporting trends
// ---------------------------------------------------------------------------

function buildAggregatedCitationUniverse(
  supportingTrends: ResolvedSupportingTrend[]
): string[] {
  const urls = new Set<string>();
  for (const { trend } of supportingTrends) {
    if (trend.sourceUrl) urls.add(trend.sourceUrl);
    for (const url of trend.citationUrls || []) {
      urls.add(url);
    }
  }
  return [...urls];
}

// ---------------------------------------------------------------------------
// 4. Build Key Sources from aggregated citations
// ---------------------------------------------------------------------------

async function buildThemeKeyProofPoints(
  supportingTrends: ResolvedSupportingTrend[],
  hub: CategoryDeepDiveCategory
): Promise<BeautyDeepDiveData["keyProofPoints"]> {
  const citationUniverse = buildAggregatedCitationUniverse(supportingTrends);
  if (citationUniverse.length === 0) {
    return {
      title: "Key Sources",
      subtitle: "Aggregated evidence from supporting trend cards.",
      timestamp: new Date().toISOString(),
      items: [],
    };
  }

  // Fetch evidence for the merged citation pool
  const fetched = await collectEvidenceForUrls({
    category: hub,
    urls: citationUniverse.slice(0, 30), // cap to avoid excessive fetching
    approvedOnly: false,
  });

  const fetchedByUrl = new Map(
    fetched.records.map((a) => [a.articleUrl, a] as const)
  );

  // Use the first supporting trend as a reference for proof matching fallback
  const referenceTrend = supportingTrends[0]?.trend;

  const orderedArticles = citationUniverse
    .map((url, index) =>
      normalizeCitationArticle(
        referenceTrend,
        url,
        index,
        hub,
        fetchedByUrl.get(url)
      )
    )
    .filter((a): a is EvidenceArticleRecord => Boolean(a));

  const sorted = sortArticlesForSections(orderedArticles);
  const usedUrls = new Set<string>();
  const selected = selectSectionArticles(
    sorted,
    usedUrls,
    () => true,
    Math.min(5, sorted.length)
  );

  return {
    title: "Key Sources",
    subtitle: "The strongest evidence across the supporting trend cards.",
    timestamp: latestTimestamp(selected),
    items: selected.map((article) => toCitationCard(article)),
  };
}

// ---------------------------------------------------------------------------
// 5. Build Market Dynamics from aggregated proofSummary
// ---------------------------------------------------------------------------

interface RawMetricCandidate extends BeautyDeepDiveMetric {
  priority: number;
  originalClaim: string;
  trendTitle: string;
}

function extractRawMetrics(
  supportingTrends: ResolvedSupportingTrend[]
): RawMetricCandidate[] {
  const allMetrics: RawMetricCandidate[] = [];
  const seenValues = new Set<string>();

  for (const { trend } of supportingTrends) {
    for (const proof of trend.proofSummary || []) {
      const candidates = extractInterestingMetricsFromClaim(proof.claim);
      for (const candidate of candidates) {
        const normalizedValue = candidate.value.toLowerCase().trim();
        if (seenValues.has(normalizedValue)) continue;
        seenValues.add(normalizedValue);

        allMetrics.push({
          label: candidate.labelHint,
          value: candidate.value,
          description: proof.claim.length > 160
            ? proof.claim.slice(0, 157) + "..."
            : proof.claim,
          sourceLabel: proof.source,
          asOf: proof.timestamp,
          citationUrls: trend.sourceUrl ? [trend.sourceUrl] : [],
          priority: candidate.priority,
          originalClaim: proof.claim,
          trendTitle: trend.title,
        });
      }
    }
  }

  allMetrics.sort((a, b) => b.priority - a.priority);
  return allMetrics.slice(0, 12);
}

async function polishMetricsWithLLM(
  themeName: string,
  themeWhy: string,
  rawMetrics: RawMetricCandidate[]
): Promise<BeautyDeepDiveMetric[]> {
  if (rawMetrics.length === 0) return [];

  const metricsForPrompt = rawMetrics.map((m, i) => ({
    index: i,
    value: m.value,
    trendTitle: m.trendTitle,
    sourceClaim: m.originalClaim,
    source: m.sourceLabel,
  }));

  interface PolishedMetric {
    index: number;
    label: string;
    description: string;
  }

  const polished = await generateStructuredJSON<PolishedMetric[]>({
    model: "claude-haiku-4-5-20251001",
    temperature: 0.2,
    maxTokens: 1200,
    systemPrompt:
      "You curate market statistics for a trend intelligence report. " +
      "A reader opening a deep-dive on this theme expects to see numbers about the theme's specific topic. " +
      "Remove any metric that would confuse or distract the reader — e.g., if the theme is about body spray formats, " +
      "ingredient growth statistics (pistachio, matcha) are off-topic even if sourced from the same article. " +
      "Keep only metrics the reader would expect. Rewrite labels (2-5 specific words) and descriptions (1 grounded sentence). " +
      "Return 4-6 metrics. JSON array only.",
    userPrompt:
      `Theme: "${themeName}"\n` +
      `What this theme covers: ${themeWhy}\n\n` +
      `Candidate metrics:\n${JSON.stringify(metricsForPrompt, null, 2)}\n\n` +
      `Return JSON: [{ "index": <number>, "label": "<label>", "description": "<sentence>" }]`,
  });

  // Only keep metrics the LLM selected (by index)
  const selectedIndices = new Set(polished.map((p) => p.index));
  const result: BeautyDeepDiveMetric[] = [];

  for (const p of polished) {
    const raw = rawMetrics[p.index];
    if (!raw) continue;
    const { priority: _p, originalClaim: _c, trendTitle: _t, ...metric } = raw;
    result.push({
      ...metric,
      label: p.label,
      description: p.description,
    });
  }

  return result;
}

async function buildThemeMarketDynamics(
  themeName: string,
  themeWhy: string,
  supportingTrends: ResolvedSupportingTrend[]
): Promise<BeautyDeepDiveData["marketDynamics"]> {
  const rawMetrics = extractRawMetrics(supportingTrends);

  let metrics: BeautyDeepDiveMetric[];
  try {
    metrics = await polishMetricsWithLLM(themeName, themeWhy, rawMetrics);
  } catch (error) {
    console.warn("[theme-deep-dive] Metric polish failed, using raw metrics:", error);
    metrics = rawMetrics.slice(0, 6).map(({ priority: _p, originalClaim: _c, trendTitle: _t, ...m }) => m);
  }

  return {
    title: "Market Dynamics",
    subtitle: "Quantitative signals aggregated from the supporting trend cards.",
    timestamp: new Date().toISOString(),
    metrics,
  };
}

// ---------------------------------------------------------------------------
// 6. Build category sections (grouped supporting trend cards)
// ---------------------------------------------------------------------------

async function buildThemeCategorySections(
  supportingTrends: ResolvedSupportingTrend[],
  hub: CategoryDeepDiveCategory
): Promise<ThemeCategorySection[]> {
  // Group by sectionId
  const groups = new Map<string, ResolvedSupportingTrend[]>();
  for (const item of supportingTrends) {
    const list = groups.get(item.sectionId) || [];
    list.push(item);
    groups.set(item.sectionId, list);
  }

  // Check deep dive readiness for all trends in parallel
  const allSlugs = supportingTrends.map((s) => s.trend.slug);
  const readinessEntries = await Promise.all(
    allSlugs.map(async (slug) =>
      [slug, await hasGeneratedDeepDive(hub, slug)] as const
    )
  );
  const readinessMap = new Map(readinessEntries);

  const sections: ThemeCategorySection[] = [];
  for (const [sectionId, trends] of groups) {
    // Look up category display title
    let categoryTitle: string;
    if (hub === "beauty" && isBeautyAgentSdkSectionId(sectionId)) {
      categoryTitle = getBeautyAgentSdkCategoryConfig(sectionId).sectionTitle;
    } else if (hub === "home" && isHomeAgentSdkSectionId(sectionId)) {
      categoryTitle = getHomeAgentSdkCategoryConfig(sectionId).sectionTitle;
    } else {
      // Fallback: humanize the section ID
      categoryTitle = sectionId
        .split("-")
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ");
    }

    const trendCards: ThemeSupportingTrendCard[] = trends.map(({ trend }) => ({
      title: trend.title,
      description: trend.description,
      slug: trend.slug,
      imageUrl: trend.imageUrl,
      imageAlt: trend.imageAlt || trend.title,
      alternativeImages: trend.alternativeImages,
      deepDiveHref: `/deep-dive/${hub}/${trend.slug}`,
      confidence: trend.confidence,
      hasGeneratedDeepDive: readinessMap.get(trend.slug) ?? false,
    }));

    sections.push({
      categoryId: sectionId,
      categoryTitle,
      trends: trendCards,
    });
  }

  // Sort: sections with more trends first
  sections.sort((a, b) => b.trends.length - a.trends.length);
  return sections;
}

// ---------------------------------------------------------------------------
// 7. Build Strategic So What from theme dimensions
// ---------------------------------------------------------------------------

function rawDimensionsFallback(themeDraft: ThemeDraft): string {
  const parts = Object.entries(themeDraft.dimensions)
    .filter(([, v]) => v)
    .map(([, value]) => value);
  const combined = parts.join(" ").replace(/\*\*/g, "");
  if (combined.length <= 250) return combined;
  return combined.slice(0, 247).replace(/\s+\S*$/, "") + "...";
}

async function buildThemeStrategicSoWhat(
  themeDraft: ThemeDraft
): Promise<BeautyDeepDiveData["strategicSoWhat"]> {
  let description: string;

  try {
    const dimensionsContext = Object.entries(themeDraft.dimensions)
      .filter(([, v]) => v)
      .map(([key, value]) => `${key}: ${value}`)
      .join("\n");

    const result = await generateStructuredJSON<{ description: string }>({
      model: "claude-haiku-4-5-20251001",
      temperature: 0.3,
      maxTokens: 500,
      systemPrompt:
        "You write concise strategic summaries for a beauty/home trend intelligence report. " +
        "No markdown formatting. Plain text only. Be direct and actionable.",
      userPrompt:
        `Write a 2-3 sentence strategic summary for this theme.\n\n` +
        `Theme: "${themeDraft.themeName}"\n` +
        `Why it matters: ${themeDraft.why}\n\n` +
        `Supporting dimensions:\n${dimensionsContext}\n\n` +
        `Return JSON: { "description": "<2-3 sentence plain text strategic summary>" }`,
    });

    description = result.description;
  } catch (error) {
    console.warn("[theme-deep-dive] Strategic summary polish failed:", error);
    description = rawDimensionsFallback(themeDraft);
  }

  return {
    title: "Strategic So What",
    description,
    takeawaysTitle: "Theme Intelligence",
    takeaways: [],
    timestamp: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// 8. Main orchestrator — hub-agnostic
// ---------------------------------------------------------------------------

async function buildThemeDeepDiveData(
  slug: string,
  hub: "beauty" | "home",
  sectionIds: readonly string[],
  overviewCategory: "home-overview" | "beauty-overview"
): Promise<BeautyDeepDiveData | null> {
  // 1. Find the theme draft
  const themeDraft = await getThemeDraftBySlug(slug, hub);
  if (!themeDraft) return null;

  // 2. Resolve supporting trends from hub sections
  const supportingTrends = await resolveThemeSupportingTrends(
    themeDraft,
    sectionIds,
    overviewCategory
  );
  if (supportingTrends.length === 0) return null;

  // 3. Build hero from theme
  // Build a titleToSlugMap for resolveThemeImages
  const titleToSlugMap = new Map<
    string,
    { slug: string; sectionId: string; imageUrl: string; alternativeImages: TrendImage[] }
  >();
  for (const { sectionId, trend } of supportingTrends) {
    titleToSlugMap.set(trend.title, {
      slug: trend.slug,
      sectionId,
      imageUrl: trend.imageUrl,
      alternativeImages: trend.alternativeImages || [],
    });
  }
  const { imageUrl: heroImageUrl, alternativeImages: heroAlternativeImages } =
    resolveThemeImages(themeDraft, titleToSlugMap);

  // 4. Build sections in parallel
  const [keyProofPoints, categorySections, marketDynamics, strategicSoWhat] =
    await Promise.all([
      buildThemeKeyProofPoints(supportingTrends, hub),
      buildThemeCategorySections(supportingTrends, hub),
      buildThemeMarketDynamics(themeDraft.themeName, themeDraft.why, supportingTrends),
      buildThemeStrategicSoWhat(themeDraft),
    ]);

  // 5. Determine hero quote — use the theme's OWN synthesized market evidence so the
  // pull-quote stays coherent with the theme. Borrowing the first supporting trend's top
  // proof (its article title/claim) produced off-topic quotes (e.g. a pistachio quote under
  // a biotech theme). Fall back to the theme's "why" synthesis.
  const themeMarketEvidence = themeDraft.dimensions?.market_evidence?.trim();
  const heroQuote = themeMarketEvidence || themeDraft.why;

  // Aggregate the supporting trends' citations so the hero is backed by the theme's real
  // sources (otherwise clicking the hero opened an empty "No citation links" panel).
  const heroCitationUrls = buildAggregatedCitationUniverse(supportingTrends).slice(0, 30);

  // 6. Assemble the final data
  const themeLabel =
    themeDraft.temporalTag === "SUSTAINED"
      ? "Sustained Theme"
      : "Emerging Theme";

  return {
    slug,
    category: hub,
    trendLabel: themeLabel,
    title: themeDraft.themeName,
    heroDescription: themeDraft.why,
    heroImageUrl: heroImageUrl || supportingTrends[0]?.trend?.imageUrl || "",
    heroImageAlt: themeDraft.themeName,
    heroAlternativeImages: heroAlternativeImages,
    heroQuote,
    heroCitationUrls,
    heroTimestamp: themeDraft.generatedAtUtc || new Date().toISOString(),

    keyProofPoints,
    marketDynamics,

    // Category-specific sections left empty for theme deep dives
    industryIntelligence: undefined,
    academicReports: undefined,
    pressNews: undefined,
    productImpacts: undefined,
    ingredientTrends: undefined,

    strategicSoWhat,

    isThemeDeepDive: true,
    categorySections,

    sectionGenerationMetadata: {
      keyProofPoints: {
        surface: "deep-dive",
        category: hub,
        sectionKey: "keyProofPoints",
        sourceCategory: hub,
        promptHash: `theme-deep-dive-builder:${slug}`,
        generatedAtUtc: new Date().toISOString(),
      },
      marketDynamics: {
        surface: "deep-dive",
        category: hub,
        sectionKey: "marketDynamics",
        sourceCategory: hub,
        promptHash: `theme-deep-dive-builder:${slug}`,
        generatedAtUtc: new Date().toISOString(),
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 9. Hub-specific wrappers
// ---------------------------------------------------------------------------

export async function buildBeautyThemeDeepDiveData(
  slug: string
): Promise<BeautyDeepDiveData | null> {
  return buildThemeDeepDiveData(
    slug,
    "beauty",
    BEAUTY_AGENT_SDK_SECTION_IDS,
    "beauty-overview"
  );
}

export async function buildHomeThemeDeepDiveData(
  slug: string
): Promise<BeautyDeepDiveData | null> {
  return buildThemeDeepDiveData(
    slug,
    "home",
    HOME_AGENT_SDK_SECTION_IDS,
    "home-overview"
  );
}
