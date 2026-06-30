import { NextRequest, NextResponse } from "next/server";
import {
  getPromptConfig,
  renderPrompt,
  resolveEditableUserPrompt,
} from "@/lib/prompts";
import {
  DEFAULT_STRUCTURED_GENERATION_MODEL,
  generateStructuredJSON,
} from "@/lib/openai";
import {
  getCachedResult,
  getSectionData,
  setSectionData,
  hashPrompt,
  loadSeedData,
  replaceImageUrls,
} from "@/lib/data";
import {
  getSourceGroupOptions,
  getSourceListForGroups,
  validateSourceGroups,
} from "@/lib/sources";
import {
  getSectionCoverageIssues,
  getTrendCoverageIssues,
  getImageIdentityKey,
  repairTrendCoverage,
  sourceImagesForTrends,
} from "@/lib/image-sourcing";
import { verifySourcesForSection } from "@/lib/source-verification";
import { invalidateHubSectionsCache } from "@/lib/hub-data";
import { sanitizeSectionData } from "@/lib/section-generation";
import { generateGroundedHubSection } from "@/lib/grounded-hub-generation";
import type { GroundedPromptVariant } from "@/lib/grounded-hub-generation";
import { getTrendGenerationPolicy } from "@/lib/trend-policies";
import {
  getSectionGenerationConfig,
  saveSectionGenerationConfig,
} from "@/lib/section-config";
import { enqueueSectionGeneration } from "@/lib/section-generation-background";
import { BEAUTY_HUB_SECTION_KEYS } from "@/lib/section-registry";
import {
  BEAUTY_AGENT_SDK_SECTION_IDS,
  getBeautyAgentSdkCategoryConfig,
  isBeautyAgentSdkSectionId,
} from "@/lib/beauty-agent-sdk-categories";
import {
  agentSdkOutputFormatInstructions,
  sharedMasterPrompt,
} from "@/lib/shared-prompts";
import { HomeTrendSectionSchema } from "@/lib/schemas/home-overview";
import {
  getTrendPipelineProvider,
  resolveTrendPipelineProviderName,
} from "@/lib/trend-pipeline/provider-registry";
import { getAutomatedPendingLimitSkipPayload } from "@/lib/pending-refresh-guard";
import { processIncrementalRefreshTrends } from "@/lib/incremental-card-processing";
import { enrichBeautyIncrementalTrendsWithScrapedSupport } from "@/lib/beauty-incremental-scraped-enrichment";
import {
  MANUAL_TREND_SEARCH_STARTED_MESSAGE,
  surfaceQueuedCardsForManualRefresh,
} from "@/lib/queued-refresh";
import {
  requireHubGenerationAccess,
  requireHubUserOrInternalJob,
} from "@/lib/internal-route-auth";
import {
  verifyCardPoolImagesForVisibility,
  verifyTrendImagesForVisibility,
} from "@/lib/image-quality-visible-gate";
import { isGenerationQueueFullError } from "@/lib/generation-concurrency";
import type { CardPool, HomeData, HomeTrendSection, ManagedCard } from "@/types/home";
import { getCardPool, setCardPool, migrateVersionToCardPool } from "@/lib/data";
import {
  isIncrementalRefreshEnabled,
  buildIncrementalRefreshPrompt,
  buildRefreshPreamble,
  filterIncrementalRefreshTrendsBySourceCount,
  getIncrementalRefreshRawTrends,
  mergeIncrementalHydratedMediaPreservingEvidence,
  normalizeIncrementalRefreshRawTrends,
  repairIncrementalRefreshJson,
  runIncrementalRefresh,
  trendToManagedCard,
} from "@/lib/incremental-refresh";
import { z } from "zod";

const DASHBOARD_CATEGORY = "beauty-overview" as const;
const SOURCE_CATEGORY = "beauty";
const SEED_FILENAME = "beauty-trends.json";

const LEGACY_SECTION_IDS = BEAUTY_HUB_SECTION_KEYS;
const ALL_SECTION_IDS = [
  ...BEAUTY_HUB_SECTION_KEYS,
  ...BEAUTY_AGENT_SDK_SECTION_IDS,
] as const;
type SectionId = typeof LEGACY_SECTION_IDS[number];
type GenerateApiMode = "auto" | "chat" | "responses";
type ReasoningEffort = "minimal" | "low" | "medium" | "high";

const SECTION_PROMPTS: Record<SectionId, { description: string; extraInstructions: string }> = {
  sustained: {
    description: "Sustained Trends — Core 3-5 year macro drivers in beauty, skincare, and body care",
    extraInstructions: `variant: "default". Focus on enduring macro trends with 3-5 year horizons. These are the foundational skincare, body care, and beauty wellness movements.
QUALITY RULES:
- Each trend must name a REAL, verifiable macro beauty or skincare movement (e.g., clean beauty, skin barrier science, inclusive beauty)
- Sources must be real approved Beauty publications from the source list (e.g., Mintel, WGSN, Beauty Matter, British Beauty Council)
- Descriptions must explain WHY this is a 3-5 year trend, not just WHAT it is
- Connect each trend to skincare, body care, hand soap, moisturiser, or lip care product opportunities for the brand`,
  },
  emerging: {
    description: "Emerging Trends — 12-18 month growth trends gaining traction in beauty",
    extraInstructions: `variant: "default". Focus on trends gaining momentum over the next 12-18 months. Novel active ingredients, application formats, or cultural beauty shifts.
QUALITY RULES:
- Trends must feel NEWER than sustained trends — these are gaining traction, not established
- Reference specific 2025-2026 launches, editorial coverage, or clinical breakthroughs
- Sources must be real publications — never invent a source name
- Each trend should be relevant to Space NK, Boots, Sephora UK, or M&S Beauty product ranges`,
  },
  "point-in-time": {
    description: "Point-in-Time Trends — Seasonal and cultural beauty moments (0-3 months)",
    extraInstructions: `variant: "tinted". Focus on immediate seasonal and cultural moments in the CURRENT season.
QUALITY RULES:
- Ground trends in the CURRENT season: Spring 2026 (March-May). Include Mother's Day, wedding season, festival beauty, SPF season
- Trends must be ACTIONABLE within the next quarter — the brand should be able to respond to these NOW
- Reference specific 2026 cultural moments, not generic "summer trends"
- Sources must be real publications with recent coverage
- Do NOT use fashion-week coverage, celebrity profiles, general health articles, interiors/design articles, or generic lifestyle pieces unless they are directly and explicitly about a Beauty trend`,
  },
  mindset: {
    description: "Customer Mindset — Behavioural shifts and consumer motivations in beauty",
    extraInstructions: `variant: "mindset". Each trend MUST include a "badge" field with a short label (e.g. "Science-Led", "Less Is More"). Focus on consumer psychology and behavioural shifts in beauty purchasing.
QUALITY RULES:
- Badges must describe real, recognisable consumer behaviours (not marketing jargon)
- Ground each mindset in verifiable approved Beauty research/editorial sources (e.g., Mintel, WGSN, British Beauty Council, Beauty Matter)
- Explain HOW this mindset translates to beauty and skincare purchasing decisions
- Connect to the brand's retail partners: what does this mean for Space NK vs Boots vs Sephora UK shoppers?
- Do NOT use runway coverage, celebrity interviews, home/design sources, or generic culture reporting as evidence for a mindset unless the article explicitly discusses beauty shopping behavior`,
  },
  retailer: {
    description: "Retailer Trends — Commercial landscape and beauty retailer strategic actions",
    extraInstructions: `variant: "retailer". Each trend MUST include "quote" (1 sentence) and "status" (e.g. "Market Dominant", "Growth Phase") fields.
QUALITY RULES:
- Reference SPECIFIC, VERIFIABLE strategic moves by Space NK, Boots, Sephora UK, Selfridges, Cult Beauty, and Lookfantastic in 2025-2026
- Each trend must explicitly name at least one approved competitor retailer in the description or retailerLens
- Quotes must sound like real retail strategy commentary, not generic AI text
- Status labels must be realistic: "Market Dominant", "Growth Phase", "Emerging Challenger", "Steady State", "Under Review"
- Include specific product range changes, store format updates, or sustainability commitments these retailers have actually made
- Sources must be real approved Beauty business/editorial publications such as Beauty Matter, Cosmetics Business, Business of Beauty, British Beauty Council, plus approved retailer-owned editorials
- Do NOT center trends on the brand's existing client-retailer set M&S/Next/Tesco
- Do NOT invent financial figures — use directional indicators (growing, declining, stable) with qualitative context
- Do NOT use home/design, celebrity, fashion-week, generic culture, or unrelated brand-campaign articles as retailer strategy evidence`,
  },
};

const VARIANT_MAP: Record<SectionId, string> = {
  sustained: "default",
  emerging: "default",
  "point-in-time": "tinted",
  mindset: "mindset",
  retailer: "retailer",
};

const DISALLOWED_CLIENT_RETAILER_PATTERNS = [
  /\bM&S\b/i,
  /\bMarks?\s*(?:and|&)\s*Spencer\b/i,
  /\bTesco\b/i,
  /\bNext\b/i,
];

const BEAUTY_COMPETITOR_RETAILERS = [
  "Space NK",
  "Boots",
  "Sephora UK",
  "Selfridges",
  "Cult Beauty",
  "Lookfantastic",
];

function validateRetailerCompetitorCoverage(
  section: HomeTrendSection
): string[] {
  if (section.id !== "retailer") {
    return [];
  }

  const issues: string[] = [];
  const competitorMentions = new Set<string>();

  for (const trend of section.trends || []) {
    const text = [
      trend.title,
      trend.description,
      trend.quote,
      trend.whyItMatters,
      ...(trend.retailerLens || []).map((entry) =>
        `${entry.retailer} ${entry.angle}`
      ),
      ...(trend.notesForDeepDive ? [trend.notesForDeepDive] : []),
    ]
      .filter(Boolean)
      .join(" ");

    if (DISALLOWED_CLIENT_RETAILER_PATTERNS.some((pattern) => pattern.test(text))) {
      issues.push(
        `retailer trend "${trend.title}" references the brand's retailers (M&S/Next/Tesco); focus on competitor intelligence`
      );
    }

    const mentionedCompetitors = BEAUTY_COMPETITOR_RETAILERS.filter((retailer) =>
      new RegExp(`\\b${retailer.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}\\b`, "i").test(text)
    );
    mentionedCompetitors.forEach((retailer) => competitorMentions.add(retailer));

    if (mentionedCompetitors.length === 0) {
      issues.push(
        `retailer trend "${trend.title}" must reference at least one competitor retailer from the approved set`
      );
    }
  }

  if (competitorMentions.size < 4) {
    issues.push(
      `retailer section must reference at least 4 unique competitor retailers (found ${competitorMentions.size})`
    );
  }

  return issues;
}

const RequestSchema = z.object({
  sectionId: z.enum(ALL_SECTION_IDS),
  mode: z.enum(["full", "incremental"]).optional().default("full"),
  verifySources: z.boolean().optional().default(false),
  customInstructions: z.string().optional(),
  promptOverride: z.string().optional(),
  previewPromptOverride: z.string().optional(),
  sourceGroups: z.array(z.string()).optional(),
  persistSectionConfig: z.boolean().optional().default(true),
  dryRun: z.boolean().optional().default(false),
  debug: z.boolean().optional().default(false),
  modelOverride: z.string().trim().min(1).max(120).optional(),
  apiMode: z.enum(["auto", "chat", "responses"]).optional(),
  reasoningEffort: z.enum(["minimal", "low", "medium", "high"]).optional(),
  executionProvider: z.string().trim().min(1).max(120).optional(),
  engine: z.enum(["streaming", "sdk"]).optional(),
  refreshTrigger: z.enum(["manual", "scheduled", "api"]).optional(),
  promptVariant: z
    .enum(["baseline", "cross-source", "seasonal-signal", "strict-grounding"])
    .optional(),
  background: z.boolean().optional().default(false),
});

function sourceGroupValidationError(invalid: string[], available: string[]): string {
  return `Invalid source group(s): ${invalid.join(", ")}. Allowed groups: ${available.join(", ")}`;
}

function buildSectionUserPrompt(sectionId: SectionId): string {
  const sectionConfig = SECTION_PROMPTS[sectionId];

  return `Generate a single section for the beauty trend dashboard.

The section must have:
- id: "${sectionId}"
- title: A compelling section title for ${sectionConfig.description}
- subtitle: A brief tagline
- variant: "${VARIANT_MAP[sectionId]}"
- trends: exactly 6 trends, each with: title, description, source, imageUrl (temporary transport URL only), imageAlt, slug

${sectionId === "mindset" ? "Each trend MUST include a 'badge' field." : ""}
${sectionId === "retailer" ? "Each trend MUST include 'quote' and 'status' fields. Focus on competitor-retailer intelligence (Space NK, Boots, Sephora UK, Selfridges, Cult Beauty, Lookfantastic). Do NOT center M&S, Next, Tesco, Target, Ulta, or non-approved retailers. Each trend title or first description sentence MUST explicitly name at least one approved competitor retailer from the approved set, and the retailerLens must reinforce that same retailer." : ""}

CRITICAL SOURCE RULES:
- Every trend must include at least 2 REAL citation sources from the approved source list
- Every trend must include at least 2 alternative images sourced from approved citation domains
- The primary image and every alternative image must resolve to REAL approved-source URLs, never placeholder, stock, or AI-generated image hosts
- The displayed "source" label must be represented in the citation URLs
- Reject generic image sites, stock sites, or AI image sites (e.g. Freepik, Shutterstock) unless explicitly in the approved list
- Across the 6 trends, include at least 4 unique source labels and avoid repeating any one source label more than twice

Include enriched fields where possible: whyItMatters, retailerLens, horizon, confidence, proofSummary, notesForDeepDive, rankWithinCategory.

Return as: { "section": { id, title, subtitle, variant, trends: [...] } }`;
}

async function getExistingSectionImageKeys(
  currentSectionId: SectionId
): Promise<string[]> {
  const keys = new Set<string>();

  await Promise.all(
    LEGACY_SECTION_IDS.filter((sectionId) => sectionId !== currentSectionId).map(
      async (sectionId) => {
        const existing = await getSectionData<HomeTrendSection>(
          sectionId,
          DASHBOARD_CATEGORY
        );
        for (const trend of existing?.data?.trends || []) {
          const key = getImageIdentityKey(trend.imageUrl || "");
          if (key) {
            keys.add(key);
          }
        }
      }
    )
  );

  return [...keys];
}

function getGroundedVariantOrder(
  sectionId: SectionId,
  requested?: GroundedPromptVariant
): GroundedPromptVariant[] {
  if (requested) {
    return [requested];
  }

  if (sectionId === "point-in-time") {
    return ["seasonal-signal", "strict-grounding", "cross-source"];
  }

  if (sectionId === "mindset" || sectionId === "retailer") {
    return ["strict-grounding", "cross-source"];
  }

  if (sectionId === "emerging") {
    return ["cross-source", "strict-grounding"];
  }

  return ["baseline"];
}

function getGroundedIssueScore(
  validationIssues: string[],
  sectionCoverageIssues: string[]
): number {
  return validationIssues.length * 5 + sectionCoverageIssues.length * 3;
}

function getBeautyRuntimeDefaults(sectionId: SectionId): {
  model?: string;
  apiMode?: GenerateApiMode;
  reasoningEffort?: ReasoningEffort;
} {
  switch (sectionId) {
    case "point-in-time":
    case "mindset":
    case "retailer":
    case "sustained":
      return {
        model: DEFAULT_STRUCTURED_GENERATION_MODEL,
      };
    case "emerging":
    default:
      return {
        model: DEFAULT_STRUCTURED_GENERATION_MODEL,
      };
  }
}

export async function GET(request: NextRequest) {
  const sectionId = request.nextUrl.searchParams.get("sectionId");

  if (!sectionId || !(ALL_SECTION_IDS as readonly string[]).includes(sectionId)) {
    return NextResponse.json(
      { error: "Invalid or missing sectionId" },
      { status: 400 }
    );
  }

  const config = await getSectionGenerationConfig({
    surface: "hub",
    category: DASHBOARD_CATEGORY,
    sectionKey: sectionId,
  });
  const sourceGroupOptions = await getSourceGroupOptions(SOURCE_CATEGORY);
  const storedGroupValidation = await validateSourceGroups(
    SOURCE_CATEGORY,
    config?.sourceGroups
  );
  const selectedSourceList = await getSourceListForGroups(
    SOURCE_CATEGORY,
    storedGroupValidation.sourceGroups
  );

  if (isBeautyAgentSdkSectionId(sectionId)) {
    const category = getBeautyAgentSdkCategoryConfig(sectionId);
    const editablePrompt = config?.promptOverride || category.prompt;
    return NextResponse.json({
      prompt: editablePrompt,
      promptParts: {
        masterPrompt: sharedMasterPrompt("beauty"),
        masterPromptLabel: "Shared Master Prompt",
        editablePrompt,
        editablePromptLabel: "Category Prompt",
        outputFormat: agentSdkOutputFormatInstructions("beauty"),
        outputFormatLabel: "JSON Output Contract",
      },
      sectionConfig: {
        promptOverride: config?.promptOverride,
        sourceGroups: storedGroupValidation.sourceGroups || [],
        sourceGroupsMode: storedGroupValidation.sourceGroups?.length
          ? "custom"
          : "all",
      },
      trendPolicy: null,
      sourceGroupOptions,
      categoryPromptConfig: category,
      agentSdk: true,
    });
  }

  const trendPolicy = await getTrendGenerationPolicy({
    surface: "hub",
    category: DASHBOARD_CATEGORY,
    sectionKey: sectionId,
    sourceGroups: config?.sourceGroups,
  });
  const promptConfig = await getPromptConfig(DASHBOARD_CATEGORY);
  const editablePrompt =
    config?.promptOverride || buildSectionUserPrompt(sectionId as SectionId);

  return NextResponse.json({
    prompt: editablePrompt,
    promptParts: {
      masterPrompt: renderPrompt(promptConfig.systemPrompt, {
        sourceList: selectedSourceList,
      }),
      masterPromptLabel: "Shared Master Prompt",
      editablePrompt,
      editablePromptLabel: "Section Prompt",
      outputFormat: promptConfig.userPromptTemplate,
      outputFormatLabel: "JSON Output Contract",
    },
    sectionConfig: {
      promptOverride: config?.promptOverride,
      sourceGroups: storedGroupValidation.sourceGroups || [],
      sourceGroupsMode: storedGroupValidation.sourceGroups?.length
        ? "custom"
        : "all",
    },
    trendPolicy,
    sourceGroupOptions,
  });
}

/**
 * POST /api/beauty/generate-section
 *
 * Regenerates a single section of the beauty dashboard.
 */
export async function POST(request: NextRequest) {
  const preAuthError = requireHubUserOrInternalJob(request);
  if (preAuthError) return preAuthError;

  try {
    const body = await request.json();
    const parsed = RequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request",
          issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
        },
        { status: 400 }
      );
    }

    const accessError = requireHubGenerationAccess(request, parsed.data);
    if (accessError) return accessError;

    const {
      sectionId,
      mode,
      customInstructions,
      promptOverride,
      previewPromptOverride,
      sourceGroups,
      persistSectionConfig,
      dryRun,
      debug,
      modelOverride,
      apiMode,
      reasoningEffort,
      executionProvider,
      engine,
      promptVariant,
      background,
    } = parsed.data;
    const isBackgroundWorker =
      request.headers.get("x-innate-background-job") === "1";

    const skipPayload = !dryRun && !debug
      ? await getAutomatedPendingLimitSkipPayload({
          sectionId,
          dashboardCategory: DASHBOARD_CATEGORY,
          mode,
          payload: parsed.data as unknown as Record<string, unknown>,
        })
      : null;

    if (skipPayload) {
      return NextResponse.json(skipPayload);
    }

    const queuedManualPayload =
      !dryRun && !debug
        ? await surfaceQueuedCardsForManualRefresh({
            sectionId,
            dashboardCategory: DASHBOARD_CATEGORY,
            cacheScope: "beauty",
            mode,
            payload: parsed.data as unknown as Record<string, unknown>,
          })
        : null;

    if (queuedManualPayload) {
      return NextResponse.json(queuedManualPayload);
    }

    if (background && !isBackgroundWorker && !dryRun && !debug) {
      const queued = await enqueueSectionGeneration({
        apiPath: "/api/beauty/generate-section",
        dashboardCategory: "beauty-overview",
        sectionId,
        mode,
        payload: parsed.data as unknown as Record<string, unknown>,
      });
      if (queued.status === "busy") {
        return NextResponse.json(
          {
            success: false,
            status: "busy",
            queued: false,
            sectionId,
            error:
              queued.message ||
              "The generation system is busy - please try again shortly.",
          },
          { status: 429 }
        );
      }

      return NextResponse.json(
        {
          success: true,
          status: queued.status,
          queued: queued.queued,
          sectionId,
          message:
            mode === "incremental"
              ? parsed.data.refreshTrigger === "manual"
                ? MANUAL_TREND_SEARCH_STARTED_MESSAGE
                : "Refresh is running in the background. Check back in a few minutes for new cards."
              : "Regeneration is running in the background. The section will update when it finishes.",
        },
        { status: 202 }
      );
    }

    const configScope = {
      surface: "hub" as const,
      category: DASHBOARD_CATEGORY,
      sectionKey: sectionId,
    };
    const storedConfig = await getSectionGenerationConfig(configScope);
    const storedSourceGroupValidation = await validateSourceGroups(
      SOURCE_CATEGORY,
      storedConfig?.sourceGroups
    );
    const requestSourceGroupValidation = await validateSourceGroups(
      SOURCE_CATEGORY,
      sourceGroups
    );
    if (
      sourceGroups !== undefined &&
      requestSourceGroupValidation.invalidGroups.length > 0
    ) {
      return NextResponse.json(
        {
          error: sourceGroupValidationError(
            requestSourceGroupValidation.invalidGroups,
            requestSourceGroupValidation.availableGroups
          ),
        },
        { status: 400 }
      );
    }

    let effectivePromptOverride =
      previewPromptOverride ?? promptOverride ?? storedConfig?.promptOverride;
    let effectiveSourceGroups =
      sourceGroups !== undefined
        ? requestSourceGroupValidation.sourceGroups
        : storedSourceGroupValidation.sourceGroups;
    if (
      (promptOverride !== undefined || sourceGroups !== undefined) &&
      persistSectionConfig !== false &&
      previewPromptOverride === undefined
    ) {
      const persisted = await saveSectionGenerationConfig(configScope, {
        promptOverride: effectivePromptOverride,
        sourceGroups: effectiveSourceGroups,
      });
      effectivePromptOverride = persisted.promptOverride;
      effectiveSourceGroups = persisted.sourceGroups;
    }

    // --- Agent SDK category sections (C1-C7) ---
    if (isBeautyAgentSdkSectionId(sectionId)) {
      const useAgentSdkForIncremental = engine === "sdk";
      let incrementalPool: import("@/types/home").CardPool | null = null;
      let incrementalPreamble = "";
      if (mode === "incremental" && isIncrementalRefreshEnabled(sectionId)) {
        if (!useAgentSdkForIncremental) {
          // UI-triggered incremental: use Anthropic streaming API path
          const { buildBeautyCategoryPrompt } = await import(
            "@/lib/trend-pipeline/providers/claude-agent-sdk-beauty-categories"
          );
          const effectiveModel = modelOverride || "claude-sonnet-4-6";
          incrementalPool = await getCardPool(sectionId, DASHBOARD_CATEGORY);
          if (!incrementalPool) {
            incrementalPool = await migrateVersionToCardPool(sectionId, DASHBOARD_CATEGORY);
          }
          const basePrompt = buildBeautyCategoryPrompt(
            sectionId,
            effectivePromptOverride,
            customInstructions
          );
          const preamble = incrementalPool ? buildRefreshPreamble(incrementalPool.cards) : "";
          const fullPrompt = buildIncrementalRefreshPrompt({ preamble, basePrompt });

          const refreshResult = await runIncrementalRefresh({
            prompt: fullPrompt, model: effectiveModel, tools: ["web_search", "web_fetch"],
          });
          let parsedRefreshPayload = refreshResult.parsed;
          let rawTrends = getIncrementalRefreshRawTrends(parsedRefreshPayload);
          let repairResult: Awaited<ReturnType<typeof repairIncrementalRefreshJson>> | null = null;
          let repairError: string | null = null;
          if (rawTrends.length === 0 && parsedRefreshPayload === null && refreshResult.outputText.trim()) {
            try {
              repairResult = await repairIncrementalRefreshJson({
                outputText: refreshResult.outputText,
                model: effectiveModel,
              });
              parsedRefreshPayload = repairResult.parsed;
              rawTrends = getIncrementalRefreshRawTrends(parsedRefreshPayload);
            } catch (error) {
              repairError = error instanceof Error ? error.message : "incremental JSON repair failed";
            }
          }
          const normalized = normalizeIncrementalRefreshRawTrends(rawTrends);
          if (normalized.trends.length === 0) {
            return NextResponse.json({
              success: true,
              data: null,
              newCards: [],
              dryRun,
              message: "No new intelligence found in this refresh cycle.",
              mode: "incremental",
              incrementalSourceQuality: {
                rawCandidateCount: rawTrends.length,
                normalizedDecisions: normalized.decisions,
                sourceGateDecisions: [],
                sourceRejectedCount: 0,
                parseRepairAttempted: Boolean(repairResult || repairError),
                parseRepairSucceeded: Boolean(repairResult?.parsed),
                parseRepairError: repairError,
              },
              appliedSectionConfig: {
                promptOverride: effectivePromptOverride,
                sourceGroups: effectiveSourceGroups || [],
              },
            });
          }
          const scrapedEvidence = await enrichBeautyIncrementalTrendsWithScrapedSupport(
            sectionId,
            normalized.trends
          );
          const sourceFiltered = filterIncrementalRefreshTrendsBySourceCount(scrapedEvidence.trends);
          const incrementalSourceQuality = {
            rawCandidateCount: rawTrends.length,
            normalizedDecisions: normalized.decisions,
            sourceGateDecisions: sourceFiltered.decisions,
            sourceRejectedCount: sourceFiltered.rejected.length,
            parseRepairAttempted: Boolean(repairResult || repairError),
            parseRepairSucceeded: Boolean(repairResult?.parsed),
            parseRepairError: repairError,
          };
          if (sourceFiltered.accepted.length === 0) {
            return NextResponse.json({
              success: true,
              data: null,
              newCards: [],
              dryRun,
              message: "No new sufficiently sourced intelligence found in this refresh cycle.",
              mode: "incremental",
              scrapedEvidenceTrace: debug ? scrapedEvidence.traces : undefined,
              incrementalSourceQuality,
              appliedSectionConfig: {
                promptOverride: effectivePromptOverride,
                sourceGroups: effectiveSourceGroups || [],
              },
            });
          }
          let hydratedTrends = sourceFiltered.accepted;
          const beautyIncrementalCacheUpdates: Record<string, import("@/types/home").CachedImageQualityVerdict> = {};
          try {
            hydratedTrends = await sourceImagesForTrends(sourceFiltered.accepted, "beauty", {
              sectionId,
              cache: incrementalPool?.imageQualityCache,
              onCardVerified: (_trend, result) => {
                Object.assign(beautyIncrementalCacheUpdates, result.cacheUpdates);
              },
            });
          } catch { /* partial failure ok */ }
          hydratedTrends = mergeIncrementalHydratedMediaPreservingEvidence(
            sourceFiltered.accepted,
            hydratedTrends
          );
          const batchId = `refresh-${new Date().toISOString()}`;
          if (!incrementalPool) {
            incrementalPool = { sectionMeta: { id: sectionId, title: sectionId, subtitle: "", variant: "default" }, cards: [] };
          }
          const processed = await processIncrementalRefreshTrends({
            pool: incrementalPool,
            trends: hydratedTrends,
            batchId,
            payload: parsed.data as unknown as Record<string, unknown>,
            dashboardCategory: DASHBOARD_CATEGORY,
            sectionId,
          });
          const finalIncrementalSourceQuality = {
            ...incrementalSourceQuality,
            sourceGateDecisions: [
              ...sourceFiltered.decisions.filter((decision) => !decision.accepted),
              ...processed.sourceGateDecisions,
            ],
            sourceRejectedCount:
              sourceFiltered.rejected.length + processed.sourceRejectedCards.length,
          };
          incrementalPool = processed.pool;
          incrementalPool.lastRefreshedAt = new Date().toISOString();
          if (Object.keys(beautyIncrementalCacheUpdates).length > 0) {
            incrementalPool.imageQualityCache = {
              ...(incrementalPool.imageQualityCache ?? {}),
              ...beautyIncrementalCacheUpdates,
            };
          }
          const processedVisibleCardIds = [
            ...processed.pendingCards,
            ...processed.queuedCards,
          ].map((card) => card.cardId);
          const visibilityGate =
            await verifyCardPoolImagesForVisibility(incrementalPool, {
              hub: "beauty",
              sectionId,
              onlyCardIds: processedVisibleCardIds,
            });
          incrementalPool = visibilityGate.pool;
          const visibleCardsById = new Map(
            incrementalPool.cards.map((card) => [card.cardId, card] as const)
          );
          const verifiedPendingCards = processed.pendingCards.map(
            (card) => visibleCardsById.get(card.cardId) ?? card
          );
          const verifiedQueuedCards = processed.queuedCards.map(
            (card) => visibleCardsById.get(card.cardId) ?? card
          );
          if (!dryRun) {
            await setCardPool(sectionId, incrementalPool, DASHBOARD_CATEGORY);
            invalidateHubSectionsCache("beauty");
          }
          return NextResponse.json({
            success: true,
            newCards: verifiedPendingCards,
            queuedCards: verifiedQueuedCards,
            droppedCards: processed.droppedCards,
            duplicateRejectedCount: processed.duplicateRejectedCards.length,
            duplicateDecisions: processed.duplicateDecisions,
            duplicateCheckModel: processed.duplicateCheckModel,
            imageDuplicateRejectedCount:
              processed.imageDuplicateRejectedCards.length,
            imageDuplicateDecisions: processed.imageDuplicateDecisions,
            scrapedEvidenceTrace: debug ? scrapedEvidence.traces : undefined,
            mode: "incremental",
            engineUsed: "streaming",
            dryRun,
            refreshBatchId: batchId,
            latencyMs: refreshResult.latencyMs,
            estimatedCostUsd: refreshResult.estimatedCostUsd,
            incrementalSourceQuality: finalIncrementalSourceQuality,
            appliedSectionConfig: {
              promptOverride: effectivePromptOverride,
              sourceGroups: effectiveSourceGroups || [],
            },
            message:
              processed.pendingCards.length + processed.queuedCards.length === 0
                ? "No new non-duplicate intelligence found in this refresh cycle."
                : undefined,
          });
        }

        // Agent SDK incremental: load pool and preamble for SDK path below
        incrementalPool = await getCardPool(sectionId, DASHBOARD_CATEGORY);
        if (!incrementalPool) {
          incrementalPool = await migrateVersionToCardPool(sectionId, DASHBOARD_CATEGORY);
        }
        incrementalPreamble = incrementalPool ? buildRefreshPreamble(incrementalPool.cards) : "";
      }

      // --- Generation path (Agent SDK) — used for full and SDK-incremental ---
      const resolvedProvider = resolveTrendPipelineProviderName(executionProvider || "claude-code-sdk");
      const provider = getTrendPipelineProvider(resolvedProvider);
      const effectiveModel = modelOverride || "claude-sonnet-4-6";

      const result = await provider.generateHubSection({
        dashboardCategory: DASHBOARD_CATEGORY,
        sourceCategory: SOURCE_CATEGORY,
        sectionId,
        generationMode: mode,
        refreshTrigger: parsed.data.refreshTrigger,
        sectionDescription: sectionId,
        extraInstructions: "",
        defaultSourceLabel: "Cosmetics Business",
        sectionVariant: "default",
        model: effectiveModel,
        temperature: 0.7,
        baseUserPrompt: incrementalPreamble || "",
        promptOverride: effectivePromptOverride,
        customInstructions,
        sourceGroups: effectiveSourceGroups,
        allowInvalidOutput: true,
        includeDebugData: debug || dryRun,
      });

      const sdkScrapedEvidence =
        mode === "incremental"
          ? await enrichBeautyIncrementalTrendsWithScrapedSupport(
              sectionId,
              result.sectionData.trends
            )
          : null;
      if (sdkScrapedEvidence) {
        result.sectionData.trends = sdkScrapedEvidence.trends;
      }

      result.sectionData.generationMetadata = {
        surface: "hub",
        category: DASHBOARD_CATEGORY,
        sectionKey: sectionId,
        sourceCategory: "beauty",
        sourceGroups: effectiveSourceGroups,
        promptOverrideHash: effectivePromptOverride
          ? hashPrompt(effectivePromptOverride)
          : undefined,
        promptHash: result.promptHash,
        generatedAtUtc: new Date().toISOString(),
      };

      let version: string | null = null;
      if (!dryRun) {
        const batchId = `${mode === "incremental" ? "incremental-sdk" : "full"}-${new Date().toISOString()}`;

        if (mode === "incremental" && incrementalPool) {
          // Incremental SDK mode: add trends to pending or queued cards.
          const processed = await processIncrementalRefreshTrends({
            pool: incrementalPool,
            trends: result.sectionData.trends,
            batchId,
            payload: parsed.data as unknown as Record<string, unknown>,
            dashboardCategory: DASHBOARD_CATEGORY,
            sectionId,
          });
          const incrementalSourceQuality = {
            rawCandidateCount: result.sectionData.trends.length,
            sourceGateDecisions: processed.sourceGateDecisions,
            sourceRejectedCount: processed.sourceRejectedCards.length,
          };
          incrementalPool = processed.pool;
          incrementalPool.lastRefreshedAt = new Date().toISOString();
          const processedVisibleCardIds = [
            ...processed.pendingCards,
            ...processed.queuedCards,
          ].map((card) => card.cardId);
          const visibilityGate =
            await verifyCardPoolImagesForVisibility(incrementalPool, {
              hub: "beauty",
              sectionId,
              onlyCardIds: processedVisibleCardIds,
            });
          incrementalPool = visibilityGate.pool;
          const visibleCardsById = new Map(
            incrementalPool.cards.map((card) => [card.cardId, card] as const)
          );
          const verifiedPendingCards = processed.pendingCards.map(
            (card) => visibleCardsById.get(card.cardId) ?? card
          );
          const verifiedQueuedCards = processed.queuedCards.map(
            (card) => visibleCardsById.get(card.cardId) ?? card
          );
          await setCardPool(sectionId, incrementalPool, DASHBOARD_CATEGORY);
          invalidateHubSectionsCache("beauty");

          return NextResponse.json({
            success: true,
            newCards: verifiedPendingCards,
            queuedCards: verifiedQueuedCards,
            droppedCards: processed.droppedCards,
            duplicateRejectedCount: processed.duplicateRejectedCards.length,
            duplicateDecisions: processed.duplicateDecisions,
            duplicateCheckModel: processed.duplicateCheckModel,
            imageDuplicateRejectedCount:
              processed.imageDuplicateRejectedCards.length,
            imageDuplicateDecisions: processed.imageDuplicateDecisions,
            scrapedEvidenceTrace: debug ? sdkScrapedEvidence?.traces : undefined,
            mode: "incremental",
            engineUsed: "sdk",
            refreshBatchId: batchId,
            incrementalSourceQuality,
            model: effectiveModel,
            executionProvider: resolvedProvider,
            message:
              processed.pendingCards.length + processed.queuedCards.length === 0
                ? processed.sourceRejectedCards.length > 0
                  ? "No new sufficiently sourced intelligence found in this refresh cycle."
                  : "No new non-duplicate intelligence found in this refresh cycle."
                : undefined,
          });
        }

        // Full mode: save as new section version
        let existingPoolForFull: CardPool | null = null;
        if (isIncrementalRefreshEnabled(sectionId)) {
          existingPoolForFull = await getCardPool(sectionId, DASHBOARD_CATEGORY);
          if (!existingPoolForFull) {
            existingPoolForFull = await migrateVersionToCardPool(
              sectionId,
              DASHBOARD_CATEGORY
            );
          }
        }
        const fullVisibilityGate = await verifyTrendImagesForVisibility(
          result.sectionData.trends,
          {
            hub: "beauty",
            sectionId,
            cache: existingPoolForFull?.imageQualityCache,
          }
        );
        result.sectionData.trends = fullVisibilityGate.trends;
        version = await setSectionData(
          sectionId,
          result.sectionData,
          result.promptHash,
          effectiveModel,
          DASHBOARD_CATEGORY
        );

        // Update card pool for incremental-refresh-enabled sections
        if (isIncrementalRefreshEnabled(sectionId)) {
          const newCards: ManagedCard[] = result.sectionData.trends.map((trend) =>
            trendToManagedCard(trend, {
              status: "pending",
              refreshBatchId: batchId,
              refreshType: "full",
            })
          );
          let pool = existingPoolForFull;
          if (!pool) {
            pool = {
              sectionMeta: {
                id: result.sectionData.id,
                title: result.sectionData.title,
                subtitle: result.sectionData.subtitle,
                variant: result.sectionData.variant,
              },
              cards: [],
            };
          }
          pool.cards.push(...newCards);
          pool.lastRefreshedAt = new Date().toISOString();
          pool.imageQualityCache = fullVisibilityGate.cache;
          await setCardPool(sectionId, pool, DASHBOARD_CATEGORY);
        }

        invalidateHubSectionsCache("beauty");
      }

      return NextResponse.json({
        success: true,
        data: result.sectionData,
        version,
        model: effectiveModel,
        executionProvider: resolvedProvider,
        promptHash: result.promptHash,
        validationIssues: result.validationIssues || [],
        debug: result.debug,
        dryRun,
        mode,
        engineUsed: mode === "incremental" ? "sdk" : undefined,
        appliedSectionConfig: {
          promptOverride: effectivePromptOverride,
          sourceGroups: effectiveSourceGroups || [],
        },
      });
    }

    const sectionConfig = SECTION_PROMPTS[sectionId as SectionId];

    const promptConfig = await getPromptConfig(DASHBOARD_CATEGORY);
    const runtimeDefaults = getBeautyRuntimeDefaults(sectionId);
    const effectiveModel =
      modelOverride || runtimeDefaults.model || promptConfig.model;
    const effectiveApiMode = apiMode || runtimeDefaults.apiMode;
    const effectiveReasoningEffort =
      reasoningEffort || runtimeDefaults.reasoningEffort;
    const resolvedExecutionProvider = resolveTrendPipelineProviderName(
      executionProvider
    );
    const pipelineProvider = getTrendPipelineProvider(resolvedExecutionProvider);
    const trendPolicy = await getTrendGenerationPolicy({
      surface: "hub",
      category: DASHBOARD_CATEGORY,
      sectionKey: sectionId,
      sourceGroups: effectiveSourceGroups,
    });

    if (trendPolicy.retrievalMode !== "legacy") {
      try {
        const avoidImageKeys = await getExistingSectionImageKeys(sectionId);
        const variantOrder = getGroundedVariantOrder(
          sectionId,
          promptVariant as GroundedPromptVariant | undefined
        );
        let bestGrounded:
          | Awaited<ReturnType<typeof generateGroundedHubSection>>
          | null = null;
        let bestSectionCoverageIssues: string[] = [];
        let bestIssueScore = Number.POSITIVE_INFINITY;
        let lastError: Error | null = null;

        for (const variant of variantOrder) {
          try {
            const grounded = await pipelineProvider.generateHubSection({
              dashboardCategory: DASHBOARD_CATEGORY,
              sourceCategory: SOURCE_CATEGORY,
              sectionId,
              sectionDescription: sectionConfig.description,
              extraInstructions: sectionConfig.extraInstructions,
              defaultSourceLabel: "Mintel",
              sectionVariant: VARIANT_MAP[sectionId] as HomeTrendSection["variant"],
              model: effectiveModel,
              temperature: promptConfig.temperature,
              apiMode: effectiveApiMode,
              reasoningEffort: effectiveReasoningEffort,
              baseUserPrompt: buildSectionUserPrompt(sectionId),
              promptOverride: effectivePromptOverride,
              customInstructions,
              sourceGroups: effectiveSourceGroups,
              promptVariant: variant,
              allowInvalidOutput: true,
              includeDebugData: debug || dryRun,
              avoidImageKeys,
            });

            const sectionCoverageIssues = getSectionCoverageIssues(
              grounded.sectionData.trends
            );
            if (sectionId === "retailer") {
              sectionCoverageIssues.push(
                ...validateRetailerCompetitorCoverage(grounded.sectionData)
              );
            }

            const issueScore = getGroundedIssueScore(
              grounded.validationIssues || [],
              sectionCoverageIssues
            );
            if (issueScore < bestIssueScore) {
              bestGrounded = grounded;
              bestSectionCoverageIssues = sectionCoverageIssues;
              bestIssueScore = issueScore;
            }

            if (issueScore === 0) {
              break;
            }
          } catch (error) {
            lastError =
              error instanceof Error
                ? error
                : new Error("Grounded generation failed");
          }
        }

        if (!bestGrounded) {
          throw lastError || new Error("Grounded generation failed");
        }

        const blockingGroundedIssues = [
          ...(bestGrounded.validationIssues || []),
          ...bestSectionCoverageIssues,
        ];
        if (!dryRun && blockingGroundedIssues.length > 0) {
          return NextResponse.json(
            {
              error: "Grounded section failed validation",
              issues: blockingGroundedIssues,
            },
            { status: 422 }
          );
        }

        bestGrounded.sectionData.generationMetadata = {
          surface: "hub",
          category: DASHBOARD_CATEGORY,
          sectionKey: sectionId,
          sourceCategory: "beauty",
          sourceGroups: effectiveSourceGroups,
          promptOverrideHash: effectivePromptOverride
            ? hashPrompt(effectivePromptOverride)
            : undefined,
          promptHash: bestGrounded.promptHash,
          generatedAtUtc: new Date().toISOString(),
        };

        let version: string | null = null;
        if (!dryRun) {
          const groundedVisibilityPool = await getCardPool(
            sectionId,
            DASHBOARD_CATEGORY
          );
          const groundedVisibilityGate = await verifyTrendImagesForVisibility(
            bestGrounded.sectionData.trends,
            {
              hub: "beauty",
              sectionId,
              cache: groundedVisibilityPool?.imageQualityCache,
            }
          );
          bestGrounded.sectionData.trends = groundedVisibilityGate.trends;
          if (
            groundedVisibilityPool &&
            Object.keys(groundedVisibilityGate.cacheUpdates).length > 0
          ) {
            groundedVisibilityPool.imageQualityCache =
              groundedVisibilityGate.cache;
            await setCardPool(sectionId, groundedVisibilityPool, DASHBOARD_CATEGORY);
          }
          version = await setSectionData(
            sectionId,
            bestGrounded.sectionData,
            bestGrounded.promptHash,
            effectiveModel,
            DASHBOARD_CATEGORY
          );
          invalidateHubSectionsCache("beauty");
        }

        return NextResponse.json({
          success: true,
          data: bestGrounded.sectionData,
          version,
          model: effectiveModel,
          executionProvider: resolvedExecutionProvider,
          apiMode: effectiveApiMode,
          reasoningEffort: effectiveReasoningEffort,
          promptHash: bestGrounded.promptHash,
          trendPolicy: bestGrounded.policy,
          preflight: bestGrounded.preflight,
          refreshResult: bestGrounded.refreshResult,
          validationIssues: bestGrounded.validationIssues || [],
          sectionCoverageIssues: bestSectionCoverageIssues,
          debug: bestGrounded.debug,
          dryRun,
          appliedSectionConfig: {
            promptOverride: effectivePromptOverride,
            sourceGroups: effectiveSourceGroups || [],
          },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Grounded generation failed";
        return NextResponse.json(
          { error: message },
          { status: 422 }
        );
      }
    }

    const sourceList = await getSourceListForGroups(
      SOURCE_CATEGORY,
      effectiveSourceGroups
    );

    // Build section-specific prompt
    const systemPrompt = renderPrompt(promptConfig.systemPrompt, { sourceList }) +
      `\n\nYou are regenerating ONLY the "${sectionConfig.description}" section. Generate exactly 1 section with exactly 6 trends.\n\n` +
      `SECTION SPECIFICS:\n${sectionConfig.extraInstructions}\n\n` +
      `CRITICAL: Return a JSON object with a "section" key containing a single section object (NOT an array of sections).`;

    const userPrompt = resolveEditableUserPrompt(
      buildSectionUserPrompt(sectionId),
      effectivePromptOverride,
      customInstructions
    );

    const attemptUserPrompts = [
      userPrompt,
      `${userPrompt}

REMEDIATION RETRY RULES:
- Every trend must have at least 2 corroborating citation URLs from at least 2 different approved domains.
- If a candidate trend cannot be corroborated by multiple approved sources, replace it with a different trend that can.
- Do not return a trend if support only exists from one publication.
- Avoid repeating the same source pair across the whole section when better corroboration exists.`,
      `${userPrompt}

FINAL COMPLIANCE RETRY:
- Return only trends that can be clearly corroborated by multiple approved publications.
- Prefer cross-publication trends that already have strong editorial coverage.
- Reject niche or weak trend ideas that are likely to collapse to one domain.
- Section-level diversity is mandatory: at least 4 unique source labels and broad citation-domain spread (not concentrated in 2-3 domains).
- The section must be saveable without fallback repair.`,
    ];

    let promptHash = "";
    let sectionData: HomeTrendSection | null = null;
    let invalidTrends: Array<{ index: number; title: string; issues: string[] }> = [];
    let sectionCoverageIssues: string[] = [];
    let lastSchemaIssues: string[] = [];

    for (let attempt = 0; attempt < attemptUserPrompts.length; attempt++) {
      const attemptUserPrompt = attemptUserPrompts[attempt];
      promptHash = hashPrompt(systemPrompt + attemptUserPrompt);

      const rawData = await generateStructuredJSON({
        model: effectiveModel,
        temperature: promptConfig.temperature,
        apiMode: effectiveApiMode,
        reasoningEffort: effectiveReasoningEffort,
        systemPrompt,
        userPrompt: attemptUserPrompt,
        maxTokens: 8000,
      });

      let candidateSection: HomeTrendSection | null = null;
      if (typeof rawData === "object" && rawData !== null) {
        const obj = rawData as Record<string, unknown>;
        if (obj.section && typeof obj.section === "object") {
          candidateSection = obj.section as HomeTrendSection;
        } else {
          const values = Object.values(obj);
          for (const v of values) {
            if (
              typeof v === "object" &&
              v !== null &&
              "trends" in (v as Record<string, unknown>)
            ) {
              candidateSection = v as HomeTrendSection;
              break;
            }
          }
        }
      }

      const sectionParse = HomeTrendSectionSchema.safeParse(
        sanitizeSectionData(candidateSection, {
          defaultSourceLabel: "Mintel",
        })
      );
      if (!sectionParse.success) {
        lastSchemaIssues = sectionParse.error.issues.map(
          (i) => `${i.path.join(".")}: ${i.message}`
        );
        continue;
      }

      sectionData = sectionParse.data;
      sectionData.id = sectionId;
      sectionData.variant = VARIANT_MAP[sectionId] as HomeTrendSection["variant"];

      try {
        sectionData = await verifySourcesForSection(sectionData, SOURCE_CATEGORY);
      } catch (error) {
        console.error("Source verification failed prior to image sourcing:", error);
      }

      try {
        const beautyFullCacheUpdates: Record<string, import("@/types/home").CachedImageQualityVerdict> = {};
        const beautyFullExistingPool = await getCardPool(sectionId, DASHBOARD_CATEGORY);
        sectionData.trends = await sourceImagesForTrends(
          sectionData.trends,
          SOURCE_CATEGORY,
          {
            sectionId,
            cache: beautyFullExistingPool?.imageQualityCache,
            onCardVerified: (_trend, result) => {
              Object.assign(beautyFullCacheUpdates, result.cacheUpdates);
            },
          }
        );
        if (beautyFullExistingPool && Object.keys(beautyFullCacheUpdates).length > 0) {
          beautyFullExistingPool.imageQualityCache = {
            ...(beautyFullExistingPool.imageQualityCache ?? {}),
            ...beautyFullCacheUpdates,
          };
          await setCardPool(sectionId, beautyFullExistingPool, DASHBOARD_CATEGORY);
        }
      } catch (error) {
        console.error("Image sourcing failed, falling back to seed images:", error);
        try {
          const seedData = await loadSeedData<HomeData>(SEED_FILENAME);
          const seedSection = seedData.find((s) => s.id === sectionId);
          if (seedSection) {
            sectionData = replaceImageUrls(sectionData, seedSection) as HomeTrendSection;
          }
        } catch {
          // Keep current output if all fallbacks fail.
        }
      }

      sectionData.trends = await Promise.all(
        sectionData.trends.map((trend) =>
          repairTrendCoverage(trend, SOURCE_CATEGORY)
        )
      );

      const legacyVisibilityPool = await getCardPool(sectionId, DASHBOARD_CATEGORY);
      const legacyVisibilityGate = await verifyTrendImagesForVisibility(
        sectionData.trends,
        {
          hub: "beauty",
          sectionId,
          cache: legacyVisibilityPool?.imageQualityCache,
        }
      );
      sectionData.trends = legacyVisibilityGate.trends;
      if (
        legacyVisibilityPool &&
        Object.keys(legacyVisibilityGate.cacheUpdates).length > 0
      ) {
        legacyVisibilityPool.imageQualityCache = legacyVisibilityGate.cache;
        await setCardPool(sectionId, legacyVisibilityPool, DASHBOARD_CATEGORY);
      }

      const coverageIssues = await Promise.all(
        sectionData.trends.map(async (trend, index) => ({
          index,
          title: trend.title,
          issues: await getTrendCoverageIssues(trend, SOURCE_CATEGORY),
        }))
      );
      invalidTrends = coverageIssues.filter((item) => item.issues.length > 0);
      sectionCoverageIssues = getSectionCoverageIssues(sectionData.trends);
      if (invalidTrends.length === 0 && sectionCoverageIssues.length === 0) {
        break;
      }

      if (attempt === attemptUserPrompts.length - 1) {
        const currentSection = await getSectionData<HomeTrendSection>(sectionId, DASHBOARD_CATEGORY);
        const dashboardCache = await getCachedResult<HomeData>(DASHBOARD_CATEGORY, "latest");
        const dashboardSection = dashboardCache?.data?.find(
          (section) => section.id === sectionId
        );
        const seedData = await loadSeedData<HomeData>(SEED_FILENAME);
        const seedSection = seedData.find((section) => section.id === sectionId);
        const fallbackSections = [
          currentSection?.data,
          dashboardSection,
          seedSection,
        ].filter((section): section is HomeTrendSection => Boolean(section));

        if (fallbackSections.length > 0) {
          const repairedTrends = [...sectionData.trends];

          for (const invalidTrend of invalidTrends) {
            for (const fallbackSection of fallbackSections) {
              const fallbackTrend = fallbackSection.trends[invalidTrend.index];
              if (!fallbackTrend) {
                continue;
              }

              const fallbackIssues = await getTrendCoverageIssues(
                fallbackTrend,
                SOURCE_CATEGORY
              );
              if (fallbackIssues.length === 0) {
                repairedTrends[invalidTrend.index] = fallbackTrend;
                break;
              }
            }
          }

          sectionData.trends = repairedTrends;
          const finalCoverageIssues = await Promise.all(
            sectionData.trends.map(async (trend, index) => ({
              index,
              title: trend.title,
              issues: await getTrendCoverageIssues(trend, SOURCE_CATEGORY),
            }))
          );
          invalidTrends = finalCoverageIssues.filter((item) => item.issues.length > 0);
          sectionCoverageIssues = getSectionCoverageIssues(sectionData.trends);
        }
      }
    }

    if (!sectionData) {
      return NextResponse.json(
        {
          error: "LLM output did not contain a valid section",
          issues: lastSchemaIssues,
        },
        { status: 422 }
      );
    }

    if (invalidTrends.length > 0 || sectionCoverageIssues.length > 0) {
      console.warn(
        "Section source integrity failed",
        JSON.stringify({ sectionId, invalidTrends, sectionCoverageIssues }, null, 2)
      );
      return NextResponse.json(
        {
          error: "Generated section failed source integrity checks",
          issues: [
            ...sectionCoverageIssues.map((issue) => `section: ${issue}`),
            ...invalidTrends.map(
            (item) => `${item.title}: ${item.issues.join("; ")}`
            ),
          ],
        },
        { status: 422 }
      );
    }

    // Save to section-level cache
    sectionData.generationMetadata = {
      surface: "hub",
      category: DASHBOARD_CATEGORY,
      sectionKey: sectionId,
      sourceCategory: "beauty",
      sourceGroups: effectiveSourceGroups,
      promptOverrideHash: effectivePromptOverride
        ? hashPrompt(effectivePromptOverride)
        : undefined,
      promptHash,
      generatedAtUtc: new Date().toISOString(),
    };

    const finalVisibilityPool = await getCardPool(sectionId, DASHBOARD_CATEGORY);
    const finalVisibilityGate = await verifyTrendImagesForVisibility(
      sectionData.trends,
      {
        hub: "beauty",
        sectionId,
        cache: finalVisibilityPool?.imageQualityCache,
      }
    );
    sectionData.trends = finalVisibilityGate.trends;
    if (
      finalVisibilityPool &&
      Object.keys(finalVisibilityGate.cacheUpdates).length > 0
    ) {
      finalVisibilityPool.imageQualityCache = finalVisibilityGate.cache;
      await setCardPool(sectionId, finalVisibilityPool, DASHBOARD_CATEGORY);
    }

    const version = await setSectionData(
      sectionId,
      sectionData,
      promptHash,
      effectiveModel,
      DASHBOARD_CATEGORY
    );
    invalidateHubSectionsCache("beauty");

    return NextResponse.json({
      success: true,
      data: sectionData,
      version,
      model: effectiveModel,
      executionProvider: resolvedExecutionProvider,
      apiMode: effectiveApiMode,
      reasoningEffort: effectiveReasoningEffort,
      promptHash,
      appliedSectionConfig: {
        promptOverride: effectivePromptOverride,
        sourceGroups: effectiveSourceGroups || [],
      },
    });
  } catch (error) {
    console.error("Section generation error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    if (isGenerationQueueFullError(error)) {
      return NextResponse.json({ error: message }, { status: 429 });
    }
    return NextResponse.json(
      { error: `Section generation failed: ${message}` },
      { status: 500 }
    );
  }
}
