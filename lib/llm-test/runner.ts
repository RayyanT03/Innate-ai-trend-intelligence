/**
 * Test Runner — Orchestrates the test matrix execution
 *
 * Builds test configurations from matrix options, executes them with
 * progress tracking, and collects results with cost guardrails.
 *
 * Phase 5 additions:
 * - Perplexity and OpenAI Responses API providers
 * - Sectional strategy
 * - Prompt variants (source-focused, grounding, anti-hallucination, etc.)
 * - LLM judge evaluation (opt-in)
 * - Citation verification (opt-in)
 */

import { z } from "zod";
import type {
  TestConfig,
  TestResult,
  TestRun,
  TestMatrixOptions,
  GenerationType,
  LLMResponseMeta,
  EvaluationResult,
  PromptVariant,
} from "./types";
import type { LLMProvider } from "./providers/base";
import type { StrategyInput } from "./strategies/single-call";
import { executeSingleCall, LLMParseError } from "./strategies/single-call";
import { executeTwoStep } from "./strategies/two-step";
import { executeSectional } from "./strategies/sectional";
import { openaiProvider } from "./providers/openai";
import { anthropicProvider } from "./providers/anthropic";
import { googleProvider } from "./providers/google";
import { perplexityProvider } from "./providers/perplexity";
import { openaiResponsesProvider } from "./providers/openai-responses";
import { calculateCost, getModelConfig } from "./cost-calculator";
import { zodToJsonSchema, wrapWithCoT, relaxSchema } from "./schema-converter";
import { evaluateSchema } from "./evaluators/schema-validator";
import { evaluateArrayCompliance } from "./evaluators/array-compliance";
import { evaluateEnumAdherence } from "./evaluators/enum-adherence";
import { evaluateContentQuality } from "./evaluators/content-quality";
import { evaluateSourceAccuracy } from "./evaluators/source-accuracy";
import { evaluateHallucinations } from "./evaluators/hallucination";
import { evaluateLLMJudge } from "./evaluators/llm-judge";
import { verifyCitations } from "./evaluators/citation-verification";
import { saveRun, computeSummary } from "./results-store";
import { getPromptConfig, renderPrompt } from "../prompts";
import { getSourceList } from "../sources";
import { HomeOverviewDataSchema } from "../schemas/home-overview";
import { DeepDiveHomeDataSchema } from "../schemas/home-deep-dive";
import { DeepDiveBeautyDataSchema } from "../schemas/beauty-deep-dive";

// ---------------------------------------------------------------------------
// Schema / Prompt mapping
// ---------------------------------------------------------------------------

const SCHEMA_MAP: Record<GenerationType, z.ZodType> = {
  "home-overview": HomeOverviewDataSchema,
  "home-deep-dive": DeepDiveHomeDataSchema,
  "beauty-deep-dive": DeepDiveBeautyDataSchema,
};

const PROMPT_CATEGORY_MAP: Record<GenerationType, string> = {
  "home-overview": "home-overview",
  "home-deep-dive": "home",
  "beauty-deep-dive": "beauty",
};

const SOURCE_CATEGORY_MAP: Record<GenerationType, string> = {
  "home-overview": "home",
  "home-deep-dive": "home",
  "beauty-deep-dive": "beauty",
};

const TREND_NAMES: Record<GenerationType, string> = {
  "home-overview": "", // No trend name needed
  "home-deep-dive": "Biophilic Design",
  "beauty-deep-dive": "Matcha Beauty",
};

/** Whether the top-level schema for a generation type is an array (vs. object). */
const EXPECTS_ARRAY: Record<GenerationType, boolean> = {
  "home-overview": true,   // z.array(HomeTrendSectionSchema).length(5)
  "home-deep-dive": false, // z.object({ slug, category, ... })
  "beauty-deep-dive": false, // z.object({ slug, category, ... })
};

// ---------------------------------------------------------------------------
// Prompt variant augmentations (Phase 5c)
// ---------------------------------------------------------------------------

const PROMPT_VARIANT_PREFIXES: Record<PromptVariant, string> = {
  baseline: "",
  "source-focused":
    "You MUST cite specific, verifiable sources for every claim. Include the publication name, date, and article title where possible. Never fabricate a source — if you don't know a real source, say 'Industry observation' instead.\n\n",
  grounding:
    "Only make claims that are supported by publicly available data from 2025-2026. For statistics, cite the exact report (e.g., 'Mintel UK Home Fragrance Report 2026'). For trends, reference specific articles or trade show observations.\n\n",
  "anti-hallucination":
    "Do NOT fabricate statistics, growth percentages, market sizes, or publication names. If you are uncertain about a specific number, describe the trend qualitatively instead. It is better to say 'growing rapidly' than to invent '23% growth'.\n\n",
  "gpt41-optimized":
    "INSTRUCTIONS: Follow these requirements exactly and literally. Do not hedge, qualify, or add disclaimers. Every field must be populated with specific, concrete content. Do not use vague phrases like 'various sources suggest' — name the exact source. Do not use placeholder text — every description must be a substantive paragraph.\n\n",
  "detailed-examples":
    `Here is an example of a high-quality trend entry with proper source citations:
{
  "title": "Biophilic Design",
  "description": "The integration of natural elements into interior spaces continues to accelerate, driven by post-pandemic wellness priorities. Moss walls, living plant installations, and natural material palettes dominate premium retail displays. WGSN's 2026 Interior Forecast identifies 'rewilding the home' as a key macro trend, with 78% of surveyed designers incorporating biophilic elements into residential projects.",
  "source": "WGSN Interior Forecast 2026",
  "imageUrl": "https://placeholder.co/600x400",
  "imageAlt": "Biophilic interior design with living moss wall and natural wood furniture",
  "slug": "biophilic-design",
  "whyItMatters": "M&S Home has expanded botanical-scented candle ranges by 40% for AW26, signaling sustained retailer appetite.",
  "horizon": "3-5 years",
  "confidence": "High",
  "rankWithinCategory": 1
}
Use this level of specificity and source citation for ALL trend entries.\n\n`,
};

// ---------------------------------------------------------------------------
// Provider mapping
// ---------------------------------------------------------------------------

function getProvider(modelId: string): LLMProvider {
  const config = getModelConfig(modelId);
  switch (config.provider) {
    case "openai":
      return openaiProvider;
    case "anthropic":
      return anthropicProvider;
    case "google":
      return googleProvider;
    case "perplexity":
      return perplexityProvider;
    case "openai-responses":
      return openaiResponsesProvider;
    default:
      throw new Error(`Unknown provider for model: ${modelId}`);
  }
}

// ---------------------------------------------------------------------------
// Test matrix builder
// ---------------------------------------------------------------------------

export function buildTestMatrix(options: TestMatrixOptions): TestConfig[] {
  const configs: TestConfig[] = [];
  const variants = options.promptVariants ?? ["baseline"];

  for (const model of options.models) {
    for (const generationType of options.generationTypes) {
      for (const strategy of options.strategies) {
        for (const outputFormat of options.outputFormats) {
          for (const cot of options.chainOfThought) {
            for (const temp of options.temperatures) {
              for (const strictness of options.schemaStrictness) {
                for (const variant of variants) {
                  for (let rep = 0; rep < options.repetitions; rep++) {
                    configs.push({
                      model,
                      generationType,
                      strategy,
                      outputFormat,
                      chainOfThought: cot,
                      temperature: temp,
                      schemaStrictness: strictness,
                      promptVariant: variant === "baseline" ? undefined : variant,
                      modelParams: options.modelParams,
                    });
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  return configs;
}

// ---------------------------------------------------------------------------
// Phase presets
// ---------------------------------------------------------------------------

export function getPhaseMatrix(phase: number | string): TestMatrixOptions {
  const allModels = [
    "gpt-4.1", "gpt-4o",
    "claude-sonnet-4-20250514",
    "gemini-2.5-pro",
    "gpt-4.1-mini", "gemini-2.5-flash",
    "gpt-4.1-nano", "gemini-2.5-flash-lite",
  ];
  const allGenTypes: GenerationType[] = ["home-overview", "home-deep-dive", "beauty-deep-dive"];

  // Support string phase IDs (e.g., "5a", "5b")
  const phaseStr = String(phase);

  switch (phaseStr) {
    case "1":
      // Model Shootout — baseline comparison
      return {
        models: allModels,
        generationTypes: allGenTypes,
        strategies: ["single"],
        outputFormats: ["json_object"],
        chainOfThought: [false],
        temperatures: [0.7],
        schemaStrictness: ["strict"],
        repetitions: 2,
      };
    case "2":
      // Strategy Comparison — top 3 from Phase 1b (83.3% pass rate each)
      return {
        models: ["gpt-4o", "claude-sonnet-4-20250514", "gemini-2.5-flash-lite"],
        generationTypes: allGenTypes,
        strategies: ["single", "two-step"],
        outputFormats: ["json_object", "structured_outputs"],
        chainOfThought: [false],
        temperatures: [0.7],
        schemaStrictness: ["strict"],
        repetitions: 2,
      };
    case "3":
      // Prompt Optimization — best model from Phase 2 (defaulting to gpt-4o)
      return {
        models: ["gpt-4o"],
        generationTypes: allGenTypes,
        strategies: ["single"],
        outputFormats: ["json_object"],
        chainOfThought: [false, true],
        temperatures: [0.3, 0.7],
        schemaStrictness: ["strict", "relaxed"],
        repetitions: 2,
      };
    case "4":
      // Budget Tier — cheapest models
      return {
        models: ["gpt-4.1-nano", "gemini-2.5-flash-lite", "gpt-4.1-mini"],
        generationTypes: allGenTypes,
        strategies: ["single"],
        outputFormats: ["json_object"],
        chainOfThought: [false],
        temperatures: [0.7],
        schemaStrictness: ["strict"],
        repetitions: 2,
      };

    // -----------------------------------------------------------------------
    // Phase 5 sub-phases
    // -----------------------------------------------------------------------
    case "5a":
      // Perplexity Baseline — sonar + sonar-pro, json_object + structured_outputs
      return {
        models: ["sonar", "sonar-pro"],
        generationTypes: allGenTypes,
        strategies: ["single"],
        outputFormats: ["json_object", "structured_outputs"],
        chainOfThought: [false],
        temperatures: [0.7],
        schemaStrictness: ["strict"],
        repetitions: 2,
        modelParams: {
          search_context_size: "high",
          search_recency_filter: "year",
        },
      };
    case "5b":
      // Sectional Strategy — GPT-4.1 + GPT-4o, single vs sectional
      return {
        models: ["gpt-4.1", "gpt-4o"],
        generationTypes: allGenTypes,
        strategies: ["single", "sectional"],
        outputFormats: ["structured_outputs"],
        chainOfThought: [false],
        temperatures: [0.7],
        schemaStrictness: ["strict"],
        repetitions: 2,
      };
    case "5c":
      // Prompt Permutations — GPT-4.1 with all prompt variants
      return {
        models: ["gpt-4.1"],
        generationTypes: allGenTypes,
        strategies: ["single"],
        outputFormats: ["structured_outputs"],
        chainOfThought: [false],
        temperatures: [0.7],
        schemaStrictness: ["strict"],
        promptVariants: [
          "baseline",
          "source-focused",
          "grounding",
          "anti-hallucination",
          "gpt41-optimized",
          "detailed-examples",
        ],
        repetitions: 2,
      };
    case "5c-control":
      // Prompt Permutations control — GPT-4o baseline prompt
      return {
        models: ["gpt-4o"],
        generationTypes: allGenTypes,
        strategies: ["single"],
        outputFormats: ["structured_outputs"],
        chainOfThought: [false],
        temperatures: [0.7],
        schemaStrictness: ["strict"],
        repetitions: 2,
      };
    case "5d":
      // LLM Judge calibration — run a small set and judge them
      return {
        models: ["gpt-4.1", "gpt-4o"],
        generationTypes: ["home-overview"],
        strategies: ["single"],
        outputFormats: ["structured_outputs"],
        chainOfThought: [false],
        temperatures: [0.7],
        schemaStrictness: ["strict"],
        repetitions: 3,
      };
    case "5f":
      // OpenAI Responses API — GPT-4.1 with web search
      return {
        models: ["gpt-4.1-web"],
        generationTypes: allGenTypes,
        strategies: ["single"],
        outputFormats: ["structured_outputs"],
        chainOfThought: [false],
        temperatures: [0.7],
        schemaStrictness: ["strict"],
        repetitions: 2,
      };
    case "5g":
      // Gemini Fix — test fixed structured outputs with relaxed schema
      // (Gemini's constrained decoder can't handle schemas with many states,
      // so we use relaxed mode which strips array constraints and enums)
      return {
        models: ["gemini-2.5-flash"],
        generationTypes: allGenTypes,
        strategies: ["single"],
        outputFormats: ["json_object", "structured_outputs"],
        chainOfThought: [false],
        temperatures: [0.7],
        schemaStrictness: ["relaxed"],
        repetitions: 2,
      };
    case "5g-grounded":
      // Gemini with Google Search grounding
      return {
        models: ["gemini-2.5-flash"],
        generationTypes: allGenTypes,
        strategies: ["single"],
        outputFormats: ["json_object"],
        chainOfThought: [false],
        temperatures: [0.7],
        schemaStrictness: ["strict"],
        repetitions: 2,
        modelParams: { googleSearch: true },
      };
    default:
      throw new Error(`Unknown phase: ${phase}. Valid: 1-4, 5a, 5b, 5c, 5c-control, 5d, 5f, 5g, 5g-grounded`);
  }
}

// ---------------------------------------------------------------------------
// Estimate cost for a test matrix (dry run)
// ---------------------------------------------------------------------------

export function estimateMatrixCost(configs: TestConfig[]): {
  totalEstimatedCost: number;
  perModel: Record<string, { count: number; estimatedCost: number }>;
} {
  // Average token estimates per generation type
  const TOKEN_ESTIMATES: Record<GenerationType, { input: number; output: number }> = {
    "home-overview": { input: 8000, output: 12000 },
    "home-deep-dive": { input: 6000, output: 10000 },
    "beauty-deep-dive": { input: 6000, output: 8000 },
  };

  let totalEstimatedCost = 0;
  const perModel: Record<string, { count: number; estimatedCost: number }> = {};

  for (const config of configs) {
    const est = TOKEN_ESTIMATES[config.generationType];
    // Two-step uses ~40% more tokens, sectional uses ~60% more (5 smaller calls)
    const multiplier = config.strategy === "two-step" ? 1.4
      : config.strategy === "sectional" ? 1.6
      : 1.0;
    const inputTokens = Math.round(est.input * multiplier);
    const outputTokens = Math.round(est.output * multiplier);
    const cost = calculateCost(config.model, inputTokens, outputTokens);

    totalEstimatedCost += cost;
    if (!perModel[config.model]) {
      perModel[config.model] = { count: 0, estimatedCost: 0 };
    }
    perModel[config.model].count++;
    perModel[config.model].estimatedCost += cost;
  }

  return {
    totalEstimatedCost: Math.round(totalEstimatedCost * 100) / 100,
    perModel,
  };
}

// ---------------------------------------------------------------------------
// Execute a single test
// ---------------------------------------------------------------------------

/** Options that control which evaluators run */
interface EvalOptions {
  /** Run LLM-as-judge evaluation (Phase 5d). Default: false */
  runLLMJudge?: boolean;
  /** Run citation URL verification (Phase 5e). Default: false */
  runCitationVerification?: boolean;
}

async function executeTest(
  config: TestConfig,
  knownSources: string[],
  evalOptions: EvalOptions = {},
): Promise<TestResult> {
  const id = `${config.model}-${config.generationType}-${config.strategy}-${Date.now()}`;
  const startTime = Date.now();

  try {
    // Get prompts
    const promptCategory = PROMPT_CATEGORY_MAP[config.generationType];
    const sourceCategory = SOURCE_CATEGORY_MAP[config.generationType];
    const promptConfig = await getPromptConfig(promptCategory);
    const sourceList = await getSourceList(sourceCategory);

    let systemPrompt = renderPrompt(promptConfig.systemPrompt, { sourceList });
    let userPrompt = promptConfig.userPromptTemplate;
    const trendName = TREND_NAMES[config.generationType];
    if (trendName) {
      userPrompt = renderPrompt(userPrompt, { trendName });
    }

    // Apply prompt variant augmentation (Phase 5c)
    if (config.promptVariant) {
      const prefix = PROMPT_VARIANT_PREFIXES[config.promptVariant] ?? "";
      if (prefix) {
        systemPrompt = prefix + systemPrompt;
      }
    }

    // Get schema
    const schema = SCHEMA_MAP[config.generationType];
    let jsonSchema: Record<string, unknown> | undefined;
    let structuredOutputWrapped = false;
    if (config.outputFormat === "structured_outputs") {
      jsonSchema = zodToJsonSchema(schema);
      if (config.schemaStrictness === "relaxed") {
        jsonSchema = relaxSchema(jsonSchema);
      }
      if (config.chainOfThought) {
        jsonSchema = wrapWithCoT(jsonSchema);
      }
      // OpenAI structured outputs requires root type: "object".
      // If our schema is a root array (e.g. home-overview), wrap it.
      if (jsonSchema.type === "array") {
        jsonSchema = {
          type: "object",
          properties: { items: jsonSchema },
          required: ["items"],
          additionalProperties: false,
        };
        structuredOutputWrapped = true;
      }
    }

    // Get provider
    const provider = getProvider(config.model);
    const modelConfig = getModelConfig(config.model);

    // Execute strategy
    let strategyOutput;

    if (config.strategy === "sectional") {
      // Sectional strategy — parallel per-section calls
      strategyOutput = await executeSectional({
        provider,
        config,
        systemPrompt,
        sourceList,
        maxTokens: Math.min(modelConfig.maxOutputTokens, 32768),
        jsonSchema,
      });
    } else {
      // Single-call or two-step strategy
      const strategyInput: StrategyInput = {
        provider,
        config,
        systemPrompt,
        userPrompt,
        maxTokens: Math.min(modelConfig.maxOutputTokens, 32768),
        jsonSchema,
        expectsArray: EXPECTS_ARRAY[config.generationType],
      };

      strategyOutput = config.strategy === "two-step"
        ? await executeTwoStep(strategyInput)
        : await executeSingleCall(strategyInput);
    }

    // If we wrapped an array schema in an object for structured outputs, unwrap it
    if (structuredOutputWrapped && strategyOutput.parsedOutput != null && typeof strategyOutput.parsedOutput === "object") {
      const wrapped = strategyOutput.parsedOutput as Record<string, unknown>;
      if (Array.isArray(wrapped.items)) {
        strategyOutput.parsedOutput = wrapped.items;
      }
    }

    const latencyMs = Date.now() - startTime;
    const costUsd = calculateCost(
      config.model,
      strategyOutput.totalInputTokens,
      strategyOutput.totalOutputTokens,
    );

    // For structured outputs, convert null values to undefined so Zod .optional() accepts them.
    const dataForEval = config.outputFormat === "structured_outputs"
      ? convertNullsToUndefined(strategyOutput.parsedOutput)
      : strategyOutput.parsedOutput;

    // Run evaluators (sync evaluators first, async ones after)
    const evaluation = runEvaluators(
      dataForEval,
      schema,
      knownSources,
    );

    // Async evaluators (opt-in)
    if (evalOptions.runLLMJudge) {
      evaluation.llmJudge = await evaluateLLMJudge(
        dataForEval,
        config.generationType,
        knownSources,
      );
    }

    // Collect citations from provider response
    const allCitations: string[] = [];
    for (const resp of strategyOutput.responses) {
      if (resp.citations) {
        allCitations.push(...resp.citations);
      }
    }

    if (evalOptions.runCitationVerification && allCitations.length > 0) {
      evaluation.citationVerification = await verifyCitations(allCitations);
    }

    const responseMeta: LLMResponseMeta = {
      inputTokens: strategyOutput.totalInputTokens,
      outputTokens: strategyOutput.totalOutputTokens,
      latencyMs,
      rawOutput: strategyOutput.responses.map((r) => r.content).join("\n---STEP---\n"),
      finishReason: strategyOutput.responses[strategyOutput.responses.length - 1].finishReason,
      ...(allCitations.length > 0 ? { citations: allCitations } : {}),
    };

    return {
      id,
      config,
      response: responseMeta,
      evaluation,
      costUsd,
      timestamp: new Date().toISOString(),
    };
  } catch (err) {
    const latencyMs = Date.now() - startTime;

    // Extract raw content and token counts from LLMParseError
    let rawOutput = "";
    let inputTokens = 0;
    let outputTokens = 0;
    let costUsd = 0;
    if (err instanceof LLMParseError) {
      rawOutput = err.rawContent;
      for (const r of err.responses) {
        inputTokens += r.inputTokens;
        outputTokens += r.outputTokens;
      }
      costUsd = calculateCost(config.model, inputTokens, outputTokens);
    }

    return {
      id,
      config,
      response: {
        inputTokens,
        outputTokens,
        latencyMs,
        rawOutput,
        finishReason: "error",
      },
      evaluation: emptyEvaluation(),
      costUsd,
      timestamp: new Date().toISOString(),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// ---------------------------------------------------------------------------
// Structured outputs null → undefined conversion
// ---------------------------------------------------------------------------

/**
 * Recursively convert null values to undefined in an object/array tree.
 * OpenAI structured outputs returns null for optional fields, but Zod
 * .optional() expects undefined (field absence), not null.
 */
function convertNullsToUndefined(data: unknown): unknown {
  if (data === null) return undefined;
  if (Array.isArray(data)) return data.map(convertNullsToUndefined);
  if (typeof data === "object" && data !== null) {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      const converted = convertNullsToUndefined(value);
      if (converted !== undefined) {
        result[key] = converted;
      }
    }
    return result;
  }
  return data;
}

// ---------------------------------------------------------------------------
// Evaluator suite
// ---------------------------------------------------------------------------

function runEvaluators(
  data: unknown,
  schema: z.ZodType,
  knownSources: string[],
): EvaluationResult {
  return {
    schema: evaluateSchema(data, schema),
    arrayCompliance: evaluateArrayCompliance(data, schema),
    enumAdherence: evaluateEnumAdherence(data, schema),
    contentQuality: evaluateContentQuality(data),
    sourceAccuracy: evaluateSourceAccuracy(data, knownSources),
    hallucination: evaluateHallucinations(data),
  };
}

function emptyEvaluation(): EvaluationResult {
  return {
    schema: { pass: false, issueCount: 0, issues: [] },
    arrayCompliance: { totalArrays: 0, compliantArrays: 0, complianceRate: 0, violations: [] },
    enumAdherence: { totalEnumFields: 0, compliantFields: 0, adherenceRate: 0, violations: [] },
    contentQuality: { score: 0, richness: 0, uniqueness: 0, specificity: 0 },
    sourceAccuracy: { totalCitations: 0, validCitations: 0, accuracyRate: 0, invalidSources: [] },
    hallucination: { flagCount: 0, flags: [] },
  };
}

// ---------------------------------------------------------------------------
// Run executor with progress tracking
// ---------------------------------------------------------------------------

export interface RunProgress {
  completed: number;
  total: number;
  currentModel: string;
  currentGenType: string;
  cumulativeCost: number;
}

export type ProgressCallback = (progress: RunProgress) => void;

export async function executeRun(
  name: string,
  phase: number | string,
  configs: TestConfig[],
  options: {
    maxCost?: number;
    concurrency?: number;
    onProgress?: ProgressCallback;
    /** Enable LLM-as-judge evaluation for all tests in this run */
    runLLMJudge?: boolean;
    /** Enable citation URL verification for all tests in this run */
    runCitationVerification?: boolean;
  } = {},
): Promise<TestRun> {
  const {
    maxCost = Infinity,
    concurrency = 1,
    onProgress,
    runLLMJudge = false,
    runCitationVerification = false,
  } = options;

  // Generate run ID
  const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  // Collect known sources for the evaluator
  const homeSources = await loadSourceList("home");
  const beautySources = await loadSourceList("beauty");
  const knownSources = [...homeSources, ...beautySources];

  const evalOptions: EvalOptions = {
    runLLMJudge,
    runCitationVerification,
  };

  const run: TestRun = {
    id: runId,
    name,
    phase,
    status: "running",
    createdAt: new Date().toISOString(),
    configs,
    results: [],
    totalCostUsd: 0,
    maxCostUsd: maxCost,
  };

  // Save initial state
  await saveRun(run);

  // Execute tests sequentially (concurrency=1) or in batches
  for (let i = 0; i < configs.length; i += concurrency) {
    const batch = configs.slice(i, i + concurrency);

    // Check cost guard
    if (run.totalCostUsd >= maxCost) {
      run.status = "aborted";
      run.completedAt = new Date().toISOString();
      run.summary = computeSummary(run);
      await saveRun(run);
      return run;
    }

    const batchResults = await Promise.all(
      batch.map((config) => executeTest(config, knownSources, evalOptions)),
    );

    for (const result of batchResults) {
      run.results.push(result);
      run.totalCostUsd += result.costUsd;
    }

    // Progress callback
    if (onProgress) {
      const lastConfig = batch[batch.length - 1];
      onProgress({
        completed: run.results.length,
        total: configs.length,
        currentModel: lastConfig.model,
        currentGenType: lastConfig.generationType,
        cumulativeCost: run.totalCostUsd,
      });
    }

    // Save periodically
    await saveRun(run);
  }

  run.status = "completed";
  run.completedAt = new Date().toISOString();
  run.summary = computeSummary(run);
  await saveRun(run);

  return run;
}

// ---------------------------------------------------------------------------
// Helper: Load flat source list
// ---------------------------------------------------------------------------

async function loadSourceList(category: string): Promise<string[]> {
  try {
    const { getSources } = await import("../sources");
    const sources = await getSources(category);
    return Object.values(sources).flat();
  } catch {
    return [];
  }
}
