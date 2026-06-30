import { NextRequest, NextResponse } from "next/server";
import { getSectionData, setSectionData, getCardPool, setCardPool, migrateVersionToCardPool, hashPrompt } from "@/lib/data";
import { invalidateHubSectionsCache } from "@/lib/hub-data";
import { BEAUTY_AGENT_SDK_SECTION_IDS } from "@/lib/beauty-agent-sdk-categories";
import {
  generateThemesForHub,
  buildThemeSynthesisPrompt,
  buildIncrementalThemeSynthesisPrompt,
  buildTrendCardDigest,
  loadThemePrompt,
  resolveThemeEvidence,
  resolveThemeImages,
  THEME_SYNTHESIS_OUTPUT_FORMAT_INSTRUCTIONS,
} from "@/lib/theme-synthesis";
import { getSectionGenerationConfig } from "@/lib/section-config";
import { enqueueSectionGeneration } from "@/lib/section-generation-background";
import { getAutomatedPendingLimitSkipPayload } from "@/lib/pending-refresh-guard";
import { processIncrementalRefreshTrends } from "@/lib/incremental-card-processing";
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
import type { ThemeDraft } from "@/lib/theme-synthesis";
import type { HomeTrendSection, ManagedCard } from "@/types/home";
import {
  isIncrementalRefreshEnabled,
  buildRefreshPreamble,
  runIncrementalRefresh,
  trendToManagedCard,
} from "@/lib/incremental-refresh";

const DASHBOARD_CATEGORY = "beauty-overview";
const THEME_SECTION_IDS = ["sustained-themes", "emerging-themes"] as const;
type ThemeSectionId = (typeof THEME_SECTION_IDS)[number];

function isThemeSectionId(value: string | null | undefined): value is ThemeSectionId {
  return Boolean(value && (THEME_SECTION_IDS as readonly string[]).includes(value));
}

export async function GET(request: NextRequest) {
  const sectionId = request.nextUrl.searchParams.get("sectionId");
  if (!isThemeSectionId(sectionId)) {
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

  return NextResponse.json({
    prompt: config?.promptOverride || (await loadThemePrompt("beauty")),
    promptParts: {
      masterPrompt: null,
      masterPromptLabel: "Shared Master Prompt",
      editablePrompt: config?.promptOverride || (await loadThemePrompt("beauty")),
      editablePromptLabel: "Theme Synthesis Prompt",
      outputFormat: THEME_SYNTHESIS_OUTPUT_FORMAT_INSTRUCTIONS,
      outputFormatLabel: "JSON Output Contract",
    },
    sectionConfig: {
      promptOverride: config?.promptOverride,
      updatedAtUtc: config?.updatedAtUtc,
    },
  });
}

export async function POST(request: NextRequest) {
  const preAuthError = requireHubUserOrInternalJob(request);
  if (preAuthError) return preAuthError;

  try {
    const body = await request.json().catch(() => ({}));
    const debug = body?.debug === true;
    const dryRun = body?.dryRun === true;
    const background = body?.background === true;
    const model = body?.model || "claude-sonnet-4-6";
    const mode: "full" | "incremental" = body?.mode === "incremental" ? "incremental" : "full";
    const targetThemeSection: string | undefined = body?.sectionId; // "emerging-themes" or "sustained-themes"
    const previewPromptOverride =
      typeof body?.previewPromptOverride === "string"
        ? body.previewPromptOverride.trim()
        : "";
    const accessError = requireHubGenerationAccess(request, {
      sectionId: targetThemeSection,
      mode,
      background,
      refreshTrigger: body?.refreshTrigger,
      dryRun,
      debug,
      previewPromptOverride,
      model: body?.model,
    });
    if (accessError) return accessError;
    const isBackgroundWorker =
      request.headers.get("x-innate-background-job") === "1";
    const skipPayload =
      targetThemeSection && !dryRun && !debug
        ? await getAutomatedPendingLimitSkipPayload({
            sectionId: targetThemeSection,
            dashboardCategory: DASHBOARD_CATEGORY,
            mode,
            payload: body as Record<string, unknown>,
          })
        : null;

    if (skipPayload) {
      return NextResponse.json(skipPayload);
    }

    const queuedManualPayload =
      targetThemeSection && !dryRun && !debug
        ? await surfaceQueuedCardsForManualRefresh({
            sectionId: targetThemeSection,
            dashboardCategory: DASHBOARD_CATEGORY,
            cacheScope: "beauty",
            mode,
            payload: body as Record<string, unknown>,
          })
        : null;

    if (queuedManualPayload) {
      return NextResponse.json(queuedManualPayload);
    }

    if (
      background &&
      targetThemeSection &&
      !isBackgroundWorker &&
      !dryRun &&
      !debug
    ) {
      const queued = await enqueueSectionGeneration({
        apiPath: "/api/beauty/generate-themes",
        dashboardCategory: DASHBOARD_CATEGORY,
        sectionId: targetThemeSection,
        mode,
        payload: body as Record<string, unknown>,
      });
      if (queued.status === "busy") {
        return NextResponse.json(
          {
            success: false,
            status: "busy",
            queued: false,
            sectionId: targetThemeSection,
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
          sectionId: targetThemeSection,
          message:
            mode === "incremental"
              ? body?.refreshTrigger === "manual"
                ? MANUAL_TREND_SEARCH_STARTED_MESSAGE
                : "Theme refresh is running in the background. Check back in a few minutes for new cards."
              : "Theme regeneration is running in the background. The section will update when it finishes.",
        },
        { status: 202 }
      );
    }
    const storedConfig =
      targetThemeSection &&
      (THEME_SECTION_IDS as readonly string[]).includes(targetThemeSection)
        ? await getSectionGenerationConfig({
            surface: "hub",
            category: DASHBOARD_CATEGORY,
            sectionKey: targetThemeSection,
          })
        : null;
    const themePrompt =
      previewPromptOverride ||
      storedConfig?.promptOverride ||
      (await loadThemePrompt("beauty"));

    // 1. Load all 7 beauty category sections
    const sections = (
      await Promise.all(
        BEAUTY_AGENT_SDK_SECTION_IDS.map(async (id) => {
          const cached = await getSectionData<HomeTrendSection>(
            id,
            DASHBOARD_CATEGORY
          );
          return cached?.data || null;
        })
      )
    ).filter((s): s is HomeTrendSection => Boolean(s));

    if (sections.length === 0) {
      return NextResponse.json(
        {
          error:
            "No beauty intelligence cards found. Generate category sections first.",
        },
        { status: 400 }
      );
    }

    // --- Incremental refresh path (Anthropic streaming API) ---
    if (
      mode === "incremental" &&
      isThemeSectionId(targetThemeSection) &&
      isIncrementalRefreshEnabled(targetThemeSection)
    ) {
      // Load or migrate existing card pool
      let pool = await getCardPool(targetThemeSection, DASHBOARD_CATEGORY);
      if (!pool) {
        pool = await migrateVersionToCardPool(targetThemeSection, DASHBOARD_CATEGORY);
      }

      // Build theme synthesis prompt with refresh preamble
      const { digest, titleToSlugMap } = buildTrendCardDigest(sections);
      const basePrompt = buildIncrementalThemeSynthesisPrompt({
        hubPrompt: themePrompt,
        cardDigest: digest,
        targetThemeSection,
      });
      const preamble = pool
        ? buildRefreshPreamble(pool.cards)
        : "";
      const fullPrompt = preamble
        ? `${preamble}\n\n${basePrompt}`
        : basePrompt;

      // Run via Anthropic streaming API (no tools — pure synthesis)
      const refreshResult = await runIncrementalRefresh({
        prompt: fullPrompt,
        model,
        tools: [], // Theme synthesis uses no web tools
      });

      // Parse response into theme cards with image resolution
      const rawThemes = Array.isArray(refreshResult.parsed)
        ? refreshResult.parsed
        : (refreshResult.parsed as Record<string, unknown>)?.themes ??
          (refreshResult.parsed as Record<string, unknown>)?.signals ??
          [];
      // Guard against the same theme landing in both tiers: drop any candidate
      // whose slug already exists in the sibling theme section's pool.
      const siblingThemeSection =
        targetThemeSection === "sustained-themes"
          ? "emerging-themes"
          : "sustained-themes";
      const siblingPool = await getCardPool(siblingThemeSection, DASHBOARD_CATEGORY);
      const siblingThemeSlugs = new Set(
        (siblingPool?.cards || []).map((card) => card.slug)
      );
      const newTrends: HomeTrendSection["trends"] = (rawThemes as Record<string, unknown>[])
        .filter((t) => {
          const tag = String(t.temporal_tag || "").toLowerCase();
          return targetThemeSection === "emerging-themes"
            ? tag.includes("emerging")
            : tag.includes("sustained");
        })
        .map((t) => {
          // Resolve images from supporting category cards
          const supportingTitles = Array.isArray(t.supporting_cards)
            ? (t.supporting_cards as string[])
            : [];
          const themeDraft: ThemeDraft = {
            themeId: "",
            themeName: String(t.theme_name || t.title || ""),
            why: String(t.why || ""),
            temporalTag: String(t.temporal_tag || "EMERGING").toUpperCase() as "SUSTAINED" | "EMERGING",
            confidence: String(t.confidence || "MEDIUM").toUpperCase() as "HIGH" | "MEDIUM" | "LOW",
            supportingCardSlugs: [],
            supportingCardTitles: supportingTitles,
            dimensions: (t.dimensions || {}) as Record<string, string>,
            thinIntelligence: false,
            status: "PROPOSED",
            generatedAtUtc: new Date().toISOString(),
          };
          const { imageUrl, alternativeImages } = resolveThemeImages(
            themeDraft,
            titleToSlugMap
          );
          const evidence = resolveThemeEvidence(themeDraft, titleToSlugMap);

          return {
            title: String(t.theme_name || t.title || "Untitled"),
            description: String(t.why || t.summary || t.description || ""),
            source: evidence.source,
            sourceUrl: evidence.sourceUrl,
            citationUrls: evidence.citationUrls,
            citationMetadata: evidence.citationMetadata,
            imageUrl,
            imageAlt: String(t.theme_name || t.title || ""),
            slug: String(t.theme_name || t.title || "")
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-|-$/g, ""),
            confidence: String(t.confidence || "Medium"),
            horizon: targetThemeSection === "emerging-themes" ? "12-18 months" : "3-5 years",
            alternativeImages,
          };
        })
        .filter((trend) => !siblingThemeSlugs.has(trend.slug));

      if (newTrends.length === 0) {
        return NextResponse.json({
          success: true,
          data: null,
          newCards: [],
          dryRun,
          message: "No new themes found in this refresh cycle.",
          mode: "incremental",
          appliedPromptHash: hashPrompt(themePrompt),
        });
      }

      const batchId = `refresh-${new Date().toISOString()}`;
      if (!pool) {
        pool = {
          sectionMeta: { id: targetThemeSection, title: targetThemeSection, subtitle: "", variant: "default" },
          cards: [],
        };
      }
      const processed = await processIncrementalRefreshTrends({
        pool,
        trends: newTrends,
        batchId,
        payload: body as Record<string, unknown>,
        dashboardCategory: DASHBOARD_CATEGORY,
        sectionId: targetThemeSection,
      });
      const incrementalSourceQuality = {
        rawCandidateCount: newTrends.length,
        sourceGateDecisions: processed.sourceGateDecisions,
        sourceRejectedCount: processed.sourceRejectedCards.length,
      };
      pool = processed.pool;
      pool.lastRefreshedAt = new Date().toISOString();
      const processedVisibleCardIds = [
        ...processed.pendingCards,
        ...processed.queuedCards,
      ].map((card) => card.cardId);
      const visibilityGate = await verifyCardPoolImagesForVisibility(pool, {
        hub: "beauty",
        sectionId: targetThemeSection,
        onlyCardIds: processedVisibleCardIds,
      });
      pool = visibilityGate.pool;
      const visibleCardsById = new Map(
        pool.cards.map((card) => [card.cardId, card] as const)
      );
      const verifiedPendingCards = processed.pendingCards.map(
        (card) => visibleCardsById.get(card.cardId) ?? card
      );
      const verifiedQueuedCards = processed.queuedCards.map(
        (card) => visibleCardsById.get(card.cardId) ?? card
      );
      if (!dryRun) {
        await setCardPool(targetThemeSection, pool, DASHBOARD_CATEGORY);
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
        mode: "incremental",
        dryRun,
        engineUsed: "streaming",
        refreshBatchId: batchId,
        latencyMs: refreshResult.latencyMs,
        estimatedCostUsd: refreshResult.estimatedCostUsd,
        incrementalSourceQuality,
        appliedPromptHash: hashPrompt(themePrompt),
        message:
          processed.pendingCards.length + processed.queuedCards.length === 0
            ? processed.sourceRejectedCards.length > 0
              ? "No new sufficiently sourced themes found in this refresh cycle."
              : "No new non-duplicate themes found in this refresh cycle."
            : undefined,
      });
    }

    // --- Full generation path (Agent SDK, unchanged) ---
    const result = await generateThemesForHub({
      hub: "beauty",
      sections,
      model,
      includeDebug: debug,
      promptOverride: themePrompt,
    });

    // Save sustained-themes and emerging-themes as sections (skip if dryRun)
    let versions: string[] = [];
    if (!dryRun) {
      for (const [sectionId, sectionData] of [
        ["sustained-themes", result.sustainedSection],
        ["emerging-themes", result.emergingSection],
      ] as const) {
        if (sectionData.trends.length === 0) continue;
        const visibilityPool = await getCardPool(sectionId, DASHBOARD_CATEGORY);
        const visibilityGate = await verifyTrendImagesForVisibility(
          sectionData.trends,
          {
            hub: "beauty",
            sectionId,
            cache: visibilityPool?.imageQualityCache,
          }
        );
        sectionData.trends = visibilityGate.trends;
        if (
          visibilityPool &&
          Object.keys(visibilityGate.cacheUpdates).length > 0
        ) {
          visibilityPool.imageQualityCache = visibilityGate.cache;
          await setCardPool(sectionId, visibilityPool, DASHBOARD_CATEGORY);
        }
      }

      const saves: Promise<string>[] = [];
      if (result.sustainedSection.trends.length > 0) {
        saves.push(
          setSectionData(
            "sustained-themes",
            result.sustainedSection,
            "theme-synthesis",
            model,
            DASHBOARD_CATEGORY
          )
        );
      }
      if (result.emergingSection.trends.length > 0) {
        saves.push(
          setSectionData(
            "emerging-themes",
            result.emergingSection,
            "theme-synthesis",
            model,
            DASHBOARD_CATEGORY
          )
        );
      }

      // Save raw theme data
      saves.push(
        setSectionData(
          "draft-themes",
          result.raw,
          "theme-synthesis",
          model,
          DASHBOARD_CATEGORY
        )
      );

      versions = await Promise.all(saves);

      // Update card pools for incremental-refresh-enabled theme sections
      for (const [sectionId, sectionData] of [
        ["sustained-themes", result.sustainedSection],
        ["emerging-themes", result.emergingSection],
      ] as const) {
        if (isIncrementalRefreshEnabled(sectionId) && sectionData.trends.length > 0) {
          const batchId = `full-${new Date().toISOString()}`;
          const newCards: ManagedCard[] = sectionData.trends.map((trend) =>
            trendToManagedCard(trend, {
              status: "pending",
              refreshBatchId: batchId,
              refreshType: "full",
            })
          );
          let pool = await getCardPool(sectionId, DASHBOARD_CATEGORY);
          if (!pool) {
            pool = await migrateVersionToCardPool(sectionId, DASHBOARD_CATEGORY);
          }
          if (!pool) {
            pool = {
              sectionMeta: {
                id: sectionData.id,
                title: sectionData.title,
                subtitle: sectionData.subtitle,
                variant: sectionData.variant,
              },
              cards: [],
            };
          }
          pool.cards.push(...newCards);
          pool.lastRefreshedAt = new Date().toISOString();
          await setCardPool(sectionId, pool, DASHBOARD_CATEGORY);
        }
      }

      invalidateHubSectionsCache("beauty");
    }

    return NextResponse.json({
      success: true,
      dryRun,
      mode,
      themeCount: result.themes.length,
      sustained: result.sustainedSection.trends.length,
      emerging: result.emergingSection.trends.length,
      themes: result.themes.map((t) => ({
        name: t.themeName,
        temporalTag: t.temporalTag,
        confidence: t.confidence,
        supportingCards: t.supportingCardSlugs,
        status: t.status,
      })),
      versions,
      appliedPromptHash: hashPrompt(themePrompt),
      debug: debug ? result.debug : undefined,
    });
  } catch (error) {
    console.error("Theme generation error:", error);
    if (isGenerationQueueFullError(error)) {
      return NextResponse.json({ error: error.message }, { status: 429 });
    }
    return NextResponse.json(
      {
        error: `Theme generation failed: ${error instanceof Error ? error.message : "Unknown error"}`,
      },
      { status: 500 }
    );
  }
}
