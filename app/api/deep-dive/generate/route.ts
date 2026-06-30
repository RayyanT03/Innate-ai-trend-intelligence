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
  setCachedResult,
  hashPrompt,
  loadSeedData,
  SEED_MAP,
  replaceImageUrls,
  getCachedResult as getCachedVersion,
} from "@/lib/data";
import {
  getSourceList,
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
import { preserveManualDeepDiveFields } from "@/lib/deep-dive-generation";
import type { DeepDiveHomeData } from "@/types/deep-dive-home";
import type { DeepDiveBeautyData } from "@/types/deep-dive-beauty";
import type { SectionGenerationMetadataMap } from "@/types/regeneration";
import { DEEP_DIVE_CATEGORIES, type DeepDiveCategory } from "@/lib/constants";
import { errorResponse, validateSlug } from "@/lib/api-helpers";
import { getSectionGenerationConfig } from "@/lib/section-config";
import {
  getDeepDiveGenerationState,
} from "@/lib/data";
import { enqueueDeepDiveGeneration } from "@/lib/deep-dive-background";
import {
  BEAUTY_DEEP_DIVE_SECTION_KEYS,
  HOME_DEEP_DIVE_SECTION_KEYS,
  getSectionDefinition,
} from "@/lib/section-registry";
import {
  getTrendPipelineProvider,
  resolveTrendPipelineProviderName,
} from "@/lib/trend-pipeline/provider-registry";
import { runDeepDiveSourceQualityGateOrThrow } from "@/lib/deep-dive-source-quality-gate";
import { requireHubAdminOrInternalJob } from "@/lib/internal-route-auth";

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** Fallback hex values for palette cssVar tokens when LLM omits hex */
const CSS_VAR_HEX: Record<string, string> = {
  "--forest": "#2d4c3e",
  "--clay": "#b87352",
  "--ochre": "#d4a373",
  "--slate-green": "#4a5d51",
};

function containsTemporaryImageUrls(value: unknown): boolean {
  const serialized = JSON.stringify(value);
  return (
    serialized.includes("placeholder.co") ||
    serialized.includes("https://example.com/") ||
    serialized.includes("http://example.com/")
  );
}

/** "24 Feb 2026" */
function formatHomeDate(d: Date): string {
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

/** "Last Updated: Feb 24, 2026 09:15 AM" */
function formatBeautyTimestamp(d: Date): string {
  const mon = MONTHS_SHORT[d.getMonth()];
  const day = String(d.getDate()).padStart(2, "0");
  const year = d.getFullYear();
  let hours = d.getHours();
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  const hh = String(hours).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `Last Updated: ${mon} ${day}, ${year} ${hh}:${mm} ${ampm}`;
}

function isValidCategory(category: string): category is DeepDiveCategory {
  return DEEP_DIVE_CATEGORIES.includes(category as DeepDiveCategory);
}

function mergeWithBaseline(generated: unknown, baseline: unknown): unknown {
  if (Array.isArray(generated) && Array.isArray(baseline)) {
    if (baseline.length === 0) {
      return generated;
    }

    const merged = generated.map((item, index) =>
      mergeWithBaseline(item, baseline[Math.min(index, baseline.length - 1)])
    );

    if (generated.length < baseline.length) {
      merged.push(...baseline.slice(generated.length));
    }

    return merged;
  }

  if (
    generated &&
    baseline &&
    typeof generated === "object" &&
    typeof baseline === "object" &&
    !Array.isArray(generated) &&
    !Array.isArray(baseline)
  ) {
    const result: Record<string, unknown> = {
      ...(baseline as Record<string, unknown>),
    };

    for (const [key, value] of Object.entries(
      generated as Record<string, unknown>
    )) {
      result[key] = mergeWithBaseline(
        value,
        (baseline as Record<string, unknown>)[key]
      );
    }

    return result;
  }

  if (generated === undefined || generated === null) {
    return baseline;
  }

  if (typeof generated === "string" && generated.trim() === "") {
    return baseline;
  }

  return generated;
}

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

const ALL_DEEP_DIVE_SECTION_KEYS = [
  ...HOME_DEEP_DIVE_SECTION_KEYS,
  ...BEAUTY_DEEP_DIVE_SECTION_KEYS,
] as const;

type DeepDiveData = DeepDiveHomeData | DeepDiveBeautyData;
type SectionKey = (typeof ALL_DEEP_DIVE_SECTION_KEYS)[number];
type GenerateApiMode = "auto" | "chat" | "responses";
type ReasoningEffort = "minimal" | "low" | "medium" | "high";

function getDeepDiveSectionKeys(
  category: DeepDiveCategory
): readonly SectionKey[] {
  return category === "home"
    ? HOME_DEEP_DIVE_SECTION_KEYS
    : BEAUTY_DEEP_DIVE_SECTION_KEYS;
}

function getDeepDiveSectionLabel(
  category: DeepDiveCategory,
  sectionKey: SectionKey
): string {
  const definition = getSectionDefinition({
    surface: "deep-dive",
    category,
    sectionKey,
  });
  return definition?.label || sectionKey;
}

function buildGroundedSectionPrompt(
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

async function loadDeepDiveBaseline(
  category: DeepDiveCategory,
  slug: string
): Promise<DeepDiveData | null> {
  const existing = await getCachedVersion<DeepDiveData>(category, slug);
  if (existing) {
    return existing.data;
  }

  const seedFile = SEED_MAP[category]?.[slug];
  if (!seedFile) {
    return null;
  }

  return loadSeedData<DeepDiveData>(seedFile);
}

async function generateGroundedDeepDive(
  category: DeepDiveCategory,
  slug: string,
  trendName: string,
  customInstructions?: string,
  promptOverride?: string,
  debug = false,
  dryRun = false
) {
  const baseline = await loadDeepDiveBaseline(category, slug);
  if (!baseline) {
    throw new Error(`No deep-dive baseline found for ${category}/${slug}`);
  }

  const promptConfig = await getPromptConfig(category);
  const runtimeDefaults = getDeepDiveRuntimeDefaults(category);
  const effectiveModel = runtimeDefaults.model || promptConfig.model;
  const effectiveApiMode = runtimeDefaults.apiMode;
  const effectiveReasoningEffort = runtimeDefaults.reasoningEffort;
  let workingData =
    typeof structuredClone === "function"
      ? structuredClone(baseline)
      : (JSON.parse(JSON.stringify(baseline)) as DeepDiveData);
  const sectionMetadata: SectionGenerationMetadataMap = {
    ...((workingData as DeepDiveData & {
      sectionGenerationMetadata?: SectionGenerationMetadataMap;
    }).sectionGenerationMetadata || {}),
  };
  const sectionResults: Array<{
    sectionKey: SectionKey;
    promptHash: string;
    preflight: unknown;
    refreshResult: unknown;
    debug?: unknown;
  }> = [];

  for (const sectionKey of getDeepDiveSectionKeys(category)) {
    const configScope = {
      surface: "deep-dive" as const,
      category,
      sectionKey,
    };
    const storedConfig = await getSectionGenerationConfig(configScope);
    const sourceGroupValidation = await validateSourceGroups(
      category,
      storedConfig?.sourceGroups
    );
    const effectiveSourceGroups = sourceGroupValidation.sourceGroups;
    const effectivePromptOverride = promptOverride ?? storedConfig?.promptOverride;
    const sectionLabel = getDeepDiveSectionLabel(category, sectionKey);
    const sourceList = await getSourceListForGroups(category, effectiveSourceGroups);
    const baseSystemPrompt = renderPrompt(promptConfig.systemPrompt, { sourceList });
    const groundedBasePrompt =
      `${buildGroundedSectionPrompt(sectionKey, sectionLabel, trendName, workingData)}\n\n` +
      `Deep-dive context:\n- Trend: ${trendName}\n- Category: ${workingData.trendLabel}\n\n` +
      `Approved source list for this regeneration:\n${sourceList}\n\n` +
      `Reference system guidance:\n${baseSystemPrompt}`;

    const grounded = await generateGroundedDeepDiveSection({
      category,
      sectionKey,
      sectionLabel,
      trendName,
      currentData: workingData as unknown as Record<string, unknown>,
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

    workingData = {
      ...workingData,
      title: trendName,
      slug,
      [sectionKey]: grounded.sectionData,
    } as DeepDiveData;

    sectionMetadata[sectionKey] = {
      surface: "deep-dive",
      category,
      sectionKey,
      sourceCategory: category === "beauty" ? "beauty" : "home",
      sourceGroups: effectiveSourceGroups,
      promptOverrideHash: effectivePromptOverride
        ? hashPrompt(effectivePromptOverride)
        : undefined,
      promptHash: grounded.promptHash,
      generatedAtUtc: new Date().toISOString(),
    };

    sectionResults.push({
      sectionKey,
      promptHash: grounded.promptHash,
      preflight: grounded.preflight,
      refreshResult: grounded.refreshResult,
      debug: grounded.debug,
    });
  }

  const schema =
    category === "home" ? DeepDiveHomeDataSchema : DeepDiveBeautyDataSchema;
  const parsedMerged = schema.safeParse({
    ...workingData,
    title: trendName,
    slug,
    sectionGenerationMetadata: sectionMetadata,
  });

  if (!parsedMerged.success) {
    throw new Error(
      `Grounded deep dive failed schema validation: ${parsedMerged.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ")}`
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
      console.error("Grounded deep-dive home post-processing failed:", error);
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
      slug
    );
    beautyData = enrichBeautyCitationCoverage(beautyData);

    const qualityReport = await evaluateBeautyDeepDiveQuality(
      beautyData,
      trendName
    );
    const duplicateIssues = await getBeautyCrossSlugDuplicateIssues(
      beautyData,
      slug
    );
    const allIssues = [...qualityReport.issues, ...duplicateIssues];
    if (allIssues.length > 0) {
      throw new Error(`Grounded beauty deep dive failed quality checks: ${allIssues.join("; ")}`);
    }

    beautyData.slug = slug;
    finalData = beautyData;
  }

  const now = new Date();
  if (category === "home") {
    const homeData = finalData as DeepDiveHomeData;
    const dateStr = formatHomeDate(now);
    homeData.lastUpdated = dateStr;
    homeData.strategicSoWhat.lastUpdated = dateStr;
    finalData = homeData;
  } else {
    const beautyData = finalData as DeepDiveBeautyData;
    const ts = formatBeautyTimestamp(now);
    const stampSection = (section: { timestamp: string } | undefined) => {
      if (section) section.timestamp = ts;
    };
    beautyData.heroTimestamp = ts;
    stampSection(beautyData.keyProofPoints);
    stampSection(beautyData.marketDynamics);
    stampSection(beautyData.industryIntelligence);
    stampSection(beautyData.academicReports);
    stampSection(beautyData.pressNews);
    stampSection(beautyData.productImpacts);
    stampSection(beautyData.ingredientTrends);
    stampSection(beautyData.strategicSoWhat);

    stampSection(beautyData.stats);
    stampSection(beautyData.intelligence);
    stampSection(beautyData.ingredients);
    stampSection(beautyData.academicReportsLegacy);
    stampSection(beautyData.pressPulse);
    stampSection(beautyData.socialPulse);
    stampSection(beautyData.retailAudit);
    finalData = beautyData;
  }

  const compositePromptHash = hashPrompt(
    sectionResults.map((entry) => `${entry.sectionKey}:${entry.promptHash}`).join("|")
  );
  const sourceQuality = await runDeepDiveSourceQualityGateOrThrow({
    category,
    slug,
    payload: finalData,
    trendTitle: trendName,
    useLlm: true,
    fetchMissing: true,
  });

  if (dryRun) {
    return {
      success: true,
      data: sourceQuality.data,
      model: effectiveModel,
      promptHash: compositePromptHash,
      sourceQuality: sourceQuality.report,
      debug: {
        sections: sectionResults,
      },
    };
  }

  const dataToCache = await preserveManualDeepDiveFields(
    category,
    slug,
    sourceQuality.data
  );
  const version = await setCachedResult(
    category,
    slug,
    dataToCache,
    compositePromptHash,
    effectiveModel
  );

  return {
    success: true,
    data: dataToCache,
    version,
    model: effectiveModel,
    promptHash: compositePromptHash,
    sourceQuality: sourceQuality.report,
    debug: debug
      ? {
          sections: sectionResults,
        }
      : undefined,
  };
}

export async function POST(request: NextRequest) {
  const authError = requireHubAdminOrInternalJob(request);
  if (authError) return authError;

  try {
    const body = await request.json();
    const {
      category,
      slug,
      trendName,
      customInstructions,
      promptOverride,
      executionProvider,
      dryRun = false,
      debug = false,
      waitForCompletion = false,
    } = body;

    if (!category || !slug || !trendName) {
      return errorResponse("Missing required fields: category, slug, trendName", 400);
    }

    if (!isValidCategory(category)) {
      return errorResponse(
        `Invalid category: ${category}. Must be one of: ${DEEP_DIVE_CATEGORIES.join(", ")}`,
        400
      );
    }
    const slugResult = validateSlug(slug);
    if (slugResult instanceof NextResponse) {
      return slugResult;
    }
    const normalizedSlug = slugResult;
    if (!dryRun && !debug && !waitForCompletion) {
      const state = await getDeepDiveGenerationState(category, normalizedSlug);
      if (state.status === "ready") {
        return NextResponse.json({
          success: true,
          status: "ready",
          version: state.version,
        });
      }

      const queued = await enqueueDeepDiveGeneration(category, normalizedSlug);
      return NextResponse.json(
        {
          success: true,
          status: queued.status,
          queued: queued.queued,
        },
        { status: 202 }
      );
    }

    const resolvedExecutionProvider = resolveTrendPipelineProviderName(
      typeof executionProvider === "string" ? executionProvider : undefined
    );
    const pipelineProvider = getTrendPipelineProvider(resolvedExecutionProvider);
    const generated = await pipelineProvider.generateDeepDive({
      category,
      slug: normalizedSlug,
      trendName,
      customInstructions,
      promptOverride,
      debug,
    });
    const sourceQuality = await runDeepDiveSourceQualityGateOrThrow({
      category,
      slug: normalizedSlug,
      payload: generated.data as DeepDiveData,
      trendTitle: trendName,
      useLlm: true,
      fetchMissing: true,
    });

    if (dryRun) {
      return NextResponse.json({
        success: true,
        data: sourceQuality.data,
        model: generated.model,
        executionProvider: resolvedExecutionProvider,
        promptHash: generated.promptHash,
        sourceQuality: sourceQuality.report,
        debug: generated.debug,
        dryRun: true,
      });
    }

    const dataToCache = await preserveManualDeepDiveFields(
      category,
      normalizedSlug,
      sourceQuality.data
    );
    const savedVersion = await setCachedResult(
      category,
      normalizedSlug,
      dataToCache,
      generated.promptHash,
      generated.model
    );

    return NextResponse.json({
      success: true,
      data: dataToCache,
      version: savedVersion,
      model: generated.model,
      executionProvider: resolvedExecutionProvider,
      promptHash: generated.promptHash,
      sourceQuality: sourceQuality.report,
      debug: generated.debug,
    });

    const promptConfig = await getPromptConfig(category);
    const sourceList = await getSourceList(category);
    const systemPrompt = `${renderPrompt(promptConfig.systemPrompt, { sourceList })}

NON-NEGOTIABLE REMEDIATION RULES:
1. Use ONLY approved sources from the provided source list. Do not use "real-sounding" invented publications.
2. Each deep dive must be materially distinct for its trend. Do NOT reuse canned metrics, palette codes, retailer lists, trade shows, or editorial placeholders across unrelated trends.
3. If you cannot support an exact metric with a real source, use qualitative directional language instead of fabricated numbers.
3b. Keep marketDynamics metric values compact (short directional value), and put nuance in description text.
4. News & Media entries must reference real, traceable articles; any "Read Article" style CTA must include a real HTTPS article URL on an approved source domain that resolves (not a 404/dead placeholder).
5. Retailer observations, lifestyle references, and trade shows must be specific to the requested trend rather than repeating a generic template.`;
    const baseUserPrompt = renderPrompt(promptConfig.userPromptTemplate, {
      trendName,
    });
    const userPrompt = resolveEditableUserPrompt(
      baseUserPrompt,
      promptOverride,
      customInstructions
    );

    const schema =
      category === "home" ? DeepDiveHomeDataSchema : DeepDiveBeautyDataSchema;
    const attemptUserPrompts =
      category === "beauty"
        ? [
            userPrompt,
            `${userPrompt}

REMEDIATION RETRY:
- Rewrite sections so they are uniquely tailored to "${trendName}" and do not reuse generic/canned language.
- Ensure stats metrics and press headlines are materially different from unrelated trends.
- Use only approved publication/source names from the source list.
- Provide real, non-placeholder HTTPS image URLs for hero, press, and social blocks.`,
          ]
        : [userPrompt];

    let promptHash = hashPrompt(systemPrompt + userPrompt);
    let finalData: DeepDiveHomeData | DeepDiveBeautyData | null = null;
    let lastIssues: string[] = [];

    for (const attemptUserPrompt of attemptUserPrompts) {
      promptHash = hashPrompt(systemPrompt + attemptUserPrompt);

      const rawData = await generateStructuredJSON({
        model: promptConfig.model,
        temperature: promptConfig.temperature,
        systemPrompt,
        userPrompt: attemptUserPrompt,
      });

      let parsedData: DeepDiveHomeData | DeepDiveBeautyData | null = null;
      const parseResult = schema.safeParse(rawData);

      if (parseResult.success) {
        parsedData = parseResult.data as DeepDiveHomeData | DeepDiveBeautyData;
      }

      // Some model responses are structurally close but miss exact array lengths.
      // Recover by merging onto current cached/seed baseline before failing hard.
      if (!parsedData && category === "home") {
        let baseline: DeepDiveHomeData | null = null;
        const existing = await getCachedVersion<DeepDiveHomeData>(
          category,
          normalizedSlug
        );
        const existingData = existing?.data ?? null;
        if (existingData) {
          baseline = existingData;
        } else {
          const seedFile = SEED_MAP[category]?.[normalizedSlug];
          if (seedFile) {
            baseline = await loadSeedData<DeepDiveHomeData>(seedFile);
          }
        }

        if (baseline) {
          const merged = mergeWithBaseline(rawData, baseline);
          const mergedParse = schema.safeParse(merged);
          if (mergedParse.success) {
            parsedData = mergedParse.data as DeepDiveHomeData;
          }
        }
      }

      if (!parsedData) {
        const parseError = parseResult.success ? null : parseResult.error;
        if (!parseError) {
          lastIssues = ["Unknown parse error"];
        } else {
          lastIssues = parseError!.issues.map(
            (i) => `${i.path.join(".")}: ${i.message}`
          );
        }
        continue;
      }

      (parsedData as unknown as Record<string, unknown>).slug = normalizedSlug;

      if (category === "home") {
        let homeData = parsedData as DeepDiveHomeData;

        for (const color of homeData.palette.colors) {
          if (!color.hex) {
            color.hex = CSS_VAR_HEX[color.cssVar] ?? "#888888";
          }
        }

        homeData = repairDeepDiveHomeData(homeData, trendName);
        homeData = enrichHomeMarketDynamicsCitations(homeData);

        try {
          const sourcedData = await sourceImagesForDeepDive(homeData, trendName);
          homeData = repairDeepDiveHomeData(sourcedData, trendName);
          homeData = enrichHomeMarketDynamicsCitations(homeData);

          if (containsTemporaryImageUrls(homeData)) {
            const seedFile = SEED_MAP[category]?.[normalizedSlug];
            if (seedFile) {
              const seedData = await loadSeedData<unknown>(seedFile);
              homeData = repairDeepDiveHomeData(
                replaceImageUrls(homeData, seedData) as DeepDiveHomeData,
                trendName
              );
              homeData = enrichHomeMarketDynamicsCitations(homeData);
            }
          }
        } catch (error) {
          console.error("Deep dive image sourcing failed, falling back to seed:", error);
          const seedFile = SEED_MAP[category]?.[normalizedSlug];
          if (seedFile) {
            try {
              const seedData = await loadSeedData<unknown>(seedFile);
              homeData = repairDeepDiveHomeData(
                replaceImageUrls(homeData, seedData) as DeepDiveHomeData,
                trendName
              );
              homeData = enrichHomeMarketDynamicsCitations(homeData);
            } catch {
              // Keep repaired output when seed replacement fails.
            }
          }
        }

        finalData = homeData;
      } else {
        let beautyData = parsedData as DeepDiveBeautyData;
        const seedFile = SEED_MAP[category]?.[normalizedSlug];
        if (seedFile) {
          try {
            const seedData = await loadSeedData<unknown>(seedFile);
            beautyData = replaceImageUrls(beautyData, seedData) as DeepDiveBeautyData;
          } catch {
            // keep generated data
          }
        }

        const fallbackPool = await getBeautyFallbackImagePool();
        beautyData = repairBeautyDeepDiveImages(beautyData, fallbackPool, normalizedSlug);
        beautyData = enrichBeautyCitationCoverage(beautyData);

        const qualityReport = await evaluateBeautyDeepDiveQuality(
          beautyData,
          trendName
        );
        const duplicateIssues = await getBeautyCrossSlugDuplicateIssues(
          beautyData,
          normalizedSlug
        );

        const allIssues = [...qualityReport.issues, ...duplicateIssues];
        if (allIssues.length > 0) {
          lastIssues = allIssues;
          continue;
        }

        finalData = beautyData;
      }

      if (finalData) {
        break;
      }
    }

    if (!finalData) {
      return NextResponse.json(
        {
          error: "Generated deep dive failed quality/validation checks",
          issues: lastIssues,
        },
        { status: 422 }
      );
    }

    // Stamp real server timestamp so the UI shows actual generation date
    const now = new Date();
    if (category === "home") {
      const homeData = finalData as DeepDiveHomeData;
      const dateStr = formatHomeDate(now);
      homeData.lastUpdated = dateStr;
      homeData.strategicSoWhat.lastUpdated = dateStr;
      finalData = (await enforceDeepDiveLinkIntegrity(
        homeData,
        trendName
      )) as typeof finalData;
    } else {
      const beautyData = finalData as DeepDiveBeautyData;
      const ts = formatBeautyTimestamp(now);
      const stampSection = (section: { timestamp: string } | undefined) => {
        if (section) section.timestamp = ts;
      };
      beautyData.heroTimestamp = ts;
      stampSection(beautyData.keyProofPoints);
      stampSection(beautyData.marketDynamics);
      stampSection(beautyData.industryIntelligence);
      stampSection(beautyData.academicReports);
      stampSection(beautyData.pressNews);
      stampSection(beautyData.productImpacts);
      stampSection(beautyData.ingredientTrends);
      stampSection(beautyData.strategicSoWhat);

      stampSection(beautyData.stats);
      stampSection(beautyData.intelligence);
      stampSection(beautyData.ingredients);
      stampSection(beautyData.academicReportsLegacy);
      stampSection(beautyData.pressPulse);
      stampSection(beautyData.socialPulse);
      stampSection(beautyData.retailAudit);
    }

    const legacySourceQuality = await runDeepDiveSourceQualityGateOrThrow({
      category,
      slug: normalizedSlug,
      payload: finalData,
      trendTitle: trendName,
      useLlm: true,
      fetchMissing: true,
    });

    const legacyDataToCache = await preserveManualDeepDiveFields(
      category,
      normalizedSlug,
      legacySourceQuality.data as DeepDiveHomeData | DeepDiveBeautyData
    );
    const version = await setCachedResult(
      category,
      normalizedSlug,
      legacyDataToCache,
      promptHash,
      promptConfig.model
    );

    return NextResponse.json({
      success: true,
      data: legacyDataToCache,
      source: "generated",
      model: promptConfig.model,
      promptHash,
      sourceQuality: legacySourceQuality.report,
      version,
    });
  } catch (error) {
    console.error("Deep dive generation error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return errorResponse(`Generation failed: ${message}`, 500);
  }
}

export async function GET(request: NextRequest) {
  const category = request.nextUrl.searchParams.get("category");
  const trendName = request.nextUrl.searchParams.get("trendName");

  if (!category || !trendName) {
    return errorResponse("Missing required fields: category, trendName", 400);
  }

  if (!isValidCategory(category)) {
    return errorResponse(
      `Invalid category: ${category}. Must be one of: ${DEEP_DIVE_CATEGORIES.join(", ")}`,
      400
    );
  }

  const promptConfig = await getPromptConfig(category);
  const prompt = renderPrompt(promptConfig.userPromptTemplate, { trendName });

  return NextResponse.json({ prompt });
}
