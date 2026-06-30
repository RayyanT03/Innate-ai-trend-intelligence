/**
 * LLM Test Framework — Core Types
 *
 * All interfaces for test configuration, execution, and results.
 */

// ---------------------------------------------------------------------------
// Generation types (maps to existing schema categories)
// ---------------------------------------------------------------------------
export type GenerationType = "home-overview" | "home-deep-dive" | "beauty-deep-dive";

// ---------------------------------------------------------------------------
// Model & Provider
// ---------------------------------------------------------------------------
export type ProviderName = "openai" | "anthropic" | "google" | "perplexity" | "openai-responses";

export interface ModelConfig {
  id: string;
  provider: ProviderName;
  displayName: string;
  tier: 1 | 2 | 3;
  inputCostPer1M: number;  // USD per 1M input tokens
  outputCostPer1M: number; // USD per 1M output tokens
  maxOutputTokens: number;
  supportsStructuredOutputs: boolean;
}

// ---------------------------------------------------------------------------
// Call strategy
// ---------------------------------------------------------------------------
export type CallStrategy = "single" | "two-step" | "sectional";

// ---------------------------------------------------------------------------
// Output format
// ---------------------------------------------------------------------------
export type OutputFormat = "json_object" | "structured_outputs";

// ---------------------------------------------------------------------------
// Prompt variants (Phase 5c)
// ---------------------------------------------------------------------------
export type PromptVariant =
  | "baseline"
  | "source-focused"
  | "grounding"
  | "anti-hallucination"
  | "gpt41-optimized"
  | "detailed-examples";

// ---------------------------------------------------------------------------
// Test configuration
// ---------------------------------------------------------------------------
export interface TestConfig {
  model: string;
  generationType: GenerationType;
  strategy: CallStrategy;
  outputFormat: OutputFormat;
  chainOfThought: boolean;
  temperature: number;
  schemaStrictness: "strict" | "relaxed";
  /** Prompt variant for Phase 5c testing */
  promptVariant?: PromptVariant;
  /** Extra model params (e.g., presence_penalty, search_domain_filter) */
  modelParams?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// LLM response metadata
// ---------------------------------------------------------------------------
export interface LLMResponseMeta {
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  rawOutput: string;
  finishReason: string;
  /** Perplexity / OpenAI Responses API citations */
  citations?: string[];
  /** Perplexity search results */
  searchResults?: { title: string; url: string; snippet: string }[];
}

// ---------------------------------------------------------------------------
// Evaluation metrics
// ---------------------------------------------------------------------------
export interface SchemaMetrics {
  pass: boolean;
  issueCount: number;
  issues: string[];
}

export interface ArrayComplianceMetrics {
  totalArrays: number;
  compliantArrays: number;
  complianceRate: number;
  violations: { path: string; expected: number; actual: number }[];
}

export interface EnumAdherenceMetrics {
  totalEnumFields: number;
  compliantFields: number;
  adherenceRate: number;
  violations: { path: string; expected: string[]; actual: string }[];
}

export interface ContentQualityMetrics {
  score: number; // 0-100
  richness: number;
  uniqueness: number;
  specificity: number;
}

export interface SourceAccuracyMetrics {
  totalCitations: number;
  validCitations: number;
  accuracyRate: number;
  invalidSources: string[];
}

export interface HallucinationMetrics {
  flagCount: number;
  flags: { type: string; path: string; value: string }[];
}

// ---------------------------------------------------------------------------
// LLM-as-Judge metrics (Phase 5d)
// ---------------------------------------------------------------------------
export interface LLMJudgeMetrics {
  factualPlausibility: number;   // 1-10
  topicalRelevance: number;      // 1-10
  claimSourceAlignment: number;  // 1-10
  specificity: number;           // 1-10
  coherence: number;             // 1-10
  overallScore: number;          // 1-10 (average)
  flaggedClaims: { claim: string; reason: string }[];
  reasoning: string;
}

// ---------------------------------------------------------------------------
// Citation verification metrics (Phase 5e)
// ---------------------------------------------------------------------------
export interface CitationVerificationMetrics {
  totalUrls: number;
  reachableUrls: number;
  unreachableUrls: number;
  reachabilityRate: number;
  results: { url: string; status: number | "error"; reachable: boolean }[];
}

export interface EvaluationResult {
  schema: SchemaMetrics;
  arrayCompliance: ArrayComplianceMetrics;
  enumAdherence: EnumAdherenceMetrics;
  contentQuality: ContentQualityMetrics;
  sourceAccuracy: SourceAccuracyMetrics;
  hallucination: HallucinationMetrics;
  /** LLM-as-judge evaluation (opt-in, Phase 5d) */
  llmJudge?: LLMJudgeMetrics;
  /** Citation URL verification (opt-in, Phase 5e) */
  citationVerification?: CitationVerificationMetrics;
}

// ---------------------------------------------------------------------------
// Single test result
// ---------------------------------------------------------------------------
export interface TestResult {
  id: string;
  config: TestConfig;
  response: LLMResponseMeta;
  evaluation: EvaluationResult;
  costUsd: number;
  timestamp: string;
  error?: string;
}

// ---------------------------------------------------------------------------
// Test run (collection of results)
// ---------------------------------------------------------------------------
export type RunStatus = "pending" | "running" | "completed" | "failed" | "aborted";

export interface TestRun {
  id: string;
  name: string;
  phase: number | string;
  status: RunStatus;
  createdAt: string;
  completedAt?: string;
  configs: TestConfig[];
  results: TestResult[];
  totalCostUsd: number;
  maxCostUsd: number;
  summary?: RunSummary;
}

// ---------------------------------------------------------------------------
// Run summary (computed after completion)
// ---------------------------------------------------------------------------
export interface RunSummary {
  totalTests: number;
  passedTests: number;
  failedTests: number;
  errorTests: number;
  passRate: number;
  avgLatencyMs: number;
  avgContentQuality: number;
  avgSourceAccuracy: number;
  totalCostUsd: number;
  bestModel: string;
  bestModelPassRate: number;
}

// ---------------------------------------------------------------------------
// Test matrix builder
// ---------------------------------------------------------------------------
export interface TestMatrixOptions {
  models: string[];
  generationTypes: GenerationType[];
  strategies: CallStrategy[];
  outputFormats: OutputFormat[];
  chainOfThought: boolean[];
  temperatures: number[];
  schemaStrictness: ("strict" | "relaxed")[];
  repetitions: number;
  /** Prompt variants to test (Phase 5c) */
  promptVariants?: PromptVariant[];
  /** Extra model params applied to all configs */
  modelParams?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// CLI options
// ---------------------------------------------------------------------------
export interface CLIOptions {
  phase?: number | string;
  models?: string[];
  generationTypes?: GenerationType[];
  dryRun?: boolean;
  maxCost?: number;
  repetitions?: number;
  concurrency?: number;
  promptVariant?: PromptVariant;
}
