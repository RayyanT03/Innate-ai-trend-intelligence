import "server-only";

import { z } from "zod";
import SHARED_MASTER_PROMPT from "@/data/prompts/shared-master-prompt.json";
import { hashPrompt } from "@/lib/data";
import {
  getEvidencePreflight,
  getFilteredArticleMetadata,
  type EvidenceArticleMetadata,
  type EvidencePreflightResult,
  type ScrapeRefreshResult,
} from "@/lib/trend-evidence";
import { getTrendGenerationPolicy } from "@/lib/trend-policies";
import type {
  GroundedHubGenerationOptions,
  GroundedHubGenerationResult,
} from "@/lib/grounded-hub-generation";
import type { HomeTrend, HomeTrendSection, TrendImage } from "@/types/home";
import { HomeTrendSectionSchema } from "@/lib/schemas/home-overview";
import {
  deriveSourceLabelFromUrl,
  isUnusableTrendImageCandidate,
  sourceImagesForTrends,
} from "@/lib/image-sourcing";
import { isApprovedSourceUrl } from "@/lib/sources";
import { buildClaudeAgentSdkEnv } from "@/lib/trend-pipeline/providers/claude-agent-sdk-auth";
import { runClaudeViaCli } from "@/lib/trend-pipeline/providers/claude-cli-transport";
import {
  hydrateHomeSustainedImagesWithClaudeAgentSdk,
  type ClaudeHomeSustainedImageHydrationResult,
} from "@/lib/trend-pipeline/providers/claude-agent-sdk-home-sustained-image-hydration";
import {
  collectPrimarySourceCandidates,
  getCanonicalEvidenceUrls,
  applyHomeSustainedPostProcess,
  mergeHydratedMediaPreservingCanonicalEvidence,
  normalizeWeakPrimaryTrend,
  promoteBestPrimaryImage,
  rebalanceSectionPrimarySources,
} from "@/lib/trend-pipeline/providers/home-sustained-postprocess";
import { headValidateAgentSdkUrls } from "@/lib/source-verification";
import {
  finalizeSharedAgentSdkHubSection,
  runSharedAgentPrompt,
  type SharedAgentTrend,
  unwrapSharedAgentTrendResponse,
} from "@/lib/trend-pipeline/providers/shared-agent-sdk-hub";

type HomeSustainedImageHydrationStrategy =
  | "fallback-only"
  | "agent-batch-then-fallback";
type HomeSustainedDiscoveryMode = "web-first" | "local-evidence";
const BEAUTY_DRIFT_PATTERN =
  /\b(beauty-and-personal-care|beauty-industry|beauty-trend|grooming|skincare|makeup|cosmetic)\b/;

export const HOME_SUSTAINED_MASTER_PROMPT = SHARED_MASTER_PROMPT.systemPrompt;

export const HOME_SUSTAINED_SECTION_PROMPT = `You are preparing a 2-year look-ahead on structural shifts in how UK consumers design and experience their homes, for the brand's home fragrance range development.

Prioritise but search broadly beyond: WGSN lifestyle and interior forecasting, Future Laboratory, Trend Bible, futuresnoops.com, elledecoration.co.uk, livingetc.com, architecturaldigest.com, sightunseen.com, yellowtrace.com.au, worldofinteriors.co.uk, Ambiente 2026 trend report (ambiente.messefrankfurt.com/frankfurt/en/themen-events/trends.html), Maison&Objet trend reports.

Content published in the last 12 months. Identify 5 sustained interior and lifestyle macro trends that should shape home fragrance vessel design, colour direction, naming, and scent storytelling. For each: name the aesthetic, describe visual and cultural drivers (80 words max), list implications for home fragrance, flag whether currently mainstream or 12-18 months ahead.

OUTPUT FORMAT — return a JSON array only. No prose. No markdown fences. No preamble.
Each trend found is one object. Only include optional fields where genuinely relevant:
{
  "trend_name": "short evocative name — max 5 words",
  "summary": "2-3 plain sentences — what is happening and why it matters now",
  "evidence": [
    { "source": "publication name", "url": "url", "date": "date", "extract": "short genuine extract from this source" }
  ],
  "temporal_tier": ["SUSTAINED"],
  "category": "Fragrance",
  "hub": "HOME",
  "confidence": "HIGH or MEDIUM or LOW",
  "so_what": "1-2 sentences: what this trend means commercially for the brand — directional, not prescriptive",
  "market_stats": ["UK fragrance market grew 12% YoY (Mintel, 2025)"],
  "key_products_brands": ["Sol de Janeiro Cheirosa 62 Body Mist £18 — Boots"],
  "scent_direction": "Cool mineral, understated musk — skin-close and quiet",
  "image_url": "url or null"
}

FIELD RULES:
- evidence.extract — a genuine extract or close paraphrase, not just the article title. If paraphrasing, prefix with 'Summary:'
- market_stats — specific figures only. Never article counts.
- key_ingredients — Beauty hub only. Omit entirely for Home cards.
- scent_direction — Home hub only. Omit entirely for Beauty cards.
- key_products_brands, market_stats, key_ingredients, scent_direction — omit if not genuinely relevant to this specific trend.
- so_what — be directional, not prescriptive. Flag the opportunity area without specifying exact price points or product specs.
- image_url — editorial-quality images only. No logos, watermarks, screenshots, or low-resolution images. Return null if no good image found.
- If no relevant trends found, return []. Do not invent trends.`;

const EvidenceItemSchema = z.object({
  source: z.string().min(1),
  url: z.string().url().nullable(),
  date: z.string().min(1),
  finding: z.string().min(1).optional(),
  extract: z.string().min(1).optional(),
}).refine(
  (item) => Boolean(item.finding || item.extract),
  { message: "Either 'finding' or 'extract' is required" }
);

const AgentTrendSchema = z.object({
  trend_name: z.string().min(1),
  summary: z.string().min(1),
  evidence: z.array(EvidenceItemSchema).min(2),
  temporal_tier: z.union([
    z.enum(["SUSTAINED", "EMERGING", "POINT_IN_TIME"]),
    z.array(z.enum(["SUSTAINED", "EMERGING", "POINT_IN_TIME"])).min(1).max(3),
  ]),
  category: z.string().min(1),
  hub: z.enum(["HOME", "BEAUTY"]),
  retailer_tags: z.array(z.string()).min(1).optional(),
  confidence: z.enum(["HIGH", "MEDIUM", "LOW"]),
  so_what: z.string().min(1),
});

const AgentTrendArraySchema = z.array(AgentTrendSchema).min(5).max(5);
const RemediationHomeTrendSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  source: z.string().min(1).optional(),
  sourceUrl: z.string().url().optional(),
  citationUrls: z.array(z.string().url()).optional(),
  imageUrl: z.string().url().optional(),
  whyItMatters: z.string().optional(),
  confidence: z.enum(["High", "Medium", "Low"]).optional(),
});
const RemediationHomeTrendArraySchema = z
  .array(RemediationHomeTrendSchema)
  .min(5)
  .max(5);
function unwrapAgentTrendResponse(payload: unknown): z.infer<typeof AgentTrendArraySchema> {
  if (Array.isArray(payload)) {
    return AgentTrendArraySchema.parse(payload);
  }

  if (payload && typeof payload === "object") {
    const objectPayload = payload as Record<string, unknown>;

    if (Array.isArray(objectPayload.trends)) {
      return AgentTrendArraySchema.parse(objectPayload.trends);
    }

    if (
      objectPayload.section &&
      typeof objectPayload.section === "object" &&
      objectPayload.section !== null &&
      Array.isArray((objectPayload.section as Record<string, unknown>).trends)
    ) {
      return AgentTrendArraySchema.parse(
        (objectPayload.section as Record<string, unknown>).trends
      );
    }

    for (const value of Object.values(objectPayload)) {
      if (Array.isArray(value)) {
        return AgentTrendArraySchema.parse(value);
      }
      if (value && typeof value === "object" && Array.isArray((value as Record<string, unknown>).trends)) {
        return AgentTrendArraySchema.parse(
          (value as Record<string, unknown>).trends
        );
      }
    }
  }

  let preview = "";
  try {
    preview = JSON.stringify(payload).slice(0, 1200);
  } catch {
    preview = String(payload);
  }
  throw new Error(`Claude Agent SDK returned no recognizable trend array payload: ${preview}`);
}

function resolveClaudeModel(model: string): string {
  return model.startsWith("claude-") ? model : "claude-sonnet-4-6";
}

function resolveImageHydrationStrategy(): HomeSustainedImageHydrationStrategy {
  return process.env.HOME_SUSTAINED_AGENT_IMAGE_STRATEGY === "agent-batch"
    ? "agent-batch-then-fallback"
    : "fallback-only";
}

function resolveDiscoveryMode(): HomeSustainedDiscoveryMode {
  return process.env.HOME_SUSTAINED_AGENT_DISCOVERY_MODE === "local-evidence"
    ? "local-evidence"
    : "web-first";
}

function resolveDiscoveryTimeoutMs(discoveryMode: HomeSustainedDiscoveryMode): number {
  if (process.env.HOME_SUSTAINED_AGENT_TIMEOUT_MS === "0") {
    return 0;
  }
  const configured = Number(process.env.HOME_SUSTAINED_AGENT_TIMEOUT_MS || "");
  if (Number.isFinite(configured) && configured > 0) {
    return configured;
  }
  return discoveryMode === "web-first" ? 0 : 3 * 60_000;
}

function toConfidenceLabel(confidence: "HIGH" | "MEDIUM" | "LOW"): "High" | "Medium" | "Low" {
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

function rankEvidenceItems(
  evidence: z.infer<typeof EvidenceItemSchema>[]
): z.infer<typeof EvidenceItemSchema>[] {
  return [...evidence].sort((left, right) => {
    const leftScore =
      (isPreferredTrendEvidence(left.url) ? 10 : 0) -
      (isWeakPrimaryEvidence(left.url) ? 10 : 0);
    const rightScore =
      (isPreferredTrendEvidence(right.url) ? 10 : 0) -
      (isWeakPrimaryEvidence(right.url) ? 10 : 0);

    if (rightScore !== leftScore) {
      return rightScore - leftScore;
    }
    return 0;
  });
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

function getCanonicalEvidenceUrlSet(trend: HomeTrend): Set<string> {
  return new Set(getCanonicalEvidenceUrls(trend).map((url) => normalizeEvidenceUrlKey(url)));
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
    if (result.length >= 6) {
      break;
    }
  }

  return result.length > 0
    ? result
    : filterAlternativeImagesToCanonicalEvidence(
        canonicalTrend.alternativeImages,
        canonicalUrls
      );
}

function buildTrendEvidenceSnapshot(trend: HomeTrend) {
  return {
    title: trend.title,
    source: trend.source,
    sourceUrl: trend.sourceUrl,
    citationUrls: trend.citationUrls || [],
    imageUrl: trend.imageUrl,
    alternativeImages: (trend.alternativeImages || []).map((image) => ({
      imageUrl: image.imageUrl,
      originUrl: image.originUrl,
      provider: image.provider,
    })),
  };
}

function buildEvidenceDiff(before: HomeTrend, after: HomeTrend) {
  return {
    title: before.title,
    canonicalSourceUrl: before.sourceUrl,
    finalSourceUrl: after.sourceUrl,
    canonicalCitationUrls: before.citationUrls || [],
    finalCitationUrls: after.citationUrls || [],
    canonicalAlternativeImageOrigins: (before.alternativeImages || []).map(
      (image) => image.originUrl
    ),
    finalAlternativeImageOrigins: (after.alternativeImages || []).map(
      (image) => image.originUrl
    ),
  };
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  if (timeoutMs <= 0) {
    return promise;
  }
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

function getClaudeAgentSdkErrorMessage(result: {
  is_error: boolean;
  errors?: string[];
}): string {
  if (result.is_error && Array.isArray(result.errors) && result.errors.length > 0) {
    return result.errors.join("; ");
  }
  return "unknown error";
}

function getClaudeAgentSdkResultText(result: {
  is_error: boolean;
  result?: string;
}): string {
  if (!result.is_error && typeof result.result === "string") {
    return result.result.trim();
  }
  return "";
}

function extractStructuredJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```json\s*([\s\S]*?)\s*```/i)?.[1]?.trim();
  const candidates = [fenced, trimmed].filter((value): value is string => Boolean(value));

  const arrayStart = trimmed.indexOf("[");
  const arrayEnd = trimmed.lastIndexOf("]");
  if (arrayStart >= 0 && arrayEnd > arrayStart) {
    candidates.push(trimmed.slice(arrayStart, arrayEnd + 1).trim());
  }

  const objectStart = trimmed.indexOf("{");
  const objectEnd = trimmed.lastIndexOf("}");
  if (objectStart >= 0 && objectEnd > objectStart) {
    candidates.push(trimmed.slice(objectStart, objectEnd + 1).trim());
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      continue;
    }
  }

  throw new Error("Claude Agent SDK returned no parseable JSON payload");
}

type AgentPromptDebugRecord = {
  prompt: string;
  model: string;
  allowedTools: string[];
  totalCostUsd: number | null;
  durationMs: number | null;
  numTurns: number | null;
  stopReason: string | null;
  rawResultText: string;
  parsedPayload: unknown;
  sdkResultSummary: Record<string, unknown>;
};

type AgentPromptExecution<T> = {
  parsed: T;
  debug?: AgentPromptDebugRecord;
};

function isDebugCaptureEnabled(): boolean {
  return process.env.HOME_SUSTAINED_AGENT_DEBUG_CAPTURE === "1";
}

function buildSdkResultSummary(result: {
  subtype?: string;
  is_error: boolean;
  total_cost_usd?: number;
  duration_ms?: number;
  num_turns?: number;
  stop_reason?: string | null;
  errors?: string[];
}): Record<string, unknown> {
  return {
    subtype: result.subtype ?? null,
    isError: result.is_error,
    totalCostUsd:
      typeof result.total_cost_usd === "number" ? result.total_cost_usd : null,
    durationMs: typeof result.duration_ms === "number" ? result.duration_ms : null,
    numTurns: typeof result.num_turns === "number" ? result.num_turns : null,
    stopReason: result.stop_reason ?? null,
    errors: Array.isArray(result.errors) ? result.errors : [],
  };
}

async function runAgentPrompt<T>({
  prompt,
  schema,
  model,
  allowedTools,
  maxBudgetUsd = 3,
  timeoutMs = 8 * 60_000,
  retries = 2,
}: {
  prompt: string;
  schema: z.ZodType<T>;
  model: string;
  allowedTools: string[];
  maxBudgetUsd?: number;
  timeoutMs?: number;
  retries?: number;
}): Promise<AgentPromptExecution<T>> {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const result = await withTimeout(
        runClaudeViaCli({
          prompt,
          model,
          env: buildClaudeAgentSdkEnv("innate-home-trend-pilot/0.1"),
          allowedTools,
          maxBudgetUsd,
        }),
        timeoutMs,
        "Claude Agent SDK prompt"
      );

      if (result.is_error) {
        console.error(
          "[agent-sdk] home-sustained prompt returned is_error:",
          JSON.stringify(buildSdkResultSummary(result))
        );
        throw new Error(getClaudeAgentSdkErrorMessage(result));
      }

      if (typeof result.total_cost_usd === "number" && result.total_cost_usd > maxBudgetUsd) {
        throw new Error(
          `Claude Agent SDK exceeded budget cap (${result.total_cost_usd.toFixed(3)} > ${maxBudgetUsd.toFixed(3)})`
        );
      }

      const outputText = getClaudeAgentSdkResultText(result);
      if (!outputText) {
        throw new Error("Claude Agent SDK returned empty output");
      }

      const parsedPayload = extractStructuredJson(outputText);

      return {
        parsed: schema.parse(parsedPayload),
        debug: isDebugCaptureEnabled()
          ? {
              prompt,
              model,
              allowedTools,
              totalCostUsd:
                typeof result.total_cost_usd === "number"
                  ? result.total_cost_usd
                  : null,
              durationMs:
                typeof result.duration_ms === "number"
                  ? result.duration_ms
                  : null,
              numTurns:
                typeof result.num_turns === "number" ? result.num_turns : null,
              stopReason: result.stop_reason ?? null,
              rawResultText: outputText,
              parsedPayload,
              sdkResultSummary: buildSdkResultSummary(result),
            }
          : undefined,
      };
    } catch (error) {
      console.error(
        `[agent-sdk] home-sustained prompt attempt ${attempt + 1}/${retries + 1} failed:`,
        error instanceof Error ? error.stack || error.message : error
      );
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 5000 * (attempt + 1)));
        continue;
      }
      throw error;
    }
  }
  throw new Error("Claude Agent SDK prompt failed after retries");
}

function buildDiscoveryPrompt(
  promptOverride?: string,
  customInstructions?: string
): string {
  const basePrompt =
    promptOverride ||
    `${HOME_SUSTAINED_MASTER_PROMPT}\n\n${HOME_SUSTAINED_SECTION_PROMPT}`;
  if (!customInstructions?.trim()) {
    return basePrompt;
  }
  return `${basePrompt}\n\n${customInstructions.trim()}`;
}

function buildLocalEvidenceDiscoveryPrompt(
  metadataArticles: EvidenceArticleMetadata[],
  promptOverride?: string,
  customInstructions?: string
): string {
  const basePrompt =
    promptOverride ||
    `${HOME_SUSTAINED_MASTER_PROMPT}\n\n${HOME_SUSTAINED_SECTION_PROMPT}`;
  const executionGuidance = `Execution rules:
- Use the bounded Home evidence universe below as the primary source of truth for this run.
- Do not invent sources, dates, or findings.
- Prefer cross-source patterns over one-off article ideas.
- Every evidence URL must be a specific article, report, or trend page, never a homepage or generic category page.
- Avoid retailer-owned pages as the lead evidence when editorial, forecasting, or trade sources are available.
- Prefer 3+ non-retailer evidence URLs per trend when the bounded universe supports it.
- Return the JSON array as soon as you have enough high-confidence support.`;
  const prompt = `${basePrompt}\n\n${executionGuidance}\n\nBounded Home evidence universe:\n${formatMetadataUniverse(metadataArticles)}`;
  if (!customInstructions?.trim()) {
    return prompt;
  }
  return `${prompt}\n\nAdditional instructions:\n${customInstructions.trim()}`;
}

function formatMetadataUniverse(metadataArticles: EvidenceArticleMetadata[]): string {
  return metadataArticles
    .map(
      (article) =>
        `- [${article.id}] ${article.sourceName} | ${article.effectiveDate || "undated"} | ${article.title}\n  URL: ${article.articleUrl}\n  Description: ${article.description || "n/a"}`
    )
    .join("\n");
}

function filterSustainedMetadataUniverse(
  metadataArticles: EvidenceArticleMetadata[]
): EvidenceArticleMetadata[] {
  const filtered = metadataArticles.filter(
    (article) =>
      !isRetailerOwnedEvidence(article.articleUrl) && !isHomepageUrl(article.articleUrl)
  );

  return filtered.length >= Math.min(24, metadataArticles.length)
    ? filtered
    : metadataArticles;
}

function mapEvidenceToProofSummary(
  evidence: z.infer<typeof EvidenceItemSchema>[]
): NonNullable<HomeTrend["proofSummary"]> {
  return evidence.map((item) => ({
    type: "evidence",
    claim: item.finding || item.extract || "",
    source: item.source,
    timestamp: item.date,
  }));
}

function buildHomeTrendFromRemediationTrend(
  trend: z.infer<typeof RemediationHomeTrendSchema>,
  index: number
): HomeTrend {
  const citationUrls = [...new Set(trend.citationUrls || (trend.sourceUrl ? [trend.sourceUrl] : []))];

  return {
    title: trend.title,
    description: trend.description,
    source: trend.source || "Claude Agent SDK",
    imageUrl: trend.imageUrl || "https://example.com/missing-image.jpg",
    imageAlt: `${trend.title} visual`,
    slug: slugifyTrend(trend.title),
    sourceUrl: trend.sourceUrl || citationUrls[0],
    citationUrls,
    alternativeImages: [],
    whyItMatters: trend.whyItMatters || trend.description,
    retailerLens: [],
    horizon: "2026-2028",
    confidence: trend.confidence || "Medium",
    proofSummary: [],
    notesForDeepDive: trend.description,
    rankWithinCategory: index + 1,
  };
}

async function finalizeHomeSustainedSectionFromPrebuiltTrends(
  preliminaryTrends: HomeTrend[]
): Promise<{
  sectionData: HomeTrendSection;
  debug?: Record<string, unknown>;
}> {
  const canonicalPreliminaryTrends: HomeTrend[] = preliminaryTrends.map((trend) => ({
    ...trend,
    citationUrls: [...(trend.citationUrls || [])],
    alternativeImages: [...(trend.alternativeImages || [])],
  }));
  let trends = canonicalPreliminaryTrends;
  let fallbackHydrationDebug: {
    seededTrends: ReturnType<typeof buildTrendEvidenceSnapshot>[];
    hydratedTrends: ReturnType<typeof buildTrendEvidenceSnapshot>[];
  } | null = null;
  let finalFallbackHydrationDebug: {
    seededTrends: ReturnType<typeof buildTrendEvidenceSnapshot>[];
    hydratedTrends: ReturnType<typeof buildTrendEvidenceSnapshot>[];
  } | null = null;

  const missingImages = trends.some(
    (trend) =>
      !trend.imageUrl ||
      trend.imageUrl.includes("example.com/missing-image.jpg") ||
      (trend.alternativeImages?.length || 0) < 2
  );
  if (missingImages) {
    const fallbackHydrated = await sourceImagesForTrends(trends, "home", {
      sectionId: "sustained",
    });
    trends = trends.map((trend, index) =>
      mergeHydratedMediaPreservingCanonicalEvidence(trend, fallbackHydrated[index])
    );
    if (isDebugCaptureEnabled()) {
      fallbackHydrationDebug = {
        seededTrends: canonicalPreliminaryTrends.map(buildTrendEvidenceSnapshot),
        hydratedTrends: trends.map(buildTrendEvidenceSnapshot),
      };
    }
  }

  trends = trends.map((trend) => normalizeWeakPrimaryTrend(promoteBestPrimaryImage(trend)));

  const preliminarySectionData = HomeTrendSectionSchema.parse({
    id: "sustained",
    title: "Sustained Trends - Interior & Lifestyle",
    subtitle: "Home Interior Macro Trends 2026-2028",
    variant: "default",
    trends,
  }) as HomeTrendSection;

  // HEAD-only validation — preserve Agent SDK evidence URLs, just prune dead links
  const verifiedSectionData = await headValidateAgentSdkUrls(
    preliminarySectionData
  );
  const sourceChanged = haveTrendSourcesChanged(
    preliminarySectionData.trends,
    verifiedSectionData.trends
  );
  const needsFinalImageHydration =
    sourceChanged ||
    verifiedSectionData.trends.some(
      (trend) =>
        !trend.imageUrl ||
        trend.imageUrl.includes("example.com/missing-image.jpg") ||
        (trend.alternativeImages?.length || 0) < 2
    );

  const finalTrends = await (needsFinalImageHydration
    ? (() => {
        const seededTrends = verifiedSectionData.trends;
        return sourceImagesForTrends(seededTrends, "home", {
          sectionId: "sustained",
        }).then((hydratedTrends) => {
          const merged = seededTrends.map((trend, index) =>
            normalizeWeakPrimaryTrend(
              promoteBestPrimaryImage(
                mergeHydratedMediaPreservingCanonicalEvidence(
                  trend,
                  hydratedTrends[index]
                )
              )
            )
          );
          if (isDebugCaptureEnabled()) {
            finalFallbackHydrationDebug = {
              seededTrends: seededTrends.map(buildTrendEvidenceSnapshot),
              hydratedTrends: merged.map(buildTrendEvidenceSnapshot),
            };
          }
          return merged;
        });
      })()
    : verifiedSectionData.trends.map((trend) =>
        normalizeWeakPrimaryTrend(promoteBestPrimaryImage(trend))
      ));

  const sectionData = {
    ...verifiedSectionData,
    trends: rebalanceSectionPrimarySources(finalTrends).map((trend) =>
      normalizeWeakPrimaryTrend(promoteBestPrimaryImage(trend))
    ),
  } as HomeTrendSection;

  return {
    sectionData,
    debug: isDebugCaptureEnabled()
      ? {
          canonicalPreliminaryTrends: canonicalPreliminaryTrends.map(
            buildTrendEvidenceSnapshot
          ),
          fallbackHydration: fallbackHydrationDebug,
          verifiedTrends: verifiedSectionData.trends.map(buildTrendEvidenceSnapshot),
          finalFallbackHydration: finalFallbackHydrationDebug,
          finalTrends: sectionData.trends.map(buildTrendEvidenceSnapshot),
          evidenceDiffs: canonicalPreliminaryTrends.map((trend, index) =>
            buildEvidenceDiff(trend, sectionData.trends[index] || trend)
          ),
        }
      : undefined,
  };
}

function buildHomeHydratedTrendImages(
  hydratedImages: import("@/lib/trend-pipeline/providers/citation-image-hydration").HydratedTrendImages | null
): TrendImage[] {
  if (!hydratedImages) {
    return [];
  }
  return hydratedImages.citationImages.map((image) => ({
    imageUrl: image.imageUrl,
    originUrl: image.citationUrl,
    provider: "claude-agent-sdk",
  }));
}

function buildHomeTrendFromAgentTrend(
  trend: SharedAgentTrend,
  index: number,
  hydratedImages: import("@/lib/trend-pipeline/providers/citation-image-hydration").HydratedTrendImages | null
): HomeTrend {
  const rankedEvidence = rankEvidenceItems(trend.evidence);
  const citationUrls = [
    ...new Set(
      rankedEvidence
        .map((item) => item.url)
        .filter((value): value is string => Boolean(value))
    ),
  ];
  const hydratedTrendImages = buildHomeHydratedTrendImages(hydratedImages);
  const primaryImage =
    hydratedImages?.heroImageUrl
      ? {
          imageUrl: hydratedImages.heroImageUrl,
          originUrl:
            hydratedImages.heroImageOriginUrl ||
            hydratedTrendImages[0]?.originUrl ||
            citationUrls[0],
        }
      : hydratedTrendImages[0];

  return {
    title: trend.trend_name,
    description: trend.summary,
    source: rankedEvidence[0]?.source || "Claude Agent SDK",
    imageUrl: primaryImage?.imageUrl || "https://example.com/missing-image.jpg",
    imageAlt: primaryImage ? `${trend.trend_name} visual` : trend.trend_name,
    slug: slugifyTrend(trend.trend_name),
    sourceUrl: citationUrls[0],
    citationUrls,
    alternativeImages: hydratedTrendImages,
    whyItMatters: trend.so_what,
    retailerLens: (trend.retailer_tags ?? []).map((retailer) => ({
      retailer,
      angle: `Relevant for ${retailer}`,
    })),
    horizon: "2026-2028",
    confidence: toConfidenceLabel(trend.confidence),
    proofSummary: mapEvidenceToProofSummary(rankedEvidence),
    notesForDeepDive: trend.summary,
    rankWithinCategory: index + 1,
  };
}

function getValidationIssues(
  agentTrends: SharedAgentTrend[],
  finalTrends: HomeTrend[]
): string[] {
  const issues: string[] = [];

  if (agentTrends.length !== 5) {
    issues.push(`expected exactly 5 sustained trends, got ${agentTrends.length}`);
  }

  agentTrends.forEach((trend, index) => {
    if (trend.hub !== "HOME") {
      issues.push(`trend "${trend.trend_name}" returned non-HOME hub value`);
    }
    if (trend.evidence.filter((item) => item.url).length < 2) {
      issues.push(`trend "${trend.trend_name}" must have at least 2 usable evidence URLs`);
    }
    if (trend.evidence.some((item) => isHomepageUrl(item.url))) {
      issues.push(`trend "${trend.trend_name}" includes a homepage URL in evidence`);
    }
    const nonRetailerEvidenceCount = trend.evidence.filter(
      (item) => item.url && !isRetailerOwnedEvidence(item.url)
    ).length;
    if (nonRetailerEvidenceCount < 2) {
      issues.push(`trend "${trend.trend_name}" needs at least 2 non-retailer evidence URLs`);
    }
    const finalTrend = finalTrends[index];
    if ((finalTrend?.alternativeImages?.length || 0) < 2) {
      issues.push(`trend "${trend.trend_name}" has fewer than 2 hydrated images after fallback`);
    }
  });

  return issues;
}

function haveTrendSourcesChanged(
  before: HomeTrend[],
  after: HomeTrend[]
): boolean {
  return after.some((trend, index) => {
    const previous = before[index];
    if (!previous) {
      return true;
    }
    return (
      trend.sourceUrl !== previous.sourceUrl ||
      JSON.stringify(trend.citationUrls || []) !==
        JSON.stringify(previous.citationUrls || [])
    );
  });
}

async function finalizeHomeSustainedSectionFromAgentTrends({
  agentTrends,
  model,
  imageHydrationStrategy,
}: {
  agentTrends: SharedAgentTrend[];
  model: string;
  imageHydrationStrategy: HomeSustainedImageHydrationStrategy | "agent-first";
}): Promise<{
  sectionData: HomeTrendSection;
  debug?: Record<string, unknown>;
}> {
  return finalizeSharedAgentSdkHubSection({
    agentTrends,
    model,
    sectionId: "sustained",
    sectionTitle: "Sustained Trends - Interior & Lifestyle",
    sectionSubtitle: "Home Interior Macro Trends 2026-2028",
    sectionVariant: "default",
    sourceCategory: "home",
    buildTrendFromAgentTrend: buildHomeTrendFromAgentTrend,
    mergeFallbackHydration: mergeHydratedMediaPreservingCanonicalEvidence,
    postProcessTrends: applyHomeSustainedPostProcess,
    imageHydration:
      imageHydrationStrategy === "fallback-only"
        ? { enabled: false }
        : { enabled: true, repairOrder: ["agent", "webfetch"] },
    includeDebug: isDebugCaptureEnabled(),
  });
}

function buildCurrentTrendReviewPayload(section: HomeTrendSection): string {
  return JSON.stringify(
    section.trends.map((trend) => ({
      title: trend.title,
      description: trend.description,
      source: trend.source,
      sourceUrl: trend.sourceUrl,
      citationUrls: trend.citationUrls || [],
      imageUrl: trend.imageUrl,
      whyItMatters: trend.whyItMatters,
      proofSummary: trend.proofSummary || [],
    })),
    null,
    2
  );
}

function buildRemediationHints(section: HomeTrendSection): string {
  const hints = section.trends.flatMap((trend) => {
    const joined = [
      trend.source || "",
      trend.sourceUrl || "",
      trend.imageUrl || "",
      ...(trend.citationUrls || []),
    ]
      .join(" ")
      .toLowerCase();
    const primaryUrl = (trend.sourceUrl || "").toLowerCase();
    const trendHints: string[] = [];
    if (BEAUTY_DRIFT_PATTERN.test(joined)) {
      trendHints.push("contains obvious beauty-category drift");
    }
    if (/(smell-good|wellness-trends-2026|advice\/how-to)/.test(primaryUrl)) {
      trendHints.push("uses advice/lifestyle coverage that may be too tactical for a sustained macro card");
    }
    if (/(banner|shopping_banner|retail_shopping)/.test(joined)) {
      trendHints.push("current image appears banner-like or commercially generic");
    }
    if (
      !trend.imageUrl ||
      trend.imageUrl.includes("example.com/missing-image.jpg") ||
      (trend.alternativeImages?.length || 0) < 2
    ) {
      trendHints.push("is missing a strong primary image or enough hydrated alternatives");
    }
    if ((trend.citationUrls?.length || 0) < 3) {
      trendHints.push("has fewer than 3 citation URLs and is under-supported");
    }
    const weakCitationDomains = (trend.citationUrls || []).filter(
      (url) => !isApprovedSourceUrl("home", url)
    );
    if (weakCitationDomains.length > 0) {
      trendHints.push(
        `contains weak or non-approved citations that should be replaced: ${weakCitationDomains
          .slice(0, 3)
          .join(", ")}`
      );
    }
    if (isWeakPrimaryEvidence(trend.sourceUrl)) {
      trendHints.push(
        "current primary source is weak because it is a homepage, retailer-owned page, report landing page, or otherwise unsuitable as lead evidence"
      );
    }
    return trendHints.length > 0
      ? [`- ${trend.title}: ${trendHints.join("; ")}`]
      : [];
  });

  if (hints.length === 0) {
    return "- Review all trends for weak evidence or image mismatches and replace any unsupported cards.";
  }
  return hints.join("\n");
}

function buildRemediationPrompt(
  currentSection: HomeTrendSection,
  promptOverride?: string,
  customInstructions?: string
): string {
  const basePrompt =
    promptOverride ||
    `${HOME_SUSTAINED_MASTER_PROMPT}\n\n${HOME_SUSTAINED_SECTION_PROMPT}`;
  const remediationInstructions = `Remediation task:
- Review the current candidate section below trend by trend.
- Preserve trends that already satisfy the rules; replace only the cards that are weak or that block section diversity.
- Replace or repair any trend whose evidence does not directly support a sustained interior/lifestyle macro shift for the home category.
- Replace or repair any trend whose primary image is low-signal, banner-like, beauty-related, grooming-related, or otherwise not a beautiful high-definition home/interiors visual.
- Use WebSearch and WebFetch.
- Every source URL must be a specific article/report page, not a homepage.
- Never use a retailer homepage, commerce homepage, or generic brand landing page as the primary source URL.
- If a current card contains a weak primary URL but stronger supporting citations, replace the weak primary with the strongest specific editorial/trend/report article and align the image to that article.
- Prefer interior design, home trend, homeware, design, and cultural-lifestyle coverage over beauty, grooming, or generic shopping pages.
- Final section acceptance rules:
  - exactly 5 trends
  - at least 4 unique primary source labels across the 5 cards
  - no single primary source label on more than 2 cards
  - every card should have at least 3 citation URLs after verification; if not, replace it with a better-supported trend
- Return a complete corrected JSON array of 5 trends in the same schema as the original generation task.
- Preserve only trends that genuinely survive review; replace weak trends entirely if needed.
- Ensure every trend is clearly HOME, sustained, and commercially relevant for home fragrance vessel design, colour direction, naming, and scent storytelling.

Current candidate issues to pay attention to:
${buildRemediationHints(currentSection)}

Current candidate section JSON:
${buildCurrentTrendReviewPayload(currentSection)}`;

  if (!customInstructions?.trim()) {
    return `${basePrompt}\n\n${remediationInstructions}`;
  }

  return `${basePrompt}\n\n${remediationInstructions}\n\nAdditional instructions:\n${customInstructions.trim()}`;
}

export async function remediateClaudeAgentSdkHomeSustainedSection({
  currentSection,
  model,
  promptOverride,
  customInstructions,
}: {
  currentSection: HomeTrendSection;
  model: string;
  promptOverride?: string;
  customInstructions?: string;
}): Promise<GroundedHubGenerationResult> {
  const resolvedModel = resolveClaudeModel(model);
  const policy = await getTrendGenerationPolicy({
    surface: "hub",
    category: "home-overview",
    sectionKey: "sustained",
  });
  const preflight: EvidencePreflightResult = await getEvidencePreflight(policy);
  const refreshResult: ScrapeRefreshResult | null = null;
  const prompt = buildRemediationPrompt(currentSection, promptOverride, customInstructions);
  const promptHash = hashPrompt(prompt);

  const remediationRun = await runSharedAgentPrompt<unknown>({
    prompt,
    schema: z.unknown(),
    model: resolvedModel,
    allowedTools: ["WebSearch", "WebFetch"],
    maxBudgetUsd: 6,
    timeoutMs: 0,
    includeDebug: isDebugCaptureEnabled(),
    clientApp: "innate-home-trend-pilot/0.1",
  });
  const rawPayload = remediationRun.parsed;

  let sectionData: HomeTrendSection;
  let validationIssues: string[] = [];
  let unwrappedAgentTrends: z.infer<typeof AgentTrendArraySchema> | null = null;
  let finalizationDebug: Record<string, unknown> | undefined;

  try {
    const agentTrends = unwrapSharedAgentTrendResponse(rawPayload, 5);
    unwrappedAgentTrends = agentTrends;
    const finalized = await finalizeHomeSustainedSectionFromAgentTrends({
      agentTrends,
      model: resolvedModel,
      imageHydrationStrategy: "agent-first",
    });
    sectionData = finalized.sectionData;
    finalizationDebug = finalized.debug;
    validationIssues = getValidationIssues(agentTrends, sectionData.trends);
  } catch {
    const remediationTrends = RemediationHomeTrendArraySchema.parse(rawPayload);
    const finalized = await finalizeHomeSustainedSectionFromPrebuiltTrends(
      remediationTrends.map((trend, index) =>
        buildHomeTrendFromRemediationTrend(trend, index)
      )
    );
    sectionData = finalized.sectionData;
    finalizationDebug = finalized.debug;
  }

  return {
    sectionData,
    promptHash,
    policy,
    preflight,
    refreshResult,
    validationIssues,
    debug: {
      metadataArticles: [],
      metadataUniverseCount: 0,
      trendCandidates: [],
      evidencePacks: [],
      promptVariant: "strict-grounding",
      researchStrategy: "default-grounded",
      imageHydrationStrategy: "agent-first",
      sdkDebug: remediationRun.debug
        ? {
            stage: "remediation",
            ...remediationRun.debug,
            unwrappedAgentTrends,
            transformedSection: sectionData,
            validationIssues,
            finalizationDebug,
          }
        : undefined,
    },
  };
}

export async function generateClaudeAgentSdkHomeSustainedSection(
  request: GroundedHubGenerationOptions
): Promise<GroundedHubGenerationResult> {
  const model = resolveClaudeModel(request.model);
  const imageHydrationStrategy = resolveImageHydrationStrategy();
  const discoveryMode = resolveDiscoveryMode();
  const discoveryTimeoutMs = resolveDiscoveryTimeoutMs(discoveryMode);
  const policy = await getTrendGenerationPolicy({
    surface: "hub",
    category: "home-overview",
    sectionKey: "sustained",
    sourceGroups: request.sourceGroups,
  });
  const preflight: EvidencePreflightResult = await getEvidencePreflight(policy);
  const refreshResult: ScrapeRefreshResult | null = null;
  const metadataArticles =
    discoveryMode === "local-evidence"
      ? filterSustainedMetadataUniverse(await getFilteredArticleMetadata(policy))
      : [];
  const prompt =
    discoveryMode === "local-evidence"
      ? buildLocalEvidenceDiscoveryPrompt(
          metadataArticles,
          request.promptOverride,
          request.customInstructions
        )
      : buildDiscoveryPrompt(request.promptOverride, request.customInstructions);
  const promptHash = hashPrompt(prompt);

  const generationRun = await runSharedAgentPrompt<unknown>({
    prompt,
    schema: z.unknown(),
    model,
    allowedTools:
      discoveryMode === "web-first" ? ["WebSearch", "WebFetch"] : [],
    maxBudgetUsd: 6,
    timeoutMs: discoveryTimeoutMs,
    includeDebug: isDebugCaptureEnabled(),
    clientApp: "innate-home-trend-pilot/0.1",
  });
  const agentTrends = unwrapSharedAgentTrendResponse(generationRun.parsed, 5);

  const finalized = await finalizeHomeSustainedSectionFromAgentTrends({
    agentTrends,
    model,
    imageHydrationStrategy,
  });
  const sectionData = finalized.sectionData;
  const validationIssues = getValidationIssues(agentTrends, sectionData.trends);

  return {
    sectionData,
    promptHash,
    policy,
    preflight,
    refreshResult,
    validationIssues,
    debug: {
      metadataArticles: [],
      metadataUniverseCount: metadataArticles.length,
      trendCandidates: [],
      evidencePacks: [],
      promptVariant: request.promptVariant || "strict-grounding",
      researchStrategy: "default-grounded",
      imageHydrationStrategy,
      sdkDebug: generationRun.debug
        ? {
            stage: "generate",
            discoveryMode,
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
