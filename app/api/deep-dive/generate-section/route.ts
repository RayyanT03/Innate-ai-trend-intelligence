import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_STRUCTURED_GENERATION_MODEL } from "@/lib/openai";
import {
  getPromptConfig,
  renderPrompt,
} from "@/lib/prompts";
import {
  getCachedResult,
  setCachedResult,
  hashPrompt,
  loadSeedData,
  SEED_MAP,
} from "@/lib/data";
import {
  getSourceGroupOptions,
  getSourceListForGroups,
  validateSourceGroups,
} from "@/lib/sources";
import {
  enforceDeepDiveLinkIntegrity,
  repairDeepDiveHomeData,
  sourceImagesForDeepDive,
} from "@/lib/image-sourcing";
import {
  collectBeautyImageUrls,
  evaluateBeautyDeepDiveQuality,
  getBeautyCrossSlugDuplicateIssues,
  repairBeautyDeepDiveImages,
} from "@/lib/beauty-deep-dive-quality";
import {
  enrichBeautyCitationCoverage,
  enrichHomeMarketDynamicsCitations,
} from "@/lib/deep-dive-citations";
import { generateGroundedDeepDiveSection } from "@/lib/grounded-deep-dive-generation";
import { DeepDiveHomeDataSchema } from "@/lib/schemas/home-deep-dive";
import { DeepDiveBeautyDataSchema } from "@/lib/schemas/beauty-deep-dive";
import { buildHomeDeepDiveData } from "@/lib/home-deep-dive-builder";
import { buildBeautyDeepDiveData, normalizeBeautyDeepDiveData } from "@/lib/beauty-deep-dive-builder";
import type { DeepDiveHomeData } from "@/types/deep-dive-home";
import type { DeepDiveBeautyData } from "@/types/deep-dive-beauty";
import type {
  SectionGenerationMetadataMap,
} from "@/types/regeneration";
import { DEEP_DIVE_CATEGORIES, type DeepDiveCategory } from "@/lib/constants";
import { errorResponse, validateSlug } from "@/lib/api-helpers";
import {
  getSectionGenerationConfig,
  saveSectionGenerationConfig,
} from "@/lib/section-config";
import { getTrendGenerationPolicy } from "@/lib/trend-policies";
import {
  BEAUTY_DEEP_DIVE_SECTION_KEYS,
  HOME_DEEP_DIVE_SECTION_KEYS,
  getSectionDefinition,
} from "@/lib/section-registry";
import {
  getTrendPipelineProvider,
  resolveTrendPipelineProviderName,
} from "@/lib/trend-pipeline/provider-registry";
import { generateAndCacheDeepDive } from "@/lib/deep-dive-generation";
import { runDeepDiveSourceQualityGateOrThrow } from "@/lib/deep-dive-source-quality-gate";
import { requireHubAdminOrInternalJob } from "@/lib/internal-route-auth";
import { z } from "zod";

const ALL_SECTION_KEYS = [
  ...HOME_DEEP_DIVE_SECTION_KEYS,
  ...BEAUTY_DEEP_DIVE_SECTION_KEYS,
] as const;

type SectionKey = (typeof ALL_SECTION_KEYS)[number];
type DeepDiveData = DeepDiveHomeData | DeepDiveBeautyData;
type GenerateApiMode = "auto" | "chat" | "responses";
type ReasoningEffort = "minimal" | "low" | "medium" | "high";
let cachedBeautyFallbackPool: string[] | null = null;

async function getBeautyFallbackImagePool(): Promise<string[]> {
  if (cachedBeautyFallbackPool) {
    return cachedBeautyFallbackPool;
  }

  const seedData = await loadSeedData<DeepDiveBeautyData>(
    "deep-dive-beauty-matcha.json"
  );
  cachedBeautyFallbackPool = collectBeautyImageUrls(seedData);
  return cachedBeautyFallbackPool;
}

const RequestSchema = z.object({
  category: z.string(),
  slug: z.string(),
  sectionKey: z.enum(ALL_SECTION_KEYS),
  customInstructions: z.string().optional(),
  promptOverride: z.string().optional(),
  sourceGroups: z.array(z.string()).optional(),
  dryRun: z.boolean().optional().default(false),
  debug: z.boolean().optional().default(false),
  modelOverride: z.string().trim().min(1).max(120).optional(),
  apiMode: z.enum(["auto", "chat", "responses"]).optional(),
  reasoningEffort: z.enum(["minimal", "low", "medium", "high"]).optional(),
  executionProvider: z.string().trim().min(1).max(120).optional(),
});

function isValidCategory(category: string): category is DeepDiveCategory {
  return DEEP_DIVE_CATEGORIES.includes(category as DeepDiveCategory);
}

function isSectionKeyForCategory(
  category: DeepDiveCategory,
  sectionKey: SectionKey
): boolean {
  if (category === "home") {
    return HOME_DEEP_DIVE_SECTION_KEYS.includes(
      sectionKey as (typeof HOME_DEEP_DIVE_SECTION_KEYS)[number]
    );
  }

  return BEAUTY_DEEP_DIVE_SECTION_KEYS.includes(
    sectionKey as (typeof BEAUTY_DEEP_DIVE_SECTION_KEYS)[number]
  );
}

function sourceGroupValidationError(invalid: string[], available: string[]): string {
  return `Invalid source group(s): ${invalid.join(", ")}. Allowed groups: ${available.join(", ")}`;
}

function getSectionLabel(category: DeepDiveCategory, sectionKey: SectionKey): string {
  const definition = getSectionDefinition({
    surface: "deep-dive",
    category,
    sectionKey,
  });
  if (!definition) {
    return sectionKey;
  }
  return definition.label;
}

function buildSectionUserPrompt(
  sectionKey: SectionKey,
  sectionLabel: string,
  trendName: string,
  currentData: DeepDiveData
): string {
  const sectionSnapshot =
    (currentData as unknown as Record<string, unknown>)[sectionKey] ?? {};
  const newsMediaRule =
    sectionKey === "newsMedia"
      ? `\n- For non-callout news items, include a real HTTPS article URL in articleUrl (approved source domain) and matching linkText; URLs must be live (not 404/dead placeholders)`
      : "";
  const marketRule =
    sectionKey === "marketDynamics"
      ? `\n- For metrics, keep value compact (1-3 words) and put nuance in supporting description text`
      : "";

  return `Regenerate ONLY the "${sectionLabel}" section for the trend "${trendName}".

Current section data for reference (maintain the exact structure, but replace weak or generic content):
${JSON.stringify(sectionSnapshot, null, 2)}

Hard requirements:
- This section must be custom to "${trendName}", not a reusable template
- Use real, verifiable sources from the approved source list only
- Avoid repeated canned metrics, repeated palette codes, and repeated retailer/show lists unless they are genuinely specific to this trend
- Any URLs or citations referenced must be real and relevant to the section
- If this section contains imagery, prefer approved editorial/brand domains and avoid stock-image or AI-image domains
${newsMediaRule}
${marketRule}

Return as: { "${sectionKey}": <section data matching the structure above> }`;
}

function getDeepDiveRuntimeDefaults(
  category: DeepDiveCategory
): {
  model?: string;
  apiMode?: GenerateApiMode;
  reasoningEffort?: ReasoningEffort;
} {
  if (category === "beauty") {
    return {
      model: DEFAULT_STRUCTURED_GENERATION_MODEL,
    };
  }

  return {};
}

async function loadCurrentDeepDiveData(
  category: DeepDiveCategory,
  slug: string
): Promise<DeepDiveData | null> {
  const cached = await getCachedResult<DeepDiveData>(category, slug);
  if (cached) {
    return cached.data;
  }

  const seedFile = SEED_MAP[category]?.[slug];
  if (!seedFile) {
    return null;
  }

  return loadSeedData<DeepDiveData>(seedFile);
}

async function loadOrBuildCurrentDeepDiveData(
  category: DeepDiveCategory,
  slug: string
): Promise<DeepDiveData | null> {
  const current = await loadCurrentDeepDiveData(category, slug);
  if (current) {
    return current;
  }

  try {
    const generated = await generateAndCacheDeepDive(category, slug);
    return generated.data as DeepDiveData;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const category = request.nextUrl.searchParams.get("category");
  const slug = request.nextUrl.searchParams.get("slug");
  const sectionKey = request.nextUrl.searchParams.get("sectionKey");

  if (!category || !slug || !sectionKey) {
    return errorResponse("Missing category, slug, or sectionKey", 400);
  }

  if (!isValidCategory(category)) {
    return errorResponse(
      `Invalid category: ${category}. Must be one of: ${DEEP_DIVE_CATEGORIES.join(", ")}`,
      400
    );
  }

  if (!ALL_SECTION_KEYS.includes(sectionKey as SectionKey)) {
    return errorResponse("Invalid sectionKey", 400);
  }

  const typedSectionKey = sectionKey as SectionKey;
  if (!isSectionKeyForCategory(category, typedSectionKey)) {
    return errorResponse(`Section ${sectionKey} is not valid for category ${category}`, 400);
  }

  const slugResult = validateSlug(slug);
  if (slugResult instanceof NextResponse) {
    return slugResult;
  }

  const currentData = await loadOrBuildCurrentDeepDiveData(category, slugResult);
  if (!currentData) {
    return errorResponse(`No existing deep dive found for ${category}/${slugResult}`, 404);
  }

  const configScope = {
    surface: "deep-dive" as const,
    category,
    sectionKey: typedSectionKey,
  };
  const config = await getSectionGenerationConfig(configScope);
  const sourceGroupOptions = await getSourceGroupOptions(category);
  const storedGroupValidation = await validateSourceGroups(
    category,
    config?.sourceGroups
  );

  if (category === "beauty") {
    return NextResponse.json({
      prompt:
        config?.promptOverride ||
        `Rebuild the Beauty deep dive for "${currentData.title}" from scraped Beauty evidence and refresh the "${getSectionLabel(
          category,
          typedSectionKey
        )}" section without introducing repeated URLs across sections.`,
      sectionConfig: {
        promptOverride: config?.promptOverride,
        sourceGroups: storedGroupValidation.sourceGroups || [],
        sourceGroupsMode: storedGroupValidation.sourceGroups?.length ? "custom" : "all",
      },
      trendPolicy: null,
      sourceGroupOptions,
    });
  }

  const trendPolicy = await getTrendGenerationPolicy({
    surface: "deep-dive",
    category,
    sectionKey: typedSectionKey,
    sourceGroups: config?.sourceGroups,
  });

  return NextResponse.json({
    prompt:
      config?.promptOverride ||
      buildSectionUserPrompt(
        typedSectionKey,
        getSectionLabel(category, typedSectionKey),
        currentData.title,
        currentData
      ),
    sectionConfig: {
      promptOverride: config?.promptOverride,
      sourceGroups: storedGroupValidation.sourceGroups || [],
      sourceGroupsMode: storedGroupValidation.sourceGroups?.length ? "custom" : "all",
    },
    trendPolicy,
    sourceGroupOptions,
  });
}

/**
 * POST /api/deep-dive/generate-section
 *
 * Regenerates a single section within a deep dive.
 */
export async function POST(request: NextRequest) {
  const authError = requireHubAdminOrInternalJob(request);
  if (authError) return authError;

  try {
    const body = await request.json();
    const parsed = RequestSchema.safeParse(body);

    if (!parsed.success) {
      return errorResponse(
        `Invalid request: ${parsed.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join(", ")}`,
        400
      );
    }

    const {
      category,
      slug,
      sectionKey,
      customInstructions,
      promptOverride,
      sourceGroups,
      dryRun,
      debug,
      modelOverride,
      apiMode,
      reasoningEffort,
      executionProvider,
    } = parsed.data;

    if (!isValidCategory(category)) {
      return errorResponse(
        `Invalid category: ${category}. Must be one of: ${DEEP_DIVE_CATEGORIES.join(", ")}`,
        400
      );
    }

    if (!isSectionKeyForCategory(category, sectionKey)) {
      return errorResponse(`Section ${sectionKey} is not valid for category ${category}`, 400);
    }

    const slugResult = validateSlug(slug);
    if (slugResult instanceof NextResponse) {
      return slugResult;
    }

    const currentData = await loadOrBuildCurrentDeepDiveData(category, slugResult);
    if (category === "beauty") {
      const built = await buildBeautyDeepDiveData(slugResult);
      if (!built) {
        return errorResponse(`No Beauty hub trend found for ${slugResult}`, 404);
      }

      const normalized = normalizeBeautyDeepDiveData(built, slugResult);
      const sourceQuality = await runDeepDiveSourceQualityGateOrThrow({
        category,
        slug: slugResult,
        payload: normalized,
        trendTitle: normalized.title,
        useLlm: true,
        fetchMissing: true,
      });
      if (dryRun) {
        return NextResponse.json({
          success: true,
          data: sourceQuality.data,
          sectionKey,
          version: null,
          model: "scraped-evidence-builder",
          promptHash: "beauty-deep-dive-builder",
          sourceQuality: sourceQuality.report,
          dryRun: true,
        });
      }

      const version = await setCachedResult(
        category,
        slugResult,
        sourceQuality.data,
        "beauty-deep-dive-builder",
        "scraped-evidence-builder"
      );

      return NextResponse.json({
        success: true,
        data: sourceQuality.data,
        sectionKey,
        version,
        model: "scraped-evidence-builder",
        promptHash: "beauty-deep-dive-builder",
        sourceQuality: sourceQuality.report,
      });
    }

    if (!currentData) {
      return errorResponse(`No existing deep dive found for ${category}/${slugResult}`, 404);
    }

    if (category === "home") {
      const built = await buildHomeDeepDiveData(slugResult);
      if (!built) {
        return errorResponse(`No Home hub trend found for ${slugResult}`, 404);
      }
      const sourceQuality = await runDeepDiveSourceQualityGateOrThrow({
        category,
        slug: slugResult,
        payload: built,
        trendTitle: built.title,
        useLlm: true,
        fetchMissing: true,
      });

      if (dryRun) {
        return NextResponse.json({
          success: true,
          data: sourceQuality.data,
          sectionKey,
          version: null,
          model: "scraped-evidence-builder",
          promptHash: "home-deep-dive-builder",
          sourceQuality: sourceQuality.report,
          dryRun: true,
        });
      }

      const version = await setCachedResult(
        category,
        slugResult,
        sourceQuality.data,
        "home-deep-dive-builder",
        "scraped-evidence-builder"
      );

      return NextResponse.json({
        success: true,
        data: sourceQuality.data,
        sectionKey,
        version,
        model: "scraped-evidence-builder",
        promptHash: "home-deep-dive-builder",
        sourceQuality: sourceQuality.report,
      });
    }

    const configScope = {
      surface: "deep-dive" as const,
      category,
      sectionKey,
    };
    const storedConfig = await getSectionGenerationConfig(configScope);
    const storedSourceGroupValidation = await validateSourceGroups(
      category,
      storedConfig?.sourceGroups
    );
    const requestSourceGroupValidation = await validateSourceGroups(
      category,
      sourceGroups
    );
    if (
      sourceGroups !== undefined &&
      requestSourceGroupValidation.invalidGroups.length > 0
    ) {
      return errorResponse(
        sourceGroupValidationError(
          requestSourceGroupValidation.invalidGroups,
          requestSourceGroupValidation.availableGroups
        ),
        400
      );
    }

    let effectivePromptOverride = promptOverride ?? storedConfig?.promptOverride;
    let effectiveSourceGroups =
      sourceGroups !== undefined
        ? requestSourceGroupValidation.sourceGroups
        : storedSourceGroupValidation.sourceGroups;
    if (promptOverride !== undefined || sourceGroups !== undefined) {
      const persisted = await saveSectionGenerationConfig(configScope, {
        promptOverride: effectivePromptOverride,
        sourceGroups: effectiveSourceGroups,
      });
      effectivePromptOverride = persisted.promptOverride;
      effectiveSourceGroups = persisted.sourceGroups;
    }

    const trendName = currentData.title;
    const sectionLabel = getSectionLabel(category, sectionKey);

    const promptConfig = await getPromptConfig(category);
    const runtimeDefaults = getDeepDiveRuntimeDefaults(category);
    const effectiveModel =
      modelOverride || runtimeDefaults.model || promptConfig.model;
    const effectiveApiMode = apiMode || runtimeDefaults.apiMode;
    const effectiveReasoningEffort =
      reasoningEffort || runtimeDefaults.reasoningEffort;
    const resolvedExecutionProvider = resolveTrendPipelineProviderName(
      executionProvider
    );
    const pipelineProvider = getTrendPipelineProvider(resolvedExecutionProvider);
    const sourceList = await getSourceListForGroups(category, effectiveSourceGroups);
    const baseSystemPrompt = renderPrompt(promptConfig.systemPrompt, { sourceList });
    const groundedBasePrompt =
      `${buildSectionUserPrompt(sectionKey, sectionLabel, trendName, currentData)}\n\n` +
      `Deep-dive context:\n- Trend: ${trendName}\n- Category: ${currentData.trendLabel}\n\n` +
      `Approved source list for this regeneration:\n${sourceList}\n\n` +
      `Reference system guidance:\n${baseSystemPrompt}`;

    const grounded = await pipelineProvider.generateDeepDiveSection({
      category,
      sectionKey,
      sectionLabel,
      trendName,
      currentData: currentData as unknown as Record<string, unknown>,
      model: effectiveModel,
      temperature: promptConfig.temperature,
      apiMode: effectiveApiMode,
      reasoningEffort: effectiveReasoningEffort,
      baseUserPrompt: groundedBasePrompt,
      promptOverride: effectivePromptOverride,
      customInstructions,
      sourceGroups: effectiveSourceGroups,
      includeDebugData: debug || dryRun,
    });

    const mergedData = {
      ...currentData,
      [sectionKey]: grounded.sectionData,
    };

    const schema =
      category === "home" ? DeepDiveHomeDataSchema : DeepDiveBeautyDataSchema;
    const parsedMerged = schema.safeParse(mergedData);
    if (!parsedMerged.success) {
      return errorResponse(
        `Regenerated section failed schema validation: ${parsedMerged.error.issues
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("; ")}`,
        422
      );
    }

    let finalData: DeepDiveData = parsedMerged.data;
    if (category === "home") {
      try {
        const sourced = await sourceImagesForDeepDive(
          finalData as DeepDiveHomeData,
          trendName
        );
        const repaired = repairDeepDiveHomeData(sourced, trendName);
        finalData = enrichHomeMarketDynamicsCitations(
          await enforceDeepDiveLinkIntegrity(repaired, trendName)
        );
      } catch (error) {
        console.error("Section image sourcing failed:", error);
        const repaired = repairDeepDiveHomeData(
          finalData as DeepDiveHomeData,
          trendName
        );
        finalData = enrichHomeMarketDynamicsCitations(
          await enforceDeepDiveLinkIntegrity(repaired, trendName)
        );
      }
    } else {
      const fallbackPool = await getBeautyFallbackImagePool();
      let beautyData = repairBeautyDeepDiveImages(
        finalData as DeepDiveBeautyData,
        fallbackPool,
        slugResult
      );
      beautyData = enrichBeautyCitationCoverage(beautyData);

      const qualityReport = await evaluateBeautyDeepDiveQuality(
        beautyData,
        trendName
      );
      const duplicateIssues = await getBeautyCrossSlugDuplicateIssues(
        beautyData,
        slugResult
      );
      const allIssues = [...qualityReport.issues, ...duplicateIssues];
      if (allIssues.length > 0) {
        return errorResponse(
          `Beauty section failed quality checks: ${allIssues.join("; ")}`,
          422
        );
      }

      beautyData.slug = slugResult;
      finalData = beautyData;
    }

    const metadataContainer = finalData as DeepDiveData & {
      sectionGenerationMetadata?: SectionGenerationMetadataMap;
    };
    metadataContainer.sectionGenerationMetadata = {
      ...(metadataContainer.sectionGenerationMetadata || {}),
      [sectionKey]: {
        surface: "deep-dive",
        category,
        sectionKey,
        sourceCategory: "home",
        sourceGroups: effectiveSourceGroups,
        promptOverrideHash: effectivePromptOverride
          ? hashPrompt(effectivePromptOverride)
          : undefined,
        promptHash: grounded.promptHash,
        generatedAtUtc: new Date().toISOString(),
      },
    };
    const sourceQuality = await runDeepDiveSourceQualityGateOrThrow({
      category,
      slug: slugResult,
      payload: metadataContainer,
      trendTitle: trendName,
      useLlm: true,
      fetchMissing: true,
    });

    if (dryRun) {
      return NextResponse.json({
        success: true,
        data: sourceQuality.data,
        sectionKey,
        model: effectiveModel,
        executionProvider: resolvedExecutionProvider,
        apiMode: effectiveApiMode,
        reasoningEffort: effectiveReasoningEffort,
        promptHash: grounded.promptHash,
        sourceQuality: sourceQuality.report,
        trendPolicy: grounded.policy,
        preflight: grounded.preflight,
        refreshResult: grounded.refreshResult,
        debug: grounded.debug,
        dryRun: true,
        appliedSectionConfig: {
          promptOverride: effectivePromptOverride,
          sourceGroups: effectiveSourceGroups || [],
        },
      });
    }

    const version = await setCachedResult(
      category,
      slugResult,
      sourceQuality.data,
      grounded.promptHash,
      effectiveModel
    );

    return NextResponse.json({
      success: true,
      data: sourceQuality.data,
      sectionKey,
      version,
      model: effectiveModel,
      executionProvider: resolvedExecutionProvider,
      apiMode: effectiveApiMode,
      reasoningEffort: effectiveReasoningEffort,
      promptHash: grounded.promptHash,
      sourceQuality: sourceQuality.report,
      trendPolicy: grounded.policy,
      preflight: grounded.preflight,
      refreshResult: grounded.refreshResult,
      appliedSectionConfig: {
        promptOverride: effectivePromptOverride,
        sourceGroups: effectiveSourceGroups || [],
      },
    });
  } catch (error) {
    console.error("Section generation error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return errorResponse(`Section generation failed: ${message}`, 500);
  }
}
