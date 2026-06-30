import "server-only";

/**
 * Beauty Agent SDK generation module — Skin & Body Science subcategories.
 *
 * Handles all beauty subcategories via config lookup from
 * data/prompts/beauty-agent-sdk-prompts.json.
 *
 * // TODO: consolidate with claude-agent-sdk-home-sustained.ts into shared module
 * Utilities are copied from the home sustained module because another agent is
 * actively editing that file. Once both stabilize, merge into a shared module.
 */

import { z } from "zod";
import path from "path";
import { readFile } from "fs/promises";
import { hashPrompt } from "@/lib/data";
import type {
  GroundedHubGenerationOptions,
  GroundedHubGenerationResult,
} from "@/lib/grounded-hub-generation";
import type { HomeTrend, HomeTrendSection, TrendImage } from "@/types/home";
import {
  type HydratedTrendImages,
} from "@/lib/trend-pipeline/providers/citation-image-hydration";
import { mergeHydratedMediaPreservingCanonicalEvidence } from "@/lib/trend-pipeline/providers/home-sustained-postprocess";
import { isRejectedPrimaryAuditImage } from "@/lib/image-quality-audit";
import {
  finalizeSharedAgentSdkHubSection,
  runSharedAgentPrompt,
  type SharedAgentTrend,
  unwrapSharedAgentTrendResponse,
} from "@/lib/trend-pipeline/providers/shared-agent-sdk-hub";

// ---------------------------------------------------------------------------
// Prompt config types + loader
// ---------------------------------------------------------------------------

interface BeautySubcategoryConfig {
  sectionTitle: string;
  sectionSubtitle: string;
  sectionVariant: "default" | "tinted" | "mindset" | "retailer";
  temporalTier: "SUSTAINED" | "EMERGING" | "POINT_IN_TIME";
  trendCount: number;
  prompt: string;
}

interface BeautyAgentSdkPrompts {
  outputFormatInstructions: string;
  subcategories: Record<string, BeautySubcategoryConfig>;
}

let cachedPrompts: BeautyAgentSdkPrompts | null = null;
let cachedMasterPrompt: string | null = null;

async function loadSharedMasterPrompt(): Promise<string> {
  if (cachedMasterPrompt) return cachedMasterPrompt;
  const filePath = path.join(
    process.cwd(),
    "data",
    "prompts",
    "shared-master-prompt.json"
  );
  const raw = await readFile(filePath, "utf-8");
  cachedMasterPrompt = (JSON.parse(raw) as { systemPrompt: string }).systemPrompt;
  return cachedMasterPrompt;
}

async function loadBeautyAgentSdkPrompts(): Promise<BeautyAgentSdkPrompts> {
  if (cachedPrompts) return cachedPrompts;
  const filePath = path.join(
    process.cwd(),
    "data",
    "prompts",
    "beauty-agent-sdk-prompts.json"
  );
  const raw = await readFile(filePath, "utf-8");
  cachedPrompts = JSON.parse(raw) as BeautyAgentSdkPrompts;
  return cachedPrompts;
}

export const BEAUTY_SKIN_BODY_SECTION_KEYS = [] as const;

export type BeautySkinBodySectionKey =
  (typeof BEAUTY_SKIN_BODY_SECTION_KEYS)[number];

// ---------------------------------------------------------------------------
// Utility helpers
// ---------------------------------------------------------------------------

function slugifyTrend(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function toConfidenceLabel(
  confidence: "HIGH" | "MEDIUM" | "LOW"
): "High" | "Medium" | "Low" {
  if (confidence === "HIGH") return "High";
  if (confidence === "MEDIUM") return "Medium";
  return "Low";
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

function isPreferredBeautyEvidence(url: string | null | undefined): boolean {
  const host = getHostname(url);
  return [
    "www.beautyindependent.com",
    "beautyindependent.com",
    "www.beautymatter.com",
    "beautymatter.com",
    "www.britishbeautycouncil.com",
    "britishbeautycouncil.com",
    "www.businessoffashion.com",
    "businessoffashion.com",
    "www.cosmeticsbusiness.com",
    "cosmeticsbusiness.com",
    "www.mintel.com",
    "store.mintel.com",
    "www.wgsn.com",
    "www.euromonitor.com",
    "www.cew.org",
    "cew.org",
    "www.byrdie.com",
    "byrdie.com",
    "www.glossy.co",
    "glossy.co",
    "www.spacenk.com",
    "spacenk.com",
    "www.cultbeauty.com",
    "cultbeauty.com",
    "www.sephora.co.uk",
    "sephora.co.uk",
  ].includes(host);
}

function rankEvidenceItems(
  evidence: SharedAgentTrend["evidence"]
): SharedAgentTrend["evidence"] {
  return [...evidence].sort((left, right) => {
    const leftScore =
      (isPreferredBeautyEvidence(left.url) ? 10 : 0) -
      (isRetailerOwnedEvidence(left.url) || isHomepageUrl(left.url) ? 10 : 0);
    const rightScore =
      (isPreferredBeautyEvidence(right.url) ? 10 : 0) -
      (isRetailerOwnedEvidence(right.url) || isHomepageUrl(right.url)
        ? 10
        : 0);
    return rightScore - leftScore;
  });
}

function mapEvidenceToProofSummary(
  evidence: SharedAgentTrend["evidence"]
): NonNullable<HomeTrend["proofSummary"]> {
  return evidence.map((item) => ({
    type: "evidence",
    claim: item.finding || item.extract || "",
    source: item.source,
    timestamp: item.date,
  }));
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

function promoteBestPrimaryImage(trend: HomeTrend): HomeTrend {
  const alternatives = trend.alternativeImages || [];
  const currentIsWeak =
    !trend.imageUrl ||
    trend.imageUrl.includes("example.com/missing-image.jpg") ||
    isGenericImage(trend.imageUrl);

  if (!currentIsWeak) return trend;

  const promoted = alternatives.find(
    (image) =>
      !isRejectedPrimaryAuditImage(image) && !isGenericImage(image.imageUrl)
  );
  if (!promoted) return trend;

  return {
    ...trend,
    imageUrl: promoted.imageUrl,
    imageAlt: `${trend.title} visual`,
  };
}

// ---------------------------------------------------------------------------
// Prompt assembly
// ---------------------------------------------------------------------------

async function buildBeautyDiscoveryPrompt(
  subcategoryKey: string,
  config: BeautyAgentSdkPrompts,
  customInstructions?: string
): Promise<string> {
  const subcategory = config.subcategories[subcategoryKey];
  if (!subcategory) {
    throw new Error(`Unknown beauty subcategory: ${subcategoryKey}`);
  }
  const masterPrompt = await loadSharedMasterPrompt();
  const base = `${masterPrompt}\n\n${subcategory.prompt}\n\n${config.outputFormatInstructions}`;
  if (!customInstructions?.trim()) return base;
  return `${base}\n\n${customInstructions.trim()}`;
}

// ---------------------------------------------------------------------------
// Trend building from agent output
// ---------------------------------------------------------------------------

function buildBeautyTrendFromAgentTrend(
  trend: SharedAgentTrend,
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
    (img) => ({
      imageUrl: img.imageUrl,
      originUrl: img.citationUrl,
      provider: "claude-agent-sdk",
    })
  );
  const primaryImage =
    hydratedImages?.heroImageUrl || citationImages[0]?.imageUrl;

  return {
    title: trend.trend_name,
    description: trend.summary,
    source: rankedEvidence[0]?.source || "Claude Agent SDK",
    imageUrl: primaryImage || "https://example.com/missing-image.jpg",
    imageAlt: primaryImage ? `${trend.trend_name} visual` : trend.trend_name,
    slug: slugifyTrend(trend.trend_name),
    sourceUrl: citationUrls[0],
    citationUrls,
    alternativeImages: citationImages,
    whyItMatters: trend.so_what,
    retailerLens: (trend.retailer_tags ?? []).map((retailer) => ({
      retailer,
      angle: `Relevant for ${retailer}`,
    })),
    horizon: (() => {
      const tier = Array.isArray(trend.temporal_tier) ? trend.temporal_tier[0] : trend.temporal_tier;
      return tier === "SUSTAINED" ? "2026-2028" : tier === "EMERGING" ? "12-18 months" : "0-3 months";
    })(),
    confidence: toConfidenceLabel(trend.confidence),
    proofSummary: mapEvidenceToProofSummary(rankedEvidence),
    notesForDeepDive: trend.summary,
    rankWithinCategory: index + 1,
  };
}

// ---------------------------------------------------------------------------
// Section finalization
// ---------------------------------------------------------------------------

async function finalizeBeautySectionFromAgentTrends({
  agentTrends,
  subcategoryKey,
  subcategoryConfig,
}: {
  agentTrends: SharedAgentTrend[];
  subcategoryKey: string;
  subcategoryConfig: BeautySubcategoryConfig;
}): Promise<HomeTrendSection> {
  const finalized = await finalizeSharedAgentSdkHubSection({
    agentTrends,
    model: "claude-sonnet-4-6",
    sectionId: subcategoryKey,
    sectionTitle: subcategoryConfig.sectionTitle,
    sectionSubtitle: subcategoryConfig.sectionSubtitle,
    sectionVariant: subcategoryConfig.sectionVariant,
    sourceCategory: "beauty",
    buildTrendFromAgentTrend: buildBeautyTrendFromAgentTrend,
    mergeFallbackHydration: mergeHydratedMediaPreservingCanonicalEvidence,
    postProcessTrends: (trends) => trends.map(promoteBestPrimaryImage),
    imageHydration: { enabled: true, repairOrder: ["agent", "webfetch"] },
    includeDebug: process.env.HOME_SUSTAINED_AGENT_DEBUG_CAPTURE === "1",
  });

  return finalized.sectionData;
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

export async function generateClaudeAgentSdkBeautySection(
  request: GroundedHubGenerationOptions
): Promise<GroundedHubGenerationResult> {
  const config = await loadBeautyAgentSdkPrompts();
  const subcategoryKey = request.sectionId;
  const subcategoryConfig = config.subcategories[subcategoryKey];

  if (!subcategoryConfig) {
    throw new Error(
      `Unknown beauty Agent SDK subcategory: ${subcategoryKey}. Valid keys: ${Object.keys(config.subcategories).join(", ")}`
    );
  }

  const model = "claude-sonnet-4-6";
  const prompt = await buildBeautyDiscoveryPrompt(
    subcategoryKey,
    config,
    request.customInstructions
  );
  const promptHash = hashPrompt(prompt);

  // Discovery: run Agent SDK with web tools, no timeout
  const discoveryRun = await runSharedAgentPrompt<unknown>({
      prompt,
      schema: z.unknown(),
      model,
      allowedTools: ["WebSearch", "WebFetch"],
      maxBudgetUsd: 6,
      timeoutMs: 0, // no timeout — SDK calls can run 30+ min
      includeDebug: process.env.HOME_SUSTAINED_AGENT_DEBUG_CAPTURE === "1",
      clientApp: "innate-beauty-trend-pilot/0.1",
    });
  const agentTrends = unwrapSharedAgentTrendResponse(
    discoveryRun.parsed,
    subcategoryConfig.trendCount
  );

  // Finalize: hydrate images, verify sources, build section
  const sectionData = await finalizeBeautySectionFromAgentTrends({
    agentTrends,
    subcategoryKey,
    subcategoryConfig,
  });

  return {
    sectionData,
    promptHash,
    policy: {
      surface: "hub",
      category: "beauty-skin-body",
      sourceCategory: "beauty",
      sectionKey: subcategoryKey,
      retrievalMode: "scraped",
      lookback: {
        unit: "month",
        value:
          subcategoryKey === "skin-uk-structural"
            ? 12
            : subcategoryKey === "skin-emerging"
              ? 3
              : 1,
      },
      freshnessMaxAgeDays: 30,
      defaultSourceGroups: [],
      usagePolicySections: ["*"],
      blockedSourceNames: [],
      minArticleCount: 0,
      minDistinctSources: 0,
      minCitationsPerTrend: 2,
      articleSelectionLimit: 0,
      initialEvidencePerTrend: 3,
      finalEvidencePerTrend: 5,
      autoRefreshOnInsufficient: false,
      refreshProfile: "none",
      refreshMaxSources: 0,
      promptVariant: "strict-grounding",
    },
    preflight: {
      sufficient: true,
      articleCount: 0,
      distinctSourceCount: 0,
      latestArticleDate: null,
      missingRequiredSources: [],
      sourceCoverage: [],
      refreshSourceNames: [],
      reasons: [],
    },
    refreshResult: null,
    validationIssues: [],
    debug: {
      metadataArticles: [],
      metadataUniverseCount: 0,
      trendCandidates: [],
      evidencePacks: [],
      promptVariant: "strict-grounding",
      researchStrategy: "default-grounded",
      imageHydrationStrategy: "citation-level-3-stage",
      sdkDebug: discoveryRun.debug
        ? {
            stage: "generate",
            ...discoveryRun.debug,
            unwrappedAgentTrends: agentTrends,
            transformedSection: sectionData,
          }
        : undefined,
    },
  };
}
