import "server-only";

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
import {
  buildBeautyDeepDiveData,
  normalizeBeautyDeepDiveData,
} from "@/lib/beauty-deep-dive-builder";
import type { DeepDiveHomeData } from "@/types/deep-dive-home";
import type { DeepDiveBeautyData } from "@/types/deep-dive-beauty";
import type { SectionGenerationMetadataMap } from "@/types/regeneration";
import { DEEP_DIVE_CATEGORIES, type DeepDiveCategory } from "@/lib/constants";
import { getSectionGenerationConfig } from "@/lib/section-config";
import {
  BEAUTY_DEEP_DIVE_SECTION_KEYS,
  HOME_DEEP_DIVE_SECTION_KEYS,
  getSectionDefinition,
} from "@/lib/section-registry";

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

export type GenerateApiMode = "auto" | "chat" | "responses";
export type ReasoningEffort = "minimal" | "low" | "medium" | "high";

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

export function getDeepDiveRuntimeDefaults(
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

export interface RuntimeDeepDiveGenerationRequest {
  category: DeepDiveCategory;
  slug: string;
  trendName: string;
  customInstructions?: string;
  promptOverride?: string;
  debug?: boolean;
}

export interface RuntimeDeepDiveGenerationResult {
  data: DeepDiveData;
  model: string;
  promptHash: string;
  debug?: {
    sections: Array<{
      sectionKey: SectionKey;
      promptHash: string;
      preflight: unknown;
      refreshResult: unknown;
      debug?: unknown;
    }>;
  };
}

export async function generateRuntimeDeepDive(
  request: RuntimeDeepDiveGenerationRequest
): Promise<RuntimeDeepDiveGenerationResult> {
  const {
    category,
    slug,
    trendName,
    customInstructions,
    promptOverride,
    debug = false,
  } = request;

  if (!DEEP_DIVE_CATEGORIES.includes(category)) {
    throw new Error(`Unsupported deep-dive category: ${category}`);
  }

  if (category === "home") {
    const built = await buildHomeDeepDiveData(slug);
    if (built) {
      return {
        data: built,
        model: "scraped-evidence-builder",
        promptHash: "home-deep-dive-builder",
      };
    }
  }

  if (category === "beauty") {
    const built = await buildBeautyDeepDiveData(slug);
    if (!built) {
      throw new Error(`No Beauty hub trend found for ${slug}`);
    }

    return {
      data: normalizeBeautyDeepDiveData(built, slug),
      model: "scraped-evidence-builder",
      promptHash: "beauty-deep-dive-builder",
    };
  }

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
      includeDebugData: debug,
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
      sourceCategory: category,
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

  if (!debug) {
    return {
      data: finalData,
      model: effectiveModel,
      promptHash: hashPrompt(
        sectionResults.map((entry) => `${entry.sectionKey}:${entry.promptHash}`).join("|")
      ),
    };
  }

  return {
    data: finalData,
    model: effectiveModel,
    promptHash: hashPrompt(
      sectionResults.map((entry) => `${entry.sectionKey}:${entry.promptHash}`).join("|")
    ),
    debug: {
      sections: sectionResults,
    },
  };
}

export interface LegacyDeepDiveGenerationRequest {
  category: DeepDiveCategory;
  slug: string;
  trendName: string;
  customInstructions?: string;
  promptOverride?: string;
}

export async function generateLegacyDeepDive(
  request: LegacyDeepDiveGenerationRequest
): Promise<RuntimeDeepDiveGenerationResult> {
  const { category, slug, trendName, customInstructions, promptOverride } = request;
  const promptConfig = await getPromptConfig(category);
  const sourceList = await getSourceList(category);
  const systemPrompt = `${renderPrompt(promptConfig.systemPrompt, { sourceList })}

Return ONLY valid JSON. Do not wrap in markdown fences.`;
  const userPrompt = resolveEditableUserPrompt(
    promptConfig.userPromptTemplate.replace(/{{trendName}}/g, trendName),
    promptOverride,
    customInstructions
  );
  const promptHash = hashPrompt(systemPrompt + userPrompt);
  const rawData = await generateStructuredJSON({
    model: promptConfig.model,
    temperature: promptConfig.temperature,
    systemPrompt,
    userPrompt,
    maxTokens: 16000,
  });

  const baseline = await loadDeepDiveBaseline(category, slug);
  if (!baseline) {
    throw new Error(`No deep-dive baseline found for ${category}/${slug}`);
  }

  const merged = mergeWithBaseline(rawData, baseline);
  const schema =
    category === "home" ? DeepDiveHomeDataSchema : DeepDiveBeautyDataSchema;
  const parsed = schema.safeParse(merged);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")
    );
  }

  let finalData: DeepDiveData = parsed.data;
  if (category === "home") {
    const homeData = finalData as DeepDiveHomeData;
    homeData.title = trendName;
    homeData.slug = slug;
    if (homeData.palette?.colors) {
      for (const color of homeData.palette.colors) {
        if (color.cssVar && !color.hex) {
          color.hex = CSS_VAR_HEX[color.cssVar] ?? "#888888";
        }
      }
    }

    if (containsTemporaryImageUrls(homeData)) {
      try {
        const sourced = await sourceImagesForDeepDive(homeData, trendName);
        finalData = enrichHomeMarketDynamicsCitations(
          await enforceDeepDiveLinkIntegrity(
            repairDeepDiveHomeData(sourced, trendName),
            trendName
          )
        );
      } catch (error) {
        console.error("Deep-dive image sourcing failed:", error);
        const seedFile = SEED_MAP.home?.[slug];
        if (seedFile) {
          try {
            const seedBaseline = await loadSeedData<DeepDiveHomeData>(seedFile);
            finalData = replaceImageUrls(homeData, seedBaseline) as DeepDiveHomeData;
          } catch {
            finalData = homeData;
          }
        } else {
          finalData = homeData;
        }
      }
    } else {
      finalData = enrichHomeMarketDynamicsCitations(
        await enforceDeepDiveLinkIntegrity(
          repairDeepDiveHomeData(homeData, trendName),
          trendName
        )
      );
    }

    const dateStr = formatHomeDate(new Date());
    (finalData as DeepDiveHomeData).lastUpdated = dateStr;
    (finalData as DeepDiveHomeData).strategicSoWhat.lastUpdated = dateStr;
  } else {
    const beautyData = finalData as DeepDiveBeautyData;
    const fallbackPool = await getBeautyFallbackImagePool();
    let normalized = normalizeBeautyDeepDiveData(beautyData, slug);
    normalized = repairBeautyDeepDiveImages(normalized, fallbackPool, slug);
    normalized = enrichBeautyCitationCoverage(normalized);

    const qualityReport = await evaluateBeautyDeepDiveQuality(
      normalized,
      trendName
    );
    const duplicateIssues = await getBeautyCrossSlugDuplicateIssues(normalized, slug);
    const allIssues = [...qualityReport.issues, ...duplicateIssues];
    if (allIssues.length > 0) {
      throw new Error(`Beauty deep dive failed quality checks: ${allIssues.join("; ")}`);
    }

    const ts = formatBeautyTimestamp(new Date());
    normalized.heroTimestamp = ts;
    const stampSection = (section: { timestamp: string } | undefined) => {
      if (section) section.timestamp = ts;
    };
    stampSection(normalized.keyProofPoints);
    stampSection(normalized.marketDynamics);
    stampSection(normalized.industryIntelligence);
    stampSection(normalized.academicReports);
    stampSection(normalized.pressNews);
    stampSection(normalized.productImpacts);
    stampSection(normalized.ingredientTrends);
    stampSection(normalized.strategicSoWhat);
    stampSection(normalized.stats);
    stampSection(normalized.intelligence);
    stampSection(normalized.ingredients);
    stampSection(normalized.academicReportsLegacy);
    stampSection(normalized.pressPulse);
    stampSection(normalized.socialPulse);
    stampSection(normalized.retailAudit);
    finalData = normalized;
  }

  return {
    data: finalData,
    model: promptConfig.model,
    promptHash,
  };
}
