import "server-only";

import { z } from "zod";
import { HomeTrendSectionSchema } from "@/lib/schemas/home-overview";
import { getCuratedFallbackImageUrl } from "@/lib/fallback-images";
import { sourceImagesForTrends } from "@/lib/image-sourcing";
import {
  buildClaudeAgentSdkEnv,
  type ClaudeAgentSdkAuthMode,
} from "@/lib/trend-pipeline/providers/claude-agent-sdk-auth";
import { runClaudeViaCli } from "@/lib/trend-pipeline/providers/claude-cli-transport";
import {
  hydrateCitationImagesWithSummary,
  type HydrateCitationImagesResult,
  type RepairStep,
  type SeedTrend,
  type HydratedTrendImages,
} from "@/lib/trend-pipeline/providers/citation-image-hydration";
import { headValidateAgentSdkUrls } from "@/lib/source-verification";
import type { HomeTrend, HomeTrendSection } from "@/types/home";

export const OptionalAgentStringSchema = z.preprocess(
  (value) => (value === null ? undefined : value),
  z.string().min(1).optional()
);

export const OptionalAgentUrlSchema = z.preprocess(
  (value) => (value === null ? undefined : value),
  z.string().url().optional()
);

export const OptionalAgentStringArraySchema = z.preprocess(
  (value) => (value === null ? undefined : value),
  z.array(z.string()).optional()
);

export const SharedEvidenceItemSchema = z.object({
  source: z.string().min(1),
  url: z.string().url().nullable(),
  date: z.string().min(1),
  finding: z.string().min(1).optional(),
  extract: z.string().min(1).optional(),
}).refine(
  (item) => Boolean(item.finding || item.extract),
  { message: "Either 'finding' or 'extract' is required" }
);

export const SharedAgentTrendSchema = z.object({
  trend_name: z.string().min(1),
  summary: z.string().min(1),
  evidence: z.array(SharedEvidenceItemSchema).min(2),
  temporal_tier: z.union([
    z.enum(["SUSTAINED", "EMERGING", "POINT_IN_TIME"]),
    z.array(z.enum(["SUSTAINED", "EMERGING", "POINT_IN_TIME"])).min(1).max(3),
  ]),
  category: z.string().min(1),
  hub: z.enum(["HOME", "BEAUTY"]),
  retailer_tags: z.array(z.string()).min(1).optional(),
  confidence: z.enum(["HIGH", "MEDIUM", "LOW"]),
  so_what: z.string().min(1),
  market_stats: OptionalAgentStringArraySchema,
  key_products_brands: OptionalAgentStringArraySchema,
  key_ingredients: OptionalAgentStringArraySchema,
  scent_direction: OptionalAgentStringSchema,
});

export function makeSharedAgentTrendArraySchema(trendCount: number) {
  return z.array(SharedAgentTrendSchema).min(trendCount).max(trendCount);
}

export type SharedAgentTrend = z.infer<typeof SharedAgentTrendSchema>;

export interface SharedAgentPromptDebugRecord {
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
}

export interface SharedAgentPromptExecution<T> {
  parsed: T;
  debug?: SharedAgentPromptDebugRecord;
}

interface SharedFinalizeSectionOptions {
  agentTrends: SharedAgentTrend[];
  model: string;
  sectionId: string;
  sectionTitle: string;
  sectionSubtitle: string;
  sectionVariant: HomeTrendSection["variant"];
  sourceCategory: "home" | "beauty";
  buildTrendFromAgentTrend: (
    trend: SharedAgentTrend,
    index: number,
    hydratedImages: HydratedTrendImages | null
  ) => HomeTrend;
  mergeFallbackHydration: (
    canonicalTrend: HomeTrend,
    hydratedTrend: HomeTrend | undefined
  ) => HomeTrend;
  postProcessTrends?: (trends: HomeTrend[]) => HomeTrend[];
  imageHydration?:
    | {
        enabled: false;
      }
    | {
        enabled: true;
        repairOrder?: RepairStep[];
      };
  includeDebug?: boolean;
}

export type SharedCategoryImageHydrationOptions = NonNullable<
  SharedFinalizeSectionOptions["imageHydration"]
>;

export function resolveCategoryImageHydrationOptions({
  generationMode,
}: {
  generationMode?: "full" | "incremental";
}): SharedCategoryImageHydrationOptions {
  if (generationMode === "incremental") {
    return { enabled: false };
  }

  return { enabled: true, repairOrder: ["agent", "webfetch"] };
}

function isMissingOrTemporaryImageUrl(imageUrl: string | undefined): boolean {
  return (
    !imageUrl ||
    imageUrl.includes("example.com/missing-image.jpg") ||
    imageUrl.startsWith("https://example.com/") ||
    imageUrl.startsWith("http://example.com/")
  );
}

export function applyCuratedFallbackPrimaryImages(
  trends: HomeTrend[],
  sourceCategory: "home" | "beauty"
): HomeTrend[] {
  const hub = sourceCategory === "beauty" ? "beauty" : "home";
  return trends.map((trend) => {
    if (!isMissingOrTemporaryImageUrl(trend.imageUrl)) {
      return trend;
    }
    const seed = trend.cardId || trend.slug || trend.title;
    return {
      ...trend,
      imageUrl: getCuratedFallbackImageUrl(hub, seed),
      imageAlt: trend.imageAlt || `${trend.title} visual`,
    };
  });
}

function makeTrendImagesSchemaSafe(trend: HomeTrend): HomeTrend {
  const schemaSafeImageUrl = trend.imageUrl?.startsWith("/")
    ? `https://innate.local${trend.imageUrl}`
    : trend.imageUrl;
  return {
    ...trend,
    imageUrl: schemaSafeImageUrl,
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

export function extractStructuredJson(text: string): unknown {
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

export async function runSharedAgentPrompt<T>({
  prompt,
  schema,
  model,
  allowedTools,
  maxBudgetUsd = 3,
  timeoutMs = 0,
  retries = 2,
  includeDebug = false,
  clientApp = "innate-shared-hub-pilot/0.1",
  authMode,
}: {
  prompt: string;
  schema: z.ZodType<T>;
  model: string;
  allowedTools: string[];
  maxBudgetUsd?: number;
  timeoutMs?: number;
  retries?: number;
  includeDebug?: boolean;
  clientApp?: string;
  authMode?: ClaudeAgentSdkAuthMode;
}): Promise<SharedAgentPromptExecution<T>> {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const result = await withTimeout(
        runClaudeViaCli({
          prompt,
          model,
          env: buildClaudeAgentSdkEnv(clientApp, authMode),
          allowedTools,
          maxBudgetUsd,
        }),
        timeoutMs,
        "Claude Agent SDK prompt"
      );

      if (result.is_error) {
        // Surface the real failure detail. Without this the caller only ever
        // sees the generic "unknown error" string (when result.errors is
        // empty), which makes Agent SDK failures impossible to diagnose in
        // production. Include the model output text, usage and permission
        // denials so we can tell a refusal/empty-output apart from a denied
        // tool call.
        const r = result as unknown as {
          result?: string;
          permission_denials?: unknown[];
          usage?: unknown;
        };
        console.error(
          "[agent-sdk] prompt returned is_error:",
          JSON.stringify({
            model,
            allowedTools,
            summary: buildSdkResultSummary(result),
            resultText:
              typeof r.result === "string" ? r.result.slice(0, 600) : null,
            permissionDenials: Array.isArray(r.permission_denials)
              ? r.permission_denials
              : [],
            usage: r.usage ?? null,
          })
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
        debug: includeDebug
          ? {
              prompt,
              model,
              allowedTools,
              totalCostUsd:
                typeof result.total_cost_usd === "number"
                  ? result.total_cost_usd
                  : null,
              durationMs:
                typeof result.duration_ms === "number" ? result.duration_ms : null,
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
        `[agent-sdk] prompt attempt ${attempt + 1}/${retries + 1} failed:`,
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

export function unwrapSharedAgentTrendResponse(
  payload: unknown,
  trendCount: number
): SharedAgentTrend[] {
  const schema = makeSharedAgentTrendArraySchema(trendCount);
  return unwrapSharedAgentTrendPayload(payload, schema);
}

export function unwrapSharedAgentTrendPayload<T>(
  payload: unknown,
  schema: z.ZodType<T>
): T {
  if (Array.isArray(payload)) {
    return schema.parse(payload);
  }

  if (payload && typeof payload === "object") {
    const objectPayload = payload as Record<string, unknown>;

    if (Array.isArray(objectPayload.trends)) {
      return schema.parse(objectPayload.trends);
    }

    if (
      objectPayload.section &&
      typeof objectPayload.section === "object" &&
      objectPayload.section !== null &&
      Array.isArray((objectPayload.section as Record<string, unknown>).trends)
    ) {
      return schema.parse(
        (objectPayload.section as Record<string, unknown>).trends
      );
    }

    for (const value of Object.values(objectPayload)) {
      if (Array.isArray(value)) {
        return schema.parse(value);
      }
      if (
        value &&
        typeof value === "object" &&
        Array.isArray((value as Record<string, unknown>).trends)
      ) {
        return schema.parse((value as Record<string, unknown>).trends);
      }
    }
  }

  let preview = "";
  try {
    preview = JSON.stringify(payload).slice(0, 1200);
  } catch {
    preview = String(payload);
  }
  throw new Error(
    `Claude Agent SDK returned no recognizable trend array payload: ${preview}`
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

function haveTrendSourcesChanged(before: HomeTrend[], after: HomeTrend[]): boolean {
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

function buildCitationHydrationSeed(agentTrends: SharedAgentTrend[]): SeedTrend[] {
  return agentTrends.map((trend) => ({
    trend_name: trend.trend_name,
    summary: trend.summary,
    evidence: trend.evidence
      .filter((item) => Boolean(item.url))
      .map((item) => ({
        source: item.source,
        url: item.url!,
        date: item.date,
        finding: item.finding || item.extract || "",
      })),
  }));
}

export async function finalizeSharedAgentSdkHubSection({
  agentTrends,
  model,
  sectionId,
  sectionTitle,
  sectionSubtitle,
  sectionVariant,
  sourceCategory,
  buildTrendFromAgentTrend,
  mergeFallbackHydration,
  postProcessTrends,
  imageHydration = { enabled: true },
  includeDebug = false,
}: SharedFinalizeSectionOptions): Promise<{
  sectionData: HomeTrendSection;
  debug?: Record<string, unknown>;
}> {
  let citationHydration:
    | (HydrateCitationImagesResult & { seedTrends: SeedTrend[] })
    | undefined;
  let hydratedImagesByTrendName = new Map<string, HydratedTrendImages>();

  if (imageHydration.enabled) {
    try {
      const seedTrends = buildCitationHydrationSeed(agentTrends);
      const hydrationResult = await hydrateCitationImagesWithSummary({
        seedTrends,
        repairOrder: imageHydration.repairOrder,
      });
      citationHydration = {
        seedTrends,
        ...hydrationResult,
      };
      hydratedImagesByTrendName = hydrationResult.imagesByTrendName;
    } catch {
      hydratedImagesByTrendName = new Map<string, HydratedTrendImages>();
    }
  }

  const preliminaryTrends = agentTrends.map((trend, index) =>
    buildTrendFromAgentTrend(
      trend,
      index,
      hydratedImagesByTrendName.get(trend.trend_name) || null
    )
  );
  const canonicalPreliminaryTrends = preliminaryTrends.map((trend) => ({
    ...trend,
    citationUrls: [...(trend.citationUrls || [])],
    alternativeImages: [...(trend.alternativeImages || [])],
  }));

  let trends: HomeTrend[] = canonicalPreliminaryTrends;
  let fallbackHydrationDebug:
    | {
        seededTrends: ReturnType<typeof buildTrendEvidenceSnapshot>[];
        hydratedTrends: ReturnType<typeof buildTrendEvidenceSnapshot>[];
      }
    | null = null;
  let finalFallbackHydrationDebug:
    | {
        seededTrends: ReturnType<typeof buildTrendEvidenceSnapshot>[];
        hydratedTrends: ReturnType<typeof buildTrendEvidenceSnapshot>[];
      }
    | null = null;

  const missingImages = trends.some(
    (trend) =>
      !trend.imageUrl ||
      trend.imageUrl.includes("example.com/missing-image.jpg") ||
      (trend.alternativeImages?.length || 0) < 2
  );

  if (missingImages) {
    const fallbackHydrated = await sourceImagesForTrends(trends, sourceCategory, {
      sectionId,
    });
    trends = trends.map((trend, index) =>
      mergeFallbackHydration(trend, fallbackHydrated[index])
    );
    if (includeDebug) {
      fallbackHydrationDebug = {
        seededTrends: canonicalPreliminaryTrends.map(buildTrendEvidenceSnapshot),
        hydratedTrends: trends.map(buildTrendEvidenceSnapshot),
      };
    }
  }

  const normalizedPreValidation = postProcessTrends
    ? postProcessTrends(trends)
    : trends;
  const normalizedPreValidationWithFallbackImages =
    applyCuratedFallbackPrimaryImages(
      normalizedPreValidation,
      sourceCategory
    );

  const preliminarySectionData = {
    ...HomeTrendSectionSchema.parse({
    id: sectionId,
    title: sectionTitle,
    subtitle: sectionSubtitle,
    variant: sectionVariant,
      trends: normalizedPreValidationWithFallbackImages.map(
        makeTrendImagesSchemaSafe
      ),
    }),
    trends: normalizedPreValidationWithFallbackImages,
  } as HomeTrendSection;

  const verifiedSectionData = await headValidateAgentSdkUrls(preliminarySectionData);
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

  const finalCandidateTrends = needsFinalImageHydration
    ? await (async () => {
        const seededTrends = verifiedSectionData.trends;
        const fallbackHydrated = await sourceImagesForTrends(
          seededTrends,
          sourceCategory,
          { sectionId },
        );
        const merged = seededTrends.map((trend, index) =>
          mergeFallbackHydration(trend, fallbackHydrated[index])
        );
        if (includeDebug) {
          finalFallbackHydrationDebug = {
            seededTrends: seededTrends.map(buildTrendEvidenceSnapshot),
            hydratedTrends: merged.map(buildTrendEvidenceSnapshot),
          };
        }
        return merged;
      })()
    : verifiedSectionData.trends;

  const finalTrends = postProcessTrends
    ? postProcessTrends(finalCandidateTrends)
    : finalCandidateTrends;
  const finalTrendsWithFallbackImages = applyCuratedFallbackPrimaryImages(
    finalTrends,
    sourceCategory
  );

  const sectionData = {
    ...verifiedSectionData,
    trends: finalTrendsWithFallbackImages,
  } as HomeTrendSection;

  return {
    sectionData,
    debug: includeDebug
      ? {
          agentHydration: citationHydration
            ? {
                seedTrends: citationHydration.seedTrends,
                validationSummary: citationHydration.summary,
              }
            : {
                seedTrends: buildCitationHydrationSeed(agentTrends),
                validationSummary: null,
              },
          imageHydrationSummary: citationHydration?.summary || null,
          preliminaryTrends: canonicalPreliminaryTrends.map(buildTrendEvidenceSnapshot),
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
