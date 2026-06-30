import { readFile } from "node:fs/promises";
import path from "node:path";

interface SupportSourceRow {
  sourceName: string;
  articleCount: number;
  relevantArticleCount: number;
  highlyRelevantArticleCount: number;
  preferredHighlyRelevantArticleCount: number;
}

interface SupportSummary {
  articleCount: number;
  relevantArticleCount: number;
  highlyRelevantArticleCount: number;
  relevantDistinctSources: number;
  highlyRelevantDistinctSources: number;
  preferredHighlyRelevantArticleCount: number;
  topSources: SupportSourceRow[];
}

interface GateResult {
  pass: boolean;
  reasons: string[];
}

interface CorroborationMetrics {
  relevantDistinctSources: number;
  highlyRelevantDistinctSources: number;
  preferredHighlyRelevantArticleCount: number;
  highRelevanceDesiredGroupCoverage: number;
  lowRelevanceArticleCount: number;
  dominantSourceShare: number;
}

interface SelectionMetrics {
  totalScore: number;
  distinctSources: number;
  imageCoverage: number;
  desiredGroupCoverage: number;
  avoidHits: number;
}

interface ArtifactArticle {
  id: number;
  sourceName: string;
  title: string;
  articleUrl: string;
  description?: string;
}

interface ScoringSelectionStage {
  selection: ArtifactArticle[];
  baseMetrics: SelectionMetrics;
  corroboration: CorroborationMetrics;
}

interface ScoringModelResult {
  key: string;
  provider: string;
  apiMode?: string;
  reasoningEffort?: string;
  latencyMs?: number;
  scoringRationale?: string;
  selection?: ScoringSelectionStage;
  evidenceGate?: GateResult;
  error?: string;
}

interface ScoringCaseArtifact {
  caseId: string;
  label: string;
  supportSummary: SupportSummary;
  deterministicGate: GateResult;
  deterministicCandidateGate: GateResult;
  deterministicFull: ScoringSelectionStage;
  deterministicCandidate: ScoringSelectionStage;
  modelResults: ScoringModelResult[];
}

interface SupportSweepArtifact {
  caseId: string;
  label: string;
  supportSummary: SupportSummary;
  deterministicFull: ScoringSelectionStage;
  deterministicCandidate: ScoringSelectionStage;
}

interface CoveragePlan {
  missingCoverage: string[];
  weakArticleIds: number[];
  replacementArticleIds: number[];
  rationale: string;
}

interface FalsifierPlan {
  isOverstated: boolean;
  counterSignals: string[];
  disprovalQueries: string[][];
  shouldRepair: boolean;
  rationale: string;
}

interface FullLoopModelResult {
  key: string;
  provider: string;
  model: string;
  latencyMs?: number;
  coveragePlan?: CoveragePlan;
  falsifierPlan?: FalsifierPlan;
  rerankRationale?: string;
  criticStage?: ScoringSelectionStage;
  rerankStage?: ScoringSelectionStage;
  error?: string;
}

interface FullLoopCaseArtifact {
  caseId: string;
  label: string;
  currentMetrics: SelectionMetrics;
  iterativeMetrics: SelectionMetrics;
  weightedStage: ScoringSelectionStage;
  modelResults: FullLoopModelResult[];
}

export interface WorkflowStage {
  name: string;
  owner: string;
  model: string;
  tools: string[];
  why: string;
  output: string;
  prompt: string;
}

export interface GateRule {
  label: string;
  threshold: string;
  reason: string;
}

export interface CaseBenchmarkRow {
  caseId: string;
  label: string;
  broadHighSources: number;
  broadHighArticles: number;
  broadPreferredHighArticles: number;
  topSources: SupportSourceRow[];
  deterministicFinalHighSources: number;
  deterministicFinalLowRelevance: number;
  deterministicFinalScore: number;
  deterministicGatePass: boolean | null;
  supportGap: number;
  bestScorer?: {
    label: string;
    apiMode: string;
    totalScore: number;
    highSources: number;
    lowRelevance: number;
    gatePass: boolean;
    rationale: string;
  };
}

export interface FullLoopSpotlight {
  caseId: string;
  label: string;
  weightedBaselineScore: number;
  weightedBaselineHighSources: number;
  weightedBaselineLowRelevance: number;
  bestRun?: {
    label: string;
    totalScore: number;
    highSources: number;
    lowRelevance: number;
    coveragePlan?: CoveragePlan;
    falsifierPlan?: FalsifierPlan;
    rerankRationale?: string;
    selectionTitles: string[];
  };
}

export interface SampleComparison {
  title: string;
  caseLabel: string;
  observation: string;
  supportSummary: string;
  baselineTitles: string[];
  improvedTitles: string[];
}

export interface AgentResearchData {
  workflowStages: WorkflowStage[];
  gateRules: GateRule[];
  benchmarkRows: CaseBenchmarkRow[];
  fullLoopSpotlights: FullLoopSpotlight[];
  sampleComparisons: SampleComparison[];
  overview: {
    benchmarkCaseCount: number;
    averageBroadHighSources: number;
    averageDeterministicHighSources: number;
    averageSupportGap: number;
    deterministicPassCount: number;
    llmScorerWins: number;
  };
}

const ARTIFACTS_DIR = path.join(
  process.cwd(),
  "llm-research-testing",
  "artifacts"
);

const WORKFLOW_STAGES: WorkflowStage[] = [
  {
    name: "Broad Support Sweep",
    owner: "Deterministic",
    model: "None",
    tools: ["Full scraped corpus", "SQLite evidence index", "Targeted query groups"],
    why: "Measure how much corroboration actually exists before we collapse the topic into a small final pack.",
    output:
      "A support summary with relevant source families, highly relevant article counts, and high-weight-source coverage.",
    prompt:
      "Search the corpus with multiple narrow query groups built from the retrieval brief. Union the results and keep source-by-source support counts before any final selection happens.",
  },
  {
    name: "Bounded Article Scorer",
    owner: "LLM",
    model: "GPT-5.4 Chat Completions low",
    tools: ["Structured JSON schema", "10-article candidate pool"],
    why: "Score direct relevance more semantically than the deterministic heuristic while staying bounded and measurable.",
    output:
      "A JSON score per article with direct relevance, corroboration value, source priority, penalty, and rationale.",
    prompt:
      "You are scoring article candidates for a trends evidence pack. Return JSON only. Score direct relevance, corroboration value, source priority, image value, and penalty. Prefer direct proof over proxy evidence and do not reward source weight when the article is generic.",
  },
  {
    name: "Coverage Critic",
    owner: "LLM",
    model: "GPT-5.4 Responses low",
    tools: ["Structured JSON schema", "Selected pack + bounded repair pool"],
    why: "Force the pack to cover missing angles and replace weak evidence instead of accepting the first pass.",
    output:
      "Missing coverage labels, weak article IDs, replacement article IDs, and a short rationale.",
    prompt:
      "You are a bounded evidence-pack critic. Return JSON only. You may only use the provided article IDs. Prefer stronger direct relevance, fuller desired-angle coverage, more citations from higher-weight sources, and basic source diversity.",
  },
  {
    name: "Falsifier",
    owner: "LLM",
    model: "GPT-5.4 Responses low",
    tools: ["Structured JSON schema", "Selected pack + candidate pool"],
    why: "Challenge the trend before we narrate it. This is the closest thing to a real research sanity check.",
    output:
      "Counter-signals, disproval query groups, and a repair recommendation.",
    prompt:
      "You are a skeptical reviewer for a bounded trends evidence pack. Return JSON only. Look for overstatement, weak proof, publisher monoculture, or lexical-noise false positives.",
  },
  {
    name: "Repair + Final Rerank",
    owner: "Hybrid",
    model: "Deterministic repair, then GPT-5.4 Responses low",
    tools: ["Repair search", "Bounded rerank JSON schema"],
    why: "Use missing-coverage and falsifier signals to pull in stronger support, then lock a final evidence pack from a bounded pool.",
    output:
      "A final pack of exactly eight articles with better coverage, less noise, and better source distribution.",
    prompt:
      "Pick exactly 8 article IDs from the provided bounded pool. Maximize direct relevance, desired-group coverage, evidence quality, image-ready citations, and citations from higher-weight sources when they directly strengthen the pack.",
  },
  {
    name: "Hard Evidence Gate",
    owner: "Deterministic",
    model: "None",
    tools: ["Support summary", "Final-pack corroboration metrics"],
    why: "Stop weakly corroborated trends from getting narrated just because the pack sounds plausible.",
    output:
      "Pass or fail, with explicit reasons the pack is still too thin or too concentrated.",
    prompt:
      "Require enough broad support and enough highly relevant final-pack sources before the narrator can run.",
  },
  {
    name: "Narrator",
    owner: "LLM",
    model: "GPT-5.4 low",
    tools: ["Locked evidence pack", "Strict source grounding"],
    why: "The LLM should synthesize once the evidence is already chosen, not use prose generation to hide retrieval flaws.",
    output:
      "Trend copy, proof summary, or section narrative grounded entirely in the final pack.",
    prompt:
      "Write from the provided evidence pack only. Do not introduce new entities, proof points, or examples not already present in the selected articles.",
  },
];

const GATE_RULES: GateRule[] = [
  {
    label: "Broad support must be real",
    threshold: "At least 4 highly relevant distinct sources",
    reason: "This prevents soft monoculture topics from masquerading as corroborated trends.",
  },
  {
    label: "Broad support must be dense",
    threshold: "At least 10-12 highly relevant articles",
    reason: "A trend should have more than a few isolated hits before we trust it as a reportable signal.",
  },
  {
    label: "Final pack cannot collapse",
    threshold: "At least 4 highly relevant distinct sources in the final pack",
    reason: "We want corroboration in the surfaced pack, not just in the hidden support pool.",
  },
  {
    label: "Low-relevance filler is capped",
    threshold: "No more than 1 low-relevance article",
    reason: "The pack should not include generic seasonal or market-noise fillers just to reach eight citations.",
  },
  {
    label: "Single-source dominance is capped",
    threshold: "Dominant source share must stay at or below 0.50",
    reason: "A trend pack should not become a disguised publisher summary.",
  },
  {
    label: "Desired-angle coverage must be explicit",
    threshold: "All or all-but-one desired groups must be supported",
    reason: "The pack should prove the actual framing, not just include lexical neighbors.",
  },
];

function mean(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }

  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function trimTitle(title: string): string {
  return title.length > 110 ? `${title.slice(0, 107)}...` : title;
}

function modelLabel(key: string): string {
  if (key.includes("chat")) return "GPT-5.4 chat low";
  if (key.includes("responses-high")) return "GPT-5.4 responses high";
  if (key.includes("responses-low")) return "GPT-5.4 responses low";
  if (key.includes("gemini")) return "Gemini 3.1 Pro Preview";
  if (key.includes("sonnet")) return "Claude Sonnet 4.6";
  if (key.includes("opus")) return "Claude Opus 4.6";
  return key;
}

function formatApiMode(apiMode?: string): string {
  if (apiMode === "chat_completions") return "Chat Completions";
  if (apiMode === "responses") return "Responses";
  return "N/A";
}

async function readJsonFile<T>(filename: string): Promise<T> {
  const raw = await readFile(path.join(ARTIFACTS_DIR, filename), "utf8");
  return JSON.parse(raw) as T;
}

function getBestScorerRun(caseArtifact: ScoringCaseArtifact) {
  return caseArtifact.modelResults
    .filter((result) => result.selection)
    .sort((left, right) => {
      const leftScore = left.selection?.baseMetrics.totalScore ?? Number.NEGATIVE_INFINITY;
      const rightScore =
        right.selection?.baseMetrics.totalScore ?? Number.NEGATIVE_INFINITY;
      if (left.evidenceGate?.pass !== right.evidenceGate?.pass) {
        return Number(right.evidenceGate?.pass) - Number(left.evidenceGate?.pass);
      }
      return rightScore - leftScore;
    })[0];
}

function getBestFullLoopRun(caseArtifact: FullLoopCaseArtifact) {
  return caseArtifact.modelResults
    .filter((result) => result.rerankStage)
    .sort((left, right) => {
      const leftScore =
        left.rerankStage?.baseMetrics.totalScore ?? Number.NEGATIVE_INFINITY;
      const rightScore =
        right.rerankStage?.baseMetrics.totalScore ?? Number.NEGATIVE_INFINITY;
      return rightScore - leftScore;
    })[0];
}

export async function getAgentResearchData(): Promise<AgentResearchData> {
  const [supportData, scoringData, fullLoopData] = await Promise.all([
    readJsonFile<SupportSweepArtifact[]>(
      "llm-scoring-benchmark-support-only-8cases-2026-03-18.json"
    ),
    readJsonFile<ScoringCaseArtifact[]>(
      "llm-scoring-benchmark-api-and-model-4cases-v2-2026-03-18.json"
    ),
    readJsonFile<FullLoopCaseArtifact[]>(
      "full-loop-model-benchmark-critic-api-effort-home-2cases.json"
    ),
  ]);

  const scoringByCaseId = new Map(
    scoringData.map((caseArtifact) => [caseArtifact.caseId, caseArtifact] as const)
  );

  const benchmarkRows = supportData.map((caseArtifact) => {
    const scoringArtifact = scoringByCaseId.get(caseArtifact.caseId);
    const bestScorer = scoringArtifact ? getBestScorerRun(scoringArtifact) : undefined;
    return {
      caseId: caseArtifact.caseId,
      label: caseArtifact.label,
      broadHighSources: caseArtifact.supportSummary.highlyRelevantDistinctSources,
      broadHighArticles: caseArtifact.supportSummary.highlyRelevantArticleCount,
      broadPreferredHighArticles:
        caseArtifact.supportSummary.preferredHighlyRelevantArticleCount,
      topSources: caseArtifact.supportSummary.topSources.slice(0, 4),
      deterministicFinalHighSources:
        caseArtifact.deterministicFull.corroboration.highlyRelevantDistinctSources,
      deterministicFinalLowRelevance:
        caseArtifact.deterministicFull.corroboration.lowRelevanceArticleCount,
      deterministicFinalScore: caseArtifact.deterministicFull.baseMetrics.totalScore,
      deterministicGatePass: scoringArtifact?.deterministicGate.pass ?? null,
      supportGap:
        caseArtifact.supportSummary.highlyRelevantDistinctSources -
        caseArtifact.deterministicFull.corroboration.highlyRelevantDistinctSources,
      bestScorer: bestScorer?.selection
        ? {
            label: modelLabel(bestScorer.key),
            apiMode: formatApiMode(bestScorer.apiMode),
            totalScore: bestScorer.selection.baseMetrics.totalScore,
            highSources:
              bestScorer.selection.corroboration.highlyRelevantDistinctSources,
            lowRelevance: bestScorer.selection.corroboration.lowRelevanceArticleCount,
            gatePass: Boolean(bestScorer.evidenceGate?.pass),
            rationale: bestScorer.scoringRationale || "No rationale captured.",
          }
        : undefined,
    };
  });

  const fullLoopSpotlights = fullLoopData.map((caseArtifact) => {
    const bestRun = getBestFullLoopRun(caseArtifact);
    return {
      caseId: caseArtifact.caseId,
      label: caseArtifact.label,
      weightedBaselineScore: caseArtifact.weightedStage.baseMetrics.totalScore,
      weightedBaselineHighSources:
        caseArtifact.weightedStage.corroboration.highlyRelevantDistinctSources,
      weightedBaselineLowRelevance:
        caseArtifact.weightedStage.corroboration.lowRelevanceArticleCount,
      bestRun: bestRun?.rerankStage
        ? {
            label: modelLabel(bestRun.key),
            totalScore: bestRun.rerankStage.baseMetrics.totalScore,
            highSources:
              bestRun.rerankStage.corroboration.highlyRelevantDistinctSources,
            lowRelevance: bestRun.rerankStage.corroboration.lowRelevanceArticleCount,
            coveragePlan: bestRun.coveragePlan,
            falsifierPlan: bestRun.falsifierPlan,
            rerankRationale: bestRun.rerankRationale,
            selectionTitles: bestRun.rerankStage.selection
              .slice(0, 5)
              .map((article) => trimTitle(article.title)),
          }
        : undefined,
    };
  });

  const deodorantCase = scoringData.find(
    (caseArtifact) => caseArtifact.caseId === "beauty-food-coded-deodorant"
  );
  const biophilicCase = fullLoopData.find(
    (caseArtifact) => caseArtifact.caseId === "home-biophilic-proof-points"
  );
  const bestBiophilicRun = biophilicCase ? getBestFullLoopRun(biophilicCase) : undefined;
  const sampleComparisons: SampleComparison[] = [];

  if (deodorantCase) {
    const bestScorer = getBestScorerRun(deodorantCase);
    sampleComparisons.push({
      title: "Food-coded deodorant still has unused corroboration",
      caseLabel: deodorantCase.label,
      observation:
        "The corpus already contains many corroborating source families, but the final pack still collapses to too few highly relevant sources. That is why the hard gate fails even when the topic looks strong.",
      supportSummary: `${deodorantCase.supportSummary.highlyRelevantDistinctSources} highly relevant source families exist in broad support, but the deterministic final pack only surfaces ${deodorantCase.deterministicFull.corroboration.highlyRelevantDistinctSources}.`,
      baselineTitles: deodorantCase.deterministicCandidate.selection
        .slice(0, 4)
        .map((article) => trimTitle(article.title)),
      improvedTitles:
        bestScorer?.selection?.selection
          .slice(0, 4)
          .map((article) => trimTitle(article.title)) ?? [],
    });
  }

  if (biophilicCase && bestBiophilicRun?.rerankStage) {
    sampleComparisons.push({
      title: "Biophilic is where the full loop currently looks strongest",
      caseLabel: biophilicCase.label,
      observation:
        "The critic plus falsifier loop improves the final pack by removing generic home-tour fillers and raising the count of highly relevant supporting source families.",
      supportSummary:
        "Broad support is deep enough here that the loop can repair rather than invent. This is the best current example of why a critic stage is worth keeping.",
      baselineTitles: biophilicCase.weightedStage.selection
        .slice(0, 4)
        .map((article) => trimTitle(article.title)),
      improvedTitles: bestBiophilicRun.rerankStage.selection
        .slice(0, 4)
        .map((article) => trimTitle(article.title)),
    });
  }

  return {
    workflowStages: WORKFLOW_STAGES,
    gateRules: GATE_RULES,
    benchmarkRows,
    fullLoopSpotlights,
    sampleComparisons,
    overview: {
      benchmarkCaseCount: benchmarkRows.length,
      averageBroadHighSources: round1(
        mean(benchmarkRows.map((row) => row.broadHighSources))
      ),
      averageDeterministicHighSources: round1(
        mean(benchmarkRows.map((row) => row.deterministicFinalHighSources))
      ),
      averageSupportGap: round1(mean(benchmarkRows.map((row) => row.supportGap))),
      deterministicPassCount: benchmarkRows.filter(
        (row) => row.deterministicGatePass === true
      ).length,
      llmScorerWins: benchmarkRows.filter((row) => {
        if (!row.bestScorer) {
          return false;
        }

        return row.bestScorer.totalScore > row.deterministicFinalScore;
      }).length,
    },
  };
}

export function getEngineeringBrief(data: AgentResearchData): string {
  return [
    "Agent Research Engineering Brief",
    "================================",
    "",
    "Goal",
    "----",
    "We are redesigning how hub sections, section trends, and deep-dive sections are generated from a 12-month scraped-article corpus. The main goal is to surface stronger trends, a more exhaustive and more relevant evidence pack per trend, and images that remain grounded in the final cited sources.",
    "",
    "Current Data And Infra",
    "----------------------",
    "Corpus root used in research: /home/user/projects/innate-staging/data-collection/collected",
    "Observed during this spike:",
    "- 123 top-level source folders",
    "- 1089 articles.jsonl files",
    "- about 6.3 GB of scraped data",
    "- latest broad-support sweep covers 10 benchmark cases",
    "",
    "Current storage / retrieval shape:",
    "- SQLite evidence index over article-level records",
    "- FTS-style search over title, description, body, URL",
    "- retrieval unit is the whole article, not a normalized snippet, claim, entity, or article-image bundle",
    "",
    "Current Production Flow",
    "-----------------------",
    "Hub sections:",
    "1. Route chooses policy + prompt variants and calls generateGroundedHubSection(...).",
    "2. Preflight checks freshness/coverage from the SQLite evidence index.",
    "3. First LLM pass clusters the full metadata universe into candidate trends.",
    "4. Another pass expands support IDs; deterministic repair backfills support.",
    "5. Evidence packs are built, final trends are written, then validation/repair runs.",
    "6. Image/citation repair happens after writing.",
    "",
    "Deep dives:",
    "1. Route loads policy and preflight.",
    "2. Metadata is ranked with trendName + sectionLabel + fixed keywords.",
    "3. Top metadata rows are hydrated and merged with one FTS search result set.",
    "4. The merged evidence pack is passed to the LLM for section writing.",
    "5. Citations and images are enriched afterward.",
    "",
    "Main Problems Found",
    "-------------------",
    "1. Trend discovery happens too early from metadata-only evidence.",
    "2. Candidate-specific retrieval is materially better than section-level ranking, but the current system uses it too late.",
    "3. Image repair is post-hoc and can break provenance.",
    "4. Search is blunt: token OR queries, weak phrase/entity control, and no bounded critic loop.",
    "5. The final pack often collapses broad corroboration into too few source families.",
    "",
    "What The Benchmarks Say",
    "-----------------------",
    `- Average highly relevant source families in broad support: ${data.overview.averageBroadHighSources}`,
    `- Average highly relevant source families in the deterministic final pack: ${data.overview.averageDeterministicHighSources}`,
    `- Average support gap left on the table: ${data.overview.averageSupportGap}`,
    `- Cases with bounded LLM scorer results so far: ${data.overview.llmScorerWins} scorer wins out of 4 compared scorer cases`,
    "",
    "Representative cases:",
    "- Food-coded deodorant: broad support is strong, but the final pack still under-surfaces corroborating source families.",
    "- Biophilic proof points: critic + falsifier loop improves the pack meaningfully by removing generic home-tour fillers.",
    "- Whole-body deodorant: broad support is genuinely narrow, so this kind of topic should probably be narrowed or failed, not narrated as a strong corroborated trend.",
    "",
    "Recommended Architecture",
    "------------------------",
    "1. Broad support sweep (deterministic)",
    "   - Search the corpus with several query groups from a retrieval brief.",
    "   - Measure source-family corroboration before final-pack selection.",
    "",
    "2. Bounded article scorer (LLM)",
    "   - Recommended current default: GPT-5.4 Chat Completions low",
    "   - Score a bounded candidate pool for direct relevance, corroboration value, source priority, image value, and penalty.",
    "",
    "3. Coverage critic (LLM)",
    "   - Recommended current default: GPT-5.4 Responses low",
    "   - Inputs: brief + current pack + bounded repair pool",
    "   - Outputs: missing coverage, weak IDs, replacement IDs",
    "",
    "4. Falsifier (LLM)",
    "   - Recommended current default: GPT-5.4 Responses low",
    "   - Inputs: current pack + bounded candidate pool",
    "   - Outputs: counter-signals, disproval queries, whether to repair",
    "",
    "5. Repair + final rerank (hybrid)",
    "   - Deterministic repair search from critic/falsifier signals",
    "   - Optional final bounded rerank by the LLM",
    "",
    "6. Hard evidence sufficiency gate (deterministic)",
    "   - Broad support high sources >= 4",
    "   - Broad support high articles >= 10-12",
    "   - Final pack high sources >= 4",
    "   - Final pack low-relevance fillers <= 1",
    "   - Dominant-source share <= 0.50",
    "",
    "7. Narrator (LLM)",
    "   - Only after the evidence pack passes the gate",
    "",
    "Why This Looks More Like Frontier-Lab Research Workflows",
    "--------------------------------------------------------",
    "The architecture is intentionally close to the public planner/search/read/critic/search-again pattern visible in current OpenAI, Anthropic, and Gemini docs. The difference is that retrieval and support measurement stay deterministic so the loop remains inspectable and measurable. The LLM is strongest when bounded to scoring, critique, falsification, and narration after evidence locking.",
    "",
    "Open Questions For Senior Engineers",
    "-----------------------------------",
    "1. Should retrieval units move from whole articles to evidence atoms: snippets, entities, claims, and image bundles?",
    "2. Should source weighting be learned or tuned dynamically by section type rather than globally?",
    "3. Should the support sweep and final pack builder be optimized for source-family diversity first, then scored, rather than scored first then repaired?",
    "4. Should image provenance become a strict hard failure earlier in the pipeline?",
    "5. Should some section types use separate policies: retailer/entity, proof-point deep dives, and softer seasonal/editorial topics?",
    "",
    "Current Recommendation",
    "----------------------",
    "Do not move to production yet. Keep iterating in the research harness. The next highest-leverage step is to improve final-pack construction so broad support is reflected in the surfaced evidence pack instead of collapsing into 2-3 source families.",
  ].join("\n");
}
