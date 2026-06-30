import fs from "node:fs";
import path from "node:path";

import type {
  CandidateQualityResult,
  DeepDiveRefreshArticle,
  DeepDiveRefreshArticleSummary,
  DeepDiveRefreshCategory,
  DeepDiveRefreshMode,
  DeepDiveRefreshRunResult,
} from "@/lib/deep-dive-source-refresh";

export type DeepDiveRefreshNotificationOutcome =
  | "added"
  | "duplicate"
  | "not_matched"
  | "quality_rejected"
  | "skipped_by_cap"
  | "error";

export interface DeepDiveRefreshNotificationMatch {
  category: DeepDiveRefreshCategory;
  slug: string;
  trendTitle: string;
  score: number;
  matchedTerms: string[];
  insertionPath: string;
  appliedVersion?: string;
  quality: CandidateQualityResult;
}

export interface DeepDiveRefreshNotificationRejection {
  category: DeepDiveRefreshCategory;
  slug: string;
  trendTitle: string;
  score: number;
  matchedTerms: string[];
  reason: string;
  quality?: CandidateQualityResult;
}

export interface DeepDiveRefreshNotificationSource extends DeepDiveRefreshArticleSummary {
  outcome: DeepDiveRefreshNotificationOutcome;
  matches: DeepDiveRefreshNotificationMatch[];
  rejections: DeepDiveRefreshNotificationRejection[];
}

export interface DeepDiveRefreshNotificationTarget {
  category: DeepDiveRefreshCategory;
  slug: string;
  trendTitle: string;
  version?: string;
  appliedVersion?: string;
  acceptedCount: number;
  rejectedCount: number;
  beforeSourceUrlCount: number;
  afterSourceUrlCount: number;
}

export interface DeepDiveRefreshNotificationStats {
  newSourceCount: number;
  addedSourceCount: number;
  addedMatchCount: number;
  unmatchedNewSourceCount: number;
  duplicateSourceCount: number;
  qualityRejectedSourceCount: number;
  skippedByCapSourceCount: number;
  errorSourceCount: number;
  warningCount: number;
  deferredAcceptedSourceCount?: number;
  notReviewedBudgetSourceCount?: number;
}

export interface DeepDiveRefreshNotificationConfig {
  categories?: DeepDiveRefreshCategory[];
  priorityOnly?: boolean;
  useLlm?: boolean;
  fetchMissing?: boolean;
  minMatchScore?: number;
  highConfidenceScore?: number;
  maxAdditionsPerDeepDive?: number;
  maxCandidatesPerTarget?: number;
  maxTotalAdditions?: number;
  maxQualityChecksPerRun?: number;
  requireLlmForApply?: boolean;
  recordDeferred?: boolean;
}

export interface DeepDiveRefreshNotificationRun {
  schemaVersion: 1;
  runId: string;
  mode: DeepDiveRefreshMode;
  applied: boolean;
  status: "success" | "warning";
  trigger?: string;
  windowLabel?: string;
  config?: DeepDiveRefreshNotificationConfig;
  sinceUtc: string;
  untilUtc?: string;
  startedAtUtc: string;
  completedAtUtc: string;
  articleCount: number;
  targetCount: number;
  acceptedCount: number;
  rejectedCount: number;
  stats: DeepDiveRefreshNotificationStats;
  targets: DeepDiveRefreshNotificationTarget[];
  sources: DeepDiveRefreshNotificationSource[];
}

export interface DeepDiveRefreshNotificationLedger {
  schemaVersion: 1;
  updatedAtUtc: string;
  runs: DeepDiveRefreshNotificationRun[];
}

export interface BuildDeepDiveRefreshNotificationRunOptions {
  startedAtUtc?: string;
  completedAtUtc?: string;
  untilUtc?: string;
}

export interface RecordDeepDiveRefreshNotificationRunOptions
  extends BuildDeepDiveRefreshNotificationRunOptions {
  ledgerPath?: string;
  maxRuns?: number;
}

const DEFAULT_MAX_RUNS = 5;
const LEDGER_SCHEMA_VERSION = 1;

export function getDeepDiveRefreshNotificationLedgerPath(
  repoRoot = process.cwd()
): string {
  return path.join(repoRoot, "data", "deep-dive-refresh-notifications.json");
}

export function summarizeDeepDiveRefreshArticle(
  article: DeepDiveRefreshArticle
): DeepDiveRefreshArticleSummary {
  return {
    id: article.id,
    sourceName: article.sourceName,
    title: article.title,
    articleUrl: article.articleUrl,
    normalizedUrl: article.normalizedUrl,
    description: article.description,
    effectiveDate: article.effectiveDate,
    scrapedAtUtc: article.scrapedAtUtc,
    runId: article.runId,
    allowedCategories: article.allowedCategories,
  };
}

export function emptyDeepDiveRefreshNotificationLedger(): DeepDiveRefreshNotificationLedger {
  return {
    schemaVersion: LEDGER_SCHEMA_VERSION,
    updatedAtUtc: new Date(0).toISOString(),
    runs: [],
  };
}

export async function loadDeepDiveRefreshNotificationLedger(
  ledgerPath = getDeepDiveRefreshNotificationLedgerPath()
): Promise<DeepDiveRefreshNotificationLedger> {
  if (!fs.existsSync(ledgerPath)) return emptyDeepDiveRefreshNotificationLedger();
  try {
    const parsed = JSON.parse(await fs.promises.readFile(ledgerPath, "utf8")) as Partial<DeepDiveRefreshNotificationLedger>;
    if (parsed.schemaVersion !== LEDGER_SCHEMA_VERSION || !Array.isArray(parsed.runs)) {
      return emptyDeepDiveRefreshNotificationLedger();
    }
    return {
      schemaVersion: LEDGER_SCHEMA_VERSION,
      updatedAtUtc: typeof parsed.updatedAtUtc === "string" ? parsed.updatedAtUtc : new Date(0).toISOString(),
      runs: parsed.runs.filter(isNotificationRun).slice(0, DEFAULT_MAX_RUNS),
    };
  } catch {
    return emptyDeepDiveRefreshNotificationLedger();
  }
}

export async function writeDeepDiveRefreshNotificationLedger(
  ledger: DeepDiveRefreshNotificationLedger,
  ledgerPath = getDeepDiveRefreshNotificationLedgerPath()
): Promise<void> {
  await fs.promises.mkdir(path.dirname(ledgerPath), { recursive: true });
  const tmpPath = `${ledgerPath}.${process.pid}.tmp`;
  await fs.promises.writeFile(tmpPath, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
  await fs.promises.rename(tmpPath, ledgerPath);
}

export function buildDeepDiveRefreshNotificationRun(
  result: DeepDiveRefreshRunResult,
  options: BuildDeepDiveRefreshNotificationRunOptions = {}
): DeepDiveRefreshNotificationRun {
  const completedAtUtc = options.completedAtUtc || new Date().toISOString();
  const startedAtUtc = options.startedAtUtc || completedAtUtc;
  const sourcesByUrl = new Map<string, DeepDiveRefreshNotificationSource>();

  for (const article of result.articles) {
    sourcesByUrl.set(article.normalizedUrl, {
      ...article,
      outcome: "not_matched",
      matches: [],
      rejections: [],
    });
  }

  const targetTitles = new Map<string, string>();
  const targets: DeepDiveRefreshNotificationTarget[] = result.targets.map((target) => {
    const trendTitle = target.trendTitle || titleForTarget(target.category, target.slug);
    targetTitles.set(`${target.category}/${target.slug}`, trendTitle);
    return {
      category: target.category,
      slug: target.slug,
      trendTitle,
      version: target.version,
      appliedVersion: target.appliedVersion,
      acceptedCount: target.accepted.length,
      rejectedCount: target.rejected.length,
      beforeSourceUrlCount: target.beforeSourceUrlCount,
      afterSourceUrlCount: target.afterSourceUrlCount,
    };
  });

  for (const target of result.targets) {
    const trendTitle = targetTitles.get(`${target.category}/${target.slug}`) || titleForTarget(target.category, target.slug);
    for (const accepted of target.accepted) {
      const source = ensureSource(sourcesByUrl, accepted.article);
      source.matches.push({
        category: target.category,
        slug: target.slug,
        trendTitle,
        score: accepted.score,
        matchedTerms: accepted.matchedTerms,
        insertionPath: accepted.insertionPath,
        appliedVersion: target.appliedVersion,
        quality: accepted.quality,
      });
    }
    for (const rejected of target.rejected) {
      const source = ensureSource(sourcesByUrl, rejected.article);
      source.rejections.push({
        category: target.category,
        slug: target.slug,
        trendTitle,
        score: rejected.score,
        matchedTerms: rejected.matchedTerms,
        reason: rejected.reason,
        quality: rejected.quality,
      });
    }
  }

  const sources = [...sourcesByUrl.values()]
    .map((source) => ({ ...source, outcome: chooseSourceOutcome(source) }))
    .sort(sortNotificationSources);
  const stats = summarizeNotificationSources(sources);

  return {
    schemaVersion: LEDGER_SCHEMA_VERSION,
    runId: result.runId,
    mode: result.mode,
    applied: result.applied,
    status: stats.warningCount || stats.errorSourceCount ? "warning" : "success",
    trigger: result.trigger,
    windowLabel: result.windowLabel,
    config: result.config,
    sinceUtc: result.sinceUtc,
    untilUtc: options.untilUtc,
    startedAtUtc,
    completedAtUtc,
    articleCount: result.articleCount,
    targetCount: result.targetCount,
    acceptedCount: result.acceptedCount,
    rejectedCount: result.rejectedCount,
    stats,
    targets,
    sources,
  };
}

export async function recordDeepDiveRefreshNotificationRun(
  result: DeepDiveRefreshRunResult,
  options: RecordDeepDiveRefreshNotificationRunOptions = {}
): Promise<DeepDiveRefreshNotificationLedger> {
  const ledgerPath = options.ledgerPath || getDeepDiveRefreshNotificationLedgerPath();
  const maxRuns = options.maxRuns || DEFAULT_MAX_RUNS;
  const current = await loadDeepDiveRefreshNotificationLedger(ledgerPath);
  const run = buildDeepDiveRefreshNotificationRun(result, options);
  const runs = [
    run,
    ...current.runs.filter((existing) => existing.runId !== run.runId),
  ]
    .sort((a, b) => b.completedAtUtc.localeCompare(a.completedAtUtc))
    .slice(0, maxRuns);
  const next: DeepDiveRefreshNotificationLedger = {
    schemaVersion: LEDGER_SCHEMA_VERSION,
    updatedAtUtc: run.completedAtUtc,
    runs,
  };
  await writeDeepDiveRefreshNotificationLedger(next, ledgerPath);
  return next;
}

function ensureSource(
  sourcesByUrl: Map<string, DeepDiveRefreshNotificationSource>,
  article: DeepDiveRefreshArticle
): DeepDiveRefreshNotificationSource {
  const existing = sourcesByUrl.get(article.normalizedUrl);
  if (existing) return existing;
  const source: DeepDiveRefreshNotificationSource = {
    ...summarizeDeepDiveRefreshArticle(article),
    outcome: "not_matched",
    matches: [],
    rejections: [],
  };
  sourcesByUrl.set(article.normalizedUrl, source);
  return source;
}

function chooseSourceOutcome(
  source: DeepDiveRefreshNotificationSource
): DeepDiveRefreshNotificationOutcome {
  if (source.matches.length > 0) return "added";
  if (source.rejections.some((item) => item.reason.includes("error"))) return "error";
  if (source.rejections.some((item) => item.reason === "source-quality-rejected")) {
    return "quality_rejected";
  }
  if (source.rejections.some((item) => item.reason === "duplicate-existing-url")) {
    return "duplicate";
  }
  if (
    source.rejections.some((item) =>
      [
        "per-deep-dive-cap-reached",
        "global-addition-cap-reached",
        "candidate-cap-reached",
        "quality-check-cap-reached",
        "not-reviewed-candidate-budget",
        "not-reviewed-quality-budget",
        "quality-accepted-deferred-per-deep-dive-cap",
        "quality-accepted-deferred-global-cap",
      ].includes(item.reason)
    )
  ) {
    return "skipped_by_cap";
  }
  return "not_matched";
}

function hasQualityAcceptedDeferredRejection(source: DeepDiveRefreshNotificationSource): boolean {
  return source.rejections.some((item) =>
    [
      "quality-accepted-deferred-per-deep-dive-cap",
      "quality-accepted-deferred-global-cap",
    ].includes(item.reason)
  );
}

function hasNotReviewedBudgetRejection(source: DeepDiveRefreshNotificationSource): boolean {
  return source.rejections.some((item) =>
    ["not-reviewed-candidate-budget", "not-reviewed-quality-budget"].includes(item.reason)
  );
}

function summarizeNotificationSources(
  sources: DeepDiveRefreshNotificationSource[]
): DeepDiveRefreshNotificationStats {
  return {
    newSourceCount: sources.length,
    addedSourceCount: sources.filter((source) => source.outcome === "added").length,
    addedMatchCount: sources.reduce((sum, source) => sum + source.matches.length, 0),
    unmatchedNewSourceCount: sources.filter((source) => source.outcome === "not_matched").length,
    duplicateSourceCount: sources.filter((source) => source.outcome === "duplicate").length,
    qualityRejectedSourceCount: sources.filter((source) => source.outcome === "quality_rejected").length,
    skippedByCapSourceCount: sources.filter((source) => source.outcome === "skipped_by_cap").length,
    errorSourceCount: sources.filter((source) => source.outcome === "error").length,
    warningCount: sources.reduce(
      (sum, source) =>
        sum +
        source.matches.filter((match) => Boolean(match.quality.warning)).length +
        source.rejections.filter((rejection) => Boolean(rejection.quality?.warning)).length,
      0
    ),
    deferredAcceptedSourceCount: sources.filter(hasQualityAcceptedDeferredRejection).length,
    notReviewedBudgetSourceCount: sources.filter(hasNotReviewedBudgetRejection).length,
  };
}

function sortNotificationSources(
  a: DeepDiveRefreshNotificationSource,
  b: DeepDiveRefreshNotificationSource
): number {
  const outcomeRank: Record<DeepDiveRefreshNotificationOutcome, number> = {
    added: 0,
    quality_rejected: 1,
    error: 2,
    skipped_by_cap: 3,
    duplicate: 4,
    not_matched: 5,
  };
  return (
    outcomeRank[a.outcome] - outcomeRank[b.outcome] ||
    b.effectiveDate.localeCompare(a.effectiveDate) ||
    a.sourceName.localeCompare(b.sourceName) ||
    a.title.localeCompare(b.title)
  );
}

function titleForTarget(
  category: DeepDiveRefreshCategory,
  slug: string,
  matchedTerms: string[] = []
): string {
  const base = slug
    .split("-")
    .filter(Boolean)
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(" ");
  if (matchedTerms.length === 0) return base || `${category}/${slug}`;
  return base || matchedTerms.join(" ");
}

function isNotificationRun(value: unknown): value is DeepDiveRefreshNotificationRun {
  if (!value || typeof value !== "object") return false;
  const run = value as Partial<DeepDiveRefreshNotificationRun>;
  return (
    run.schemaVersion === LEDGER_SCHEMA_VERSION &&
    typeof run.runId === "string" &&
    Array.isArray(run.sources) &&
    Array.isArray(run.targets) &&
    Boolean(run.stats)
  );
}
