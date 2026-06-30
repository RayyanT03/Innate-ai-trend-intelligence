import "server-only";

import { z } from "zod";
import { hashPrompt } from "@/lib/data";
import type {
  GroundedHubGenerationOptions,
  GroundedHubGenerationResult,
} from "@/lib/grounded-hub-generation";
import {
  getBeautyAgentSdkCategoryConfig,
  isBeautyAgentSdkSectionId,
  parseTrendCountRange,
  type BeautyAgentSdkSectionId,
} from "@/lib/beauty-agent-sdk-categories";
import {
  agentSdkOutputFormatInstructions,
  sharedMasterPrompt,
} from "@/lib/shared-prompts";
import { citationMetadataFromGeneratedEvidence } from "@/lib/incremental-refresh";
import {
  finalizeSharedAgentSdkHubSection,
  OptionalAgentStringArraySchema,
  OptionalAgentStringSchema,
  OptionalAgentUrlSchema,
  resolveCategoryImageHydrationOptions,
  runSharedAgentPrompt,
  unwrapSharedAgentTrendPayload,
} from "@/lib/trend-pipeline/providers/shared-agent-sdk-hub";
import type { SharedAgentTrend } from "@/lib/trend-pipeline/providers/shared-agent-sdk-hub";
import {
  applyAgentSdkCategoryPostProcess,
  mergeHydratedMediaPreservingCanonicalEvidence,
} from "@/lib/trend-pipeline/providers/home-sustained-postprocess";
import type { HomeTrend, TrendImage } from "@/types/home";
import type { HydratedTrendImages } from "@/lib/trend-pipeline/providers/citation-image-hydration";
import type { EvidencePreflightResult, ScrapeRefreshResult } from "@/lib/trend-evidence";
import type { TrendGenerationPolicy } from "@/lib/trend-policies";

const FlexibleTemporalTierSchema = z.union([
  z.enum(["SUSTAINED", "EMERGING", "POINT_IN_TIME"]),
  z.array(z.enum(["SUSTAINED", "EMERGING", "POINT_IN_TIME"])).min(1).max(3),
]);

const BeautyCategoryEvidenceItemSchema = z.object({
  source: z.string().min(1),
  url: z.string().url().nullable(),
  date: z.string().min(1),
  finding: z.string().min(1).optional(),
  extract: z.string().min(1).optional(),
}).refine(
  (item) => Boolean(item.finding || item.extract),
  { message: "Either 'finding' or 'extract' is required" }
);

export const BeautyCategoryAgentTrendSchema = z.object({
  trend_name: z.string().min(1),
  summary: z.string().min(1),
  evidence: z.array(BeautyCategoryEvidenceItemSchema).min(2),
  temporal_tier: FlexibleTemporalTierSchema,
  category: z.string().min(1),
  hub: z.enum(["HOME", "BEAUTY"]),
  retailer_tags: z.array(z.string()).min(1).optional(),
  confidence: z.enum(["HIGH", "MEDIUM", "LOW"]),
  so_what: z.string().min(1),
  image_url: OptionalAgentUrlSchema,
  badge: OptionalAgentStringSchema,
  quote: OptionalAgentStringSchema,
  status: OptionalAgentStringSchema,
  market_stats: OptionalAgentStringArraySchema,
  key_products_brands: OptionalAgentStringArraySchema,
  key_ingredients: OptionalAgentStringArraySchema,
});

type BeautyCategoryAgentTrend = z.infer<typeof BeautyCategoryAgentTrendSchema>;

function makeBeautyCategorySchema(sectionId: BeautyAgentSdkSectionId) {
  const { min, max } = parseTrendCountRange(
    getBeautyAgentSdkCategoryConfig(sectionId).trendCount
  );
  return z.array(BeautyCategoryAgentTrendSchema).min(min).max(max);
}

export function parseBeautyCategoryAgentTrends(
  payload: unknown,
  sectionId: BeautyAgentSdkSectionId
): BeautyCategoryAgentTrend[] {
  const rawTrends = unwrapSharedAgentTrendPayload(payload, z.array(z.unknown()));
  const { max } = parseTrendCountRange(
    getBeautyAgentSdkCategoryConfig(sectionId).trendCount
  );
  const accepted: BeautyCategoryAgentTrend[] = [];
  const rejectedMessages: string[] = [];

  rawTrends.forEach((trend, index) => {
    const parsed = BeautyCategoryAgentTrendSchema.safeParse(trend);
    if (parsed.success) {
      accepted.push(parsed.data);
      return;
    }

    rejectedMessages.push(`trend ${index}: ${parsed.error.message}`);
  });

  if (accepted.length === 0) {
    throw new Error(
      `Claude Agent SDK returned no valid Beauty category trends after evidence validation: ${rejectedMessages.slice(0, 3).join("; ")}`
    );
  }

  return accepted.slice(0, max);
}

function toConfidenceLabel(
  confidence: "HIGH" | "MEDIUM" | "LOW"
): "High" | "Medium" | "Low" {
  if (confidence === "HIGH") return "High";
  if (confidence === "MEDIUM") return "Medium";
  return "Low";
}

function slugifyTrend(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function getHostname(url: string | null | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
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

function isRetailerOwnedEvidence(url: string | null | undefined): boolean {
  const host = getHostname(url);
  return [
    "marksandspencer.com",
    "www.marksandspencer.com",
    "next.co.uk",
    "www.next.co.uk",
    "tesco.com",
    "www.tesco.com",
    "boots.com",
    "www.boots.com",
  ].includes(host);
}

function rankEvidenceItems(
  evidence: BeautyCategoryAgentTrend["evidence"]
): BeautyCategoryAgentTrend["evidence"] {
  return [...evidence].sort((left, right) => {
    const leftScore =
      (left.url && !isRetailerOwnedEvidence(left.url) && !isHomepageUrl(left.url)
        ? 4
        : 0) +
      (left.url && /cosmeticsbusiness|beautymatter|beautyindependent|mintel|wgsn|fragrantica|perfumesociety|britishbeautycouncil|cew|byrdie|allure|cosmeticsdesign|personalcareinsights|incidecoder|thedieline|spate/i.test(left.url)
        ? 6
        : 0);
    const rightScore =
      (right.url && !isRetailerOwnedEvidence(right.url) && !isHomepageUrl(right.url)
        ? 4
        : 0) +
      (right.url && /cosmeticsbusiness|beautymatter|beautyindependent|mintel|wgsn|fragrantica|perfumesociety|britishbeautycouncil|cew|byrdie|allure|cosmeticsdesign|personalcareinsights|incidecoder|thedieline|spate/i.test(right.url)
        ? 6
        : 0);
    return rightScore - leftScore;
  });
}

function mapEvidenceToProofSummary(
  evidence: BeautyCategoryAgentTrend["evidence"]
): NonNullable<HomeTrend["proofSummary"]> {
  return evidence.map((item) => ({
    type: "evidence",
    claim: item.finding || item.extract || "",
    source: item.source,
    timestamp: item.date,
  }));
}

function toTemporalTierLabel(
  value: BeautyCategoryAgentTrend["temporal_tier"]
): string {
  return Array.isArray(value) ? value[0] : value;
}

function buildVariantFieldFallbacks(
  sectionId: BeautyAgentSdkSectionId,
  trend: BeautyCategoryAgentTrend
): Pick<HomeTrend, "badge" | "quote" | "status"> {
  if (sectionId === "consumer-mindset") {
    const badge =
      trend.badge ||
      trend.trend_name
        .split(/\s+/)
        .slice(0, 2)
        .join(" ");
    return { badge };
  }

  if (sectionId === "retail-intelligence") {
    const status =
      trend.status ||
      (toTemporalTierLabel(trend.temporal_tier) === "SUSTAINED"
        ? "Steady State"
        : "Growth Phase");
    const quote =
      trend.quote ||
      trend.so_what.split(/[.!?]/)[0]?.trim() ||
      trend.summary.split(/[.!?]/)[0]?.trim() ||
      undefined;
    return { quote, status };
  }

  return {};
}

function buildTrendFromAgentTrend(
  sectionId: BeautyAgentSdkSectionId,
  trend: BeautyCategoryAgentTrend,
  index: number,
  hydratedImages: HydratedTrendImages | null
): HomeTrend {
  const rankedEvidence = rankEvidenceItems(trend.evidence);
  const citationUrls = [
    ...new Set(
      rankedEvidence
        .map((item) => item.url)
        .filter((value): value is string => Boolean(value))
    ),
  ];
  const citationImages: TrendImage[] = (hydratedImages?.citationImages ?? []).map(
    (image) => ({
      imageUrl: image.imageUrl,
      originUrl: image.citationUrl,
      provider: "claude-agent-sdk",
    })
  );

  const modelImage =
    trend.image_url && citationUrls[0]
      ? [
          {
            imageUrl: trend.image_url,
            originUrl: citationUrls[0],
            provider: "claude-agent-sdk",
          } satisfies TrendImage,
        ]
      : [];

  const alternativeImages = [...modelImage, ...citationImages].filter(
    (image, imageIndex, all) =>
      all.findIndex(
        (candidate) =>
          candidate.imageUrl === image.imageUrl &&
          candidate.originUrl === image.originUrl
      ) === imageIndex
  );

  const primaryImage = alternativeImages[0];
  const variantFields = buildVariantFieldFallbacks(sectionId, trend);

  return {
    title: trend.trend_name,
    description: trend.summary,
    source: rankedEvidence[0]?.source || trend.category,
    sourceUrl: citationUrls[0],
    citationUrls,
    citationMetadata: citationMetadataFromGeneratedEvidence(rankedEvidence),
    imageUrl: primaryImage?.imageUrl || "https://example.com/missing-image.jpg",
    imageAlt: `${trend.trend_name} visual`,
    alternativeImages,
    slug: slugifyTrend(trend.trend_name),
    whyItMatters: trend.so_what,
    confidence: toConfidenceLabel(trend.confidence),
    proofSummary: mapEvidenceToProofSummary(rankedEvidence),
    horizon: toTemporalTierLabel(trend.temporal_tier),
    rankWithinCategory: index + 1,
    ...variantFields,
  };
}

export function buildBeautyCategoryPrompt(
  sectionId: BeautyAgentSdkSectionId,
  promptOverride?: string,
  customInstructions?: string
): string {
  const config = getBeautyAgentSdkCategoryConfig(sectionId);
  const variantRequirements =
    sectionId === "consumer-mindset"
      ? '\nInclude an additional "badge" field: a short 1-3 word mindset label.'
      : sectionId === "retail-intelligence"
        ? '\nInclude additional "quote" and "status" fields for each object. "quote" should be one sharp sentence of retail strategy commentary. "status" should be a short market status label.'
        : "";
  const masterPrompt = sharedMasterPrompt("beauty");
  const outputInstructions = agentSdkOutputFormatInstructions("beauty").replace(
    /\n\s*"image_url": "url of lead image from source page, or null"/,
    ""
  );
  const executionGuardrails = `
EXECUTION RULES:
- Focus this step on trend discovery and evidence quality only.
- Do not spend time fetching or validating image URLs in the model step; downstream hydration handles images after the JSON is returned.
- Use WebSearch and WebFetch only as needed to establish strong article-level evidence.
- Stop once you have the required number of high-quality trend objects for this category.
- Prefer specific article/report URLs over homepages or listing pages.
- Include at least 3 distinct evidence URLs per trend and prefer 4-5 when available.`;
  const buildFromSectionPrompt = (sectionPrompt: string) =>
    `${masterPrompt}\n\n${sectionPrompt}\n\n${executionGuardrails}\n\n${outputInstructions}${variantRequirements}`;
  const base = buildFromSectionPrompt(config.prompt);
  const trimmedOverride = promptOverride?.trim();
  const withOverride = trimmedOverride
    ? trimmedOverride.includes(masterPrompt) ||
      trimmedOverride.includes(outputInstructions.trim())
      ? trimmedOverride
      : buildFromSectionPrompt(trimmedOverride)
    : base;
  if (!customInstructions?.trim()) {
    return withOverride;
  }
  return `${withOverride}\n\nAdditional instructions:\n${customInstructions.trim()}`;
}

function buildSyntheticPolicy(
  sectionId: BeautyAgentSdkSectionId,
  sourceGroups?: string[]
): TrendGenerationPolicy {
  return {
    surface: "hub",
    category: "beauty-overview",
    sourceCategory: "beauty",
    sectionKey: sectionId,
    retrievalMode: "hybrid",
    lookback: { unit: "month", value: 12 },
    freshnessMaxAgeDays: 45,
    defaultSourceGroups: sourceGroups && sourceGroups.length > 0
      ? [...new Set(sourceGroups)]
      : ["beautyTrade", "beautyBrands", "agencies", "social"],
    minArticleCount: 0,
    minDistinctSources: 4,
    minCitationsPerTrend: 3,
    articleSelectionLimit: 0,
    initialEvidencePerTrend: 4,
    finalEvidencePerTrend: 6,
    autoRefreshOnInsufficient: false,
    promptVariant: "strict-grounding",
  };
}

function buildSyntheticPreflight(): EvidencePreflightResult {
  return {
    sufficient: true,
    articleCount: 0,
    distinctSourceCount: 0,
    latestArticleDate: null,
    missingRequiredSources: [],
    sourceCoverage: [],
    refreshSourceNames: [],
    reasons: ["Agent SDK web-first beauty category generation"],
  };
}

function hasMinimumIncrementalEvidence(trend: HomeTrend): boolean {
  return new Set((trend.citationUrls || []).filter(Boolean)).size >= 2;
}

export function getBeautyCategoryValidationIssues(
  sectionId: BeautyAgentSdkSectionId,
  agentTrends: BeautyCategoryAgentTrend[],
  finalTrends: HomeTrend[],
  options: { allowDroppedTrends?: boolean } = {}
): string[] {
  const issues: string[] = [];

  if (!options.allowDroppedTrends && agentTrends.length !== finalTrends.length) {
    issues.push(
      `expected ${agentTrends.length} final trends but got ${finalTrends.length}`
    );
  }

  for (const trend of finalTrends) {
    if ((trend.citationUrls?.length || 0) < 2) {
      issues.push(`trend "${trend.title}" has fewer than 2 citations`);
    }
    if (!trend.sourceUrl) {
      issues.push(`trend "${trend.title}" is missing a primary source URL`);
    }
    if (!trend.imageUrl || trend.imageUrl.includes("example.com/missing-image.jpg")) {
      issues.push(`trend "${trend.title}" is missing a usable image`);
    }
    if (sectionId === "consumer-mindset" && !trend.badge) {
      issues.push(`mindset trend "${trend.title}" is missing a badge`);
    }
    if (sectionId === "retail-intelligence") {
      if (!trend.quote) {
        issues.push(`retail trend "${trend.title}" is missing a quote`);
      }
      if (!trend.status) {
        issues.push(`retail trend "${trend.title}" is missing a status`);
      }
    }
  }

  return issues;
}

function buildCanonicalDebugSection(
  sectionId: BeautyAgentSdkSectionId,
  agentTrends: BeautyCategoryAgentTrend[]
) {
  const config = getBeautyAgentSdkCategoryConfig(sectionId);
  return {
    id: sectionId,
    title: config.sectionTitle,
    subtitle: config.sectionSubtitle,
    variant: config.sectionVariant,
    trends: agentTrends.map((trend, index) =>
      buildTrendFromAgentTrend(sectionId, trend, index, null)
    ),
  };
}

export async function generateClaudeAgentSdkBeautyCategorySection(
  request: GroundedHubGenerationOptions
): Promise<GroundedHubGenerationResult> {
  if (!isBeautyAgentSdkSectionId(request.sectionId)) {
    throw new Error(`Unsupported Beauty category section: ${request.sectionId}`);
  }

  const sectionId = request.sectionId;
  const config = getBeautyAgentSdkCategoryConfig(sectionId);
  const prompt = buildBeautyCategoryPrompt(
    sectionId,
    request.promptOverride,
    request.customInstructions
  );
  const promptHash = hashPrompt(prompt);
  const model = request.model.startsWith("claude-")
    ? request.model
    : "claude-sonnet-4-6";

  const generationRun = await runSharedAgentPrompt<unknown>({
    prompt,
    schema: z.unknown(),
    model,
    allowedTools: ["WebSearch", "WebFetch"],
    maxBudgetUsd: 6,
    timeoutMs: 0,
    retries: 2,
    includeDebug: request.includeDebugData,
    clientApp: "innate-beauty-category-pilot/0.1",
    authMode: "oauth_only",
  });

  const agentTrends = parseBeautyCategoryAgentTrends(generationRun.parsed, sectionId);
  const debugGenerationOnly =
    request.includeDebugData &&
    request.allowInvalidOutput &&
    process.env.BEAUTY_CATEGORY_AGENT_DEBUG_MODE === "generate-only";

  if (debugGenerationOnly) {
    const sectionData = buildCanonicalDebugSection(sectionId, agentTrends);
    const validationIssues = getBeautyCategoryValidationIssues(
      sectionId,
      agentTrends,
      sectionData.trends
    );

    return {
      sectionData,
      promptHash,
      policy: buildSyntheticPolicy(sectionId, request.sourceGroups),
      preflight: buildSyntheticPreflight(),
      refreshResult: null,
      validationIssues,
      debug: {
        metadataArticles: [],
        metadataUniverseCount: 0,
        trendCandidates: [],
        evidencePacks: [],
        promptVariant: request.promptVariant || "strict-grounding",
        researchStrategy: "default-grounded",
        imageHydrationStrategy: "debug-generation-only",
        sdkDebug: generationRun.debug
          ? {
              stage: "generate-only-debug",
              sectionId,
              ...generationRun.debug,
              unwrappedAgentTrends: agentTrends,
              transformedSection: sectionData,
              validationIssues,
            }
          : undefined,
      },
    };
  }

  const finalized = await finalizeSharedAgentSdkHubSection({
    agentTrends: agentTrends as SharedAgentTrend[],
    model,
    sectionId,
    sectionTitle: config.sectionTitle,
    sectionSubtitle: config.sectionSubtitle,
    sectionVariant: config.sectionVariant,
    sourceCategory: "beauty",
    buildTrendFromAgentTrend: (trend, index, hydratedImages) =>
      buildTrendFromAgentTrend(
        sectionId,
        trend as BeautyCategoryAgentTrend,
        index,
        hydratedImages
      ),
    imageHydration: resolveCategoryImageHydrationOptions({
      generationMode: request.generationMode,
    }),
    mergeFallbackHydration: (canonicalTrend, hydratedTrend) =>
      mergeHydratedMediaPreservingCanonicalEvidence(
        canonicalTrend,
        hydratedTrend,
        { allowCrossCategoryEvidence: true }
      ),
    postProcessTrends: (trends) =>
      applyAgentSdkCategoryPostProcess(trends, {
        allowCrossCategoryEvidence: true,
      }),
    includeDebug: request.includeDebugData,
  });

  const sectionData = {
    ...finalized.sectionData,
    title: config.sectionTitle,
    subtitle: config.sectionSubtitle,
    variant: config.sectionVariant,
  };
  if (request.generationMode === "incremental") {
    sectionData.trends = sectionData.trends.filter(hasMinimumIncrementalEvidence);
  }
  const validationIssues = getBeautyCategoryValidationIssues(
    sectionId,
    agentTrends,
    sectionData.trends,
    { allowDroppedTrends: request.generationMode === "incremental" }
  );
  const refreshResult: ScrapeRefreshResult | null = null;

  return {
    sectionData,
    promptHash,
    policy: buildSyntheticPolicy(sectionId, request.sourceGroups),
    preflight: buildSyntheticPreflight(),
    refreshResult,
    validationIssues,
    debug: {
      metadataArticles: [],
      metadataUniverseCount: 0,
      trendCandidates: [],
      evidencePacks: [],
      promptVariant: request.promptVariant || "strict-grounding",
      researchStrategy: "default-grounded",
      imageHydrationStrategy:
        request.generationMode === "incremental"
          ? "incremental-fallback-only"
          : "agent-citation-hydration-plus-canonical-fallback",
      imageHydrationSummary:
        finalized.debug?.agentHydration &&
        typeof finalized.debug.agentHydration === "object" &&
        "validationSummary" in finalized.debug.agentHydration
          ? (finalized.debug.agentHydration as { validationSummary?: unknown })
              .validationSummary || null
          : null,
      sdkDebug: generationRun.debug
        ? {
            stage: "generate",
            sectionId,
            ...generationRun.debug,
            unwrappedAgentTrends: agentTrends,
            transformedSection: sectionData,
            validationIssues,
            finalizationDebug: finalized.debug,
          }
        : undefined,
    },
  };
}
