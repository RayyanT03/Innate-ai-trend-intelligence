import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

import {
  runDeepDiveSourceQualityGate,
  type DeepDiveSourceQualityJudgeClient,
} from "@/lib/deep-dive-source-quality-gate";
import { recordDeepDiveRefreshNotificationRun } from "@/lib/deep-dive-refresh-notifications";
import { normalizeDeepDiveSourceUrl } from "@/lib/deep-dive-source-quality";
import {
  assessDeepDiveTargetPayloadSafetySync,
  loadCurrentHubDeepDiveTargetIndex,
} from "@/lib/deep-dive-target-safety";
import {
  resolveSourceQualityFreshnessPolicy,
  sourceQualityFreshnessPolicySummary,
  type SourceQualityFreshnessPolicy,
  type SourceQualityFreshnessPolicyOptions,
} from "@/lib/source-quality-freshness-policy";
import type { EvidenceArticleRecord } from "@/lib/trend-evidence";

export type DeepDiveRefreshCategory = "home" | "beauty";
export type DeepDiveRefreshMode = "targeted" | "post-scrape";

export interface DeepDiveRefreshArticleInput {
  id?: number;
  source?: string;
  source_name?: string;
  sourceName?: string;
  url?: string;
  article_url?: string;
  articleUrl?: string;
  source_url?: string;
  sourceUrl?: string;
  listing_url?: string;
  listingUrl?: string;
  title?: string;
  description?: string;
  text?: string;
  body?: string;
  date?: string;
  published_at?: string;
  effectiveDate?: string;
  image_urls?: string[];
  imageUrls?: string[];
  raw_html_path?: string;
  rawHtmlPath?: string;
  scraped_at_utc?: string;
  scrapedAtUtc?: string;
  run_id?: string;
  runId?: string;
}

export interface DeepDiveRefreshArticle extends EvidenceArticleRecord {
  scrapedAtUtc: string;
  normalizedUrl: string;
  allowedCategories?: DeepDiveRefreshCategory[];
}

export interface DeepDiveRefreshArticleSummary {
  id: number;
  sourceName: string;
  title: string;
  articleUrl: string;
  normalizedUrl: string;
  description: string;
  effectiveDate: string;
  scrapedAtUtc: string;
  runId?: string;
  allowedCategories?: DeepDiveRefreshCategory[];
}

export interface DeepDiveRefreshTarget {
  category: DeepDiveRefreshCategory;
  slug: string;
  data: Record<string, unknown>;
  version?: string;
}

export interface DeepDiveRefreshCandidate {
  category: DeepDiveRefreshCategory;
  slug: string;
  article: DeepDiveRefreshArticle;
  score: number;
  anchorMatches: number;
  matchedTerms: string[];
  existingUrl: boolean;
  fromDeferred?: boolean;
  deferredKey?: string;
}

export interface DeepDiveRefreshAcceptedCandidate extends DeepDiveRefreshCandidate {
  quality: CandidateQualityResult;
  insertionPath: string;
}

export interface DeepDiveRefreshRejectedCandidate extends DeepDiveRefreshCandidate {
  reason: string;
  quality?: CandidateQualityResult;
}

export interface CandidateQualityResult {
  accepted: boolean;
  warning?: string;
  finalVisibleSourceCount: number;
  decisions: Array<{
    url: string;
    action: string;
    reasons: string[];
  }>;
}

export interface DeepDiveRefreshTargetResult {
  category: DeepDiveRefreshCategory;
  slug: string;
  trendTitle: string;
  version?: string;
  appliedVersion?: string;
  beforeSourceUrlCount: number;
  afterSourceUrlCount: number;
  accepted: DeepDiveRefreshAcceptedCandidate[];
  rejected: DeepDiveRefreshRejectedCandidate[];
  unchanged: boolean;
}

export interface DeepDiveRefreshRunResult {
  runId: string;
  mode: DeepDiveRefreshMode;
  applied: boolean;
  sinceUtc: string;
  freshnessPolicy?: Record<string, string | number | undefined>;
  trigger?: string;
  windowLabel?: string;
  config?: {
    categories: DeepDiveRefreshCategory[];
    priorityOnly: boolean;
    useLlm: boolean;
    fetchMissing: boolean;
    minMatchScore: number;
    highConfidenceScore: number;
    maxAdditionsPerDeepDive: number;
    maxCandidatesPerTarget?: number;
    maxTotalAdditions?: number;
    maxQualityChecksPerRun?: number;
    requireLlmForApply?: boolean;
    recordDeferred?: boolean;
  };
  articles: DeepDiveRefreshArticleSummary[];
  articleCount: number;
  targetCount: number;
  acceptedCount: number;
  rejectedCount: number;
  targets: DeepDiveRefreshTargetResult[];
}

export type DeepDiveTargetReader = (
  options: Pick<DeepDiveRefreshRunOptions, "categories" | "slugs" | "cacheRoot">
) => Promise<DeepDiveRefreshTarget[]>;

export type ScrapedArticleReader = (
  options: Pick<
    DeepDiveRefreshRunOptions,
    | "scrapedRoot"
    | "sinceUtc"
    | "untilUtc"
    | "minFreshnessDate"
    | "priorityOnly"
    | "categories"
    | "sourceRegistryPath"
    | "priorityStatusPath"
    | "maxArticles"
  >
) => Promise<DeepDiveRefreshArticle[]>;

export type DeepDiveCacheWriter = (input: {
  category: DeepDiveRefreshCategory;
  slug: string;
  data: Record<string, unknown>;
  runId: string;
}) => Promise<{ version: string }>;

export type CandidateQualityGate = (input: {
  target: DeepDiveRefreshTarget;
  article: DeepDiveRefreshArticle;
  useLlm: boolean;
  fetchMissing: boolean;
  failOnWarning: boolean;
  freshnessPolicy: SourceQualityFreshnessPolicy;
  judgeClient?: DeepDiveSourceQualityJudgeClient;
}) => Promise<CandidateQualityResult>;

export interface DeepDiveRefreshRunOptions extends SourceQualityFreshnessPolicyOptions {
  mode: DeepDiveRefreshMode;
  apply?: boolean;
  categories?: DeepDiveRefreshCategory[];
  slugs?: string[];
  cacheRoot?: string;
  scrapedRoot?: string;
  sourceRegistryPath?: string;
  priorityStatusPath?: string;
  sinceUtc?: string;
  untilUtc?: string;
  minFreshnessDate?: string;
  priorityOnly?: boolean;
  maxArticles?: number;
  maxAdditionsPerDeepDive?: number;
  maxCandidatesPerTarget?: number;
  maxTotalAdditions?: number;
  maxQualityChecksPerRun?: number;
  highConfidenceScore?: number;
  minMatchScore?: number;
  useLlm?: boolean;
  fetchMissing?: boolean;
  requireLlmForApply?: boolean;
  failOnQualityWarning?: boolean;
  trigger?: string;
  windowLabel?: string;
  now?: Date;
  targetReader?: DeepDiveTargetReader;
  articleReader?: ScrapedArticleReader;
  cacheWriter?: DeepDiveCacheWriter;
  qualityGate?: CandidateQualityGate;
  judgeClient?: DeepDiveSourceQualityJudgeClient;
  recordNotification?: boolean;
  notificationLedgerPath?: string;
  notificationMaxRuns?: number;
  recordDeferred?: boolean;
  deferredLedgerPath?: string;
}

export interface DeepDiveRefreshDeferredSource {
  category: DeepDiveRefreshCategory;
  slug: string;
  trendTitle: string;
  article: DeepDiveRefreshArticleSummary;
  score: number;
  anchorMatches: number;
  matchedTerms: string[];
  quality: CandidateQualityResult;
  deferredReason: string;
  firstSeenRunId: string;
  lastSeenRunId: string;
  firstSeenAtUtc: string;
  lastSeenAtUtc: string;
}

export interface DeepDiveRefreshDeferredLedger {
  schemaVersion: 1;
  updatedAtUtc: string;
  sources: DeepDiveRefreshDeferredSource[];
}

interface DeepDiveDescriptor {
  title: string;
  description: string;
  titleTerms: string[];
  allTerms: string[];
}

const DEFAULT_RECENT_WINDOW_DAYS = 14;
const DEFAULT_MAX_ADDITIONS = 3;
const DEFAULT_MIN_MATCH_SCORE = 10;
const DEFAULT_HIGH_CONFIDENCE_SCORE = 14;
const DEFERRED_LEDGER_SCHEMA_VERSION = 1;

const STOP_WORDS = new Set([
  "about",
  "after",
  "again",
  "also",
  "amid",
  "and",
  "are",
  "around",
  "beauty",
  "because",
  "been",
  "being",
  "between",
  "brand",
  "brands",
  "but",
  "business",
  "can",
  "consumer",
  "consumers",
  "cosmetics",
  "design",
  "does",
  "for",
  "from",
  "has",
  "have",
  "home",
  "into",
  "its",
  "latest",
  "march",
  "april",
  "may",
  "more",
  "must",
  "new",
  "not",
  "now",
  "our",
  "over",
  "report",
  "reports",
  "picks",
  "source",
  "sources",
  "that",
  "the",
  "their",
  "this",
  "through",
  "trend",
  "trends",
  "with",
  "within",
  "without",
  "year",
  "years",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isSourceUrlKey(key: string): boolean {
  if (/imageUrl$/i.test(key)) return false;
  return /(citationUrls|articleUrl|sourceUrl|originUrl|threadUrl|heroCitationUrls)$/i.test(key);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function dateMs(value: string | undefined): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function stableId(value: string): number {
  const hash = crypto.createHash("sha1").update(value).digest("hex").slice(0, 8);
  return parseInt(hash, 16);
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(value: string): string[] {
  return unique(
    normalizeText(value)
      .split(" ")
      .filter((token) => token.length >= 3 && !STOP_WORDS.has(token) && !/^\d+$/.test(token))
  );
}

function containsTerm(text: string, term: string): boolean {
  if (!text || !term) return false;
  return new RegExp(`(^|\\s)${escapeRegExp(term)}($|\\s)`).test(text);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function articleDate(input: DeepDiveRefreshArticleInput): string {
  return (
    stringValue(input.effectiveDate) ||
    stringValue(input.published_at) ||
    stringValue(input.date) ||
    stringValue(input.scraped_at_utc) ||
    stringValue(input.scrapedAtUtc)
  );
}

export function normalizeScrapedArticle(
  input: DeepDiveRefreshArticleInput,
  fallbackId = 0
): DeepDiveRefreshArticle | null {
  const articleUrl = stringValue(input.articleUrl) || stringValue(input.article_url) || stringValue(input.url);
  const normalizedUrl = normalizeDeepDiveSourceUrl(articleUrl);
  if (!normalizedUrl) return null;

  const sourceName =
    stringValue(input.sourceName) || stringValue(input.source_name) || stringValue(input.source);
  const effectiveDate = articleDate(input);
  const effectiveDateUnix = dateMs(effectiveDate);
  const scrapedAtUtc =
    stringValue(input.scrapedAtUtc) ||
    stringValue(input.scraped_at_utc) ||
    stringValue(input.runId) ||
    stringValue(input.run_id) ||
    effectiveDate;
  const body = stringValue(input.body) || stringValue(input.text);
  const imageUrls = Array.isArray(input.imageUrls)
    ? input.imageUrls.filter((url): url is string => typeof url === "string")
    : Array.isArray(input.image_urls)
      ? input.image_urls.filter((url): url is string => typeof url === "string")
      : [];

  return {
    id: typeof input.id === "number" ? input.id : stableId(`${normalizedUrl}:${fallbackId}`),
    articleUrl: normalizedUrl,
    normalizedUrl,
    sourceName,
    title: stringValue(input.title) || normalizedUrl,
    description: stringValue(input.description),
    effectiveDate: effectiveDate || new Date(0).toISOString(),
    effectiveDateUnix,
    weight: 1,
    relevanceScore: 0,
    body,
    imageUrls,
    sourceUrl: stringValue(input.sourceUrl) || stringValue(input.source_url),
    listingUrl: stringValue(input.listingUrl) || stringValue(input.listing_url),
    rawHtmlPath: stringValue(input.rawHtmlPath) || stringValue(input.raw_html_path),
    runId: stringValue(input.runId) || stringValue(input.run_id),
    scrapedAtUtc,
  };
}

function summarizeRefreshArticle(article: DeepDiveRefreshArticle): DeepDiveRefreshArticleSummary {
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

function articleFromSummary(summary: DeepDiveRefreshArticleSummary): DeepDiveRefreshArticle {
  return {
    id: summary.id,
    sourceName: summary.sourceName,
    title: summary.title,
    articleUrl: summary.articleUrl,
    normalizedUrl: summary.normalizedUrl,
    description: summary.description,
    effectiveDate: summary.effectiveDate,
    effectiveDateUnix: dateMs(summary.effectiveDate),
    weight: 1,
    relevanceScore: 0,
    body: "",
    imageUrls: [],
    sourceUrl: "",
    listingUrl: "",
    rawHtmlPath: "",
    runId: summary.runId || "",
    scrapedAtUtc: summary.scrapedAtUtc,
    allowedCategories: summary.allowedCategories,
  };
}

function getDeepDiveRefreshDeferredLedgerPath(repoRoot = process.cwd()): string {
  return path.join(repoRoot, "data", "deep-dive-refresh-deferred-sources.json");
}

function emptyDeepDiveRefreshDeferredLedger(): DeepDiveRefreshDeferredLedger {
  return {
    schemaVersion: DEFERRED_LEDGER_SCHEMA_VERSION,
    updatedAtUtc: new Date(0).toISOString(),
    sources: [],
  };
}

function deferredSourceKey(input: {
  category: DeepDiveRefreshCategory;
  slug: string;
  normalizedUrl: string;
}): string {
  return `${input.category}/${input.slug}::${input.normalizedUrl}`;
}

async function loadDeepDiveRefreshDeferredLedger(
  ledgerPath = getDeepDiveRefreshDeferredLedgerPath()
): Promise<DeepDiveRefreshDeferredLedger> {
  if (!fs.existsSync(ledgerPath)) return emptyDeepDiveRefreshDeferredLedger();
  try {
    const parsed = JSON.parse(await fs.promises.readFile(ledgerPath, "utf8")) as Partial<DeepDiveRefreshDeferredLedger>;
    if (
      parsed.schemaVersion !== DEFERRED_LEDGER_SCHEMA_VERSION ||
      !Array.isArray(parsed.sources)
    ) {
      return emptyDeepDiveRefreshDeferredLedger();
    }
    return {
      schemaVersion: DEFERRED_LEDGER_SCHEMA_VERSION,
      updatedAtUtc:
        typeof parsed.updatedAtUtc === "string"
          ? parsed.updatedAtUtc
          : new Date(0).toISOString(),
      sources: parsed.sources.filter(isDeferredSource),
    };
  } catch {
    return emptyDeepDiveRefreshDeferredLedger();
  }
}

async function writeDeepDiveRefreshDeferredLedger(
  ledger: DeepDiveRefreshDeferredLedger,
  ledgerPath = getDeepDiveRefreshDeferredLedgerPath()
): Promise<void> {
  await fs.promises.mkdir(path.dirname(ledgerPath), { recursive: true });
  const tmpPath = `${ledgerPath}.${process.pid}.tmp`;
  await fs.promises.writeFile(tmpPath, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
  await fs.promises.rename(tmpPath, ledgerPath);
}

function isDeferredSource(value: unknown): value is DeepDiveRefreshDeferredSource {
  if (!isRecord(value)) return false;
  return (
    (value.category === "home" || value.category === "beauty") &&
    typeof value.slug === "string" &&
    typeof value.trendTitle === "string" &&
    isRecord(value.article) &&
    typeof value.article.normalizedUrl === "string" &&
    typeof value.article.articleUrl === "string" &&
    typeof value.score === "number" &&
    typeof value.anchorMatches === "number" &&
    Array.isArray(value.matchedTerms) &&
    isRecord(value.quality) &&
    typeof value.deferredReason === "string" &&
    typeof value.firstSeenRunId === "string" &&
    typeof value.lastSeenRunId === "string"
  );
}

function sourceNameKey(value: string): string {
  return normalizeText(value).replace(/\s+/g, "-");
}

async function readJsonIfExists<T>(filePath: string): Promise<T | null> {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(await fs.promises.readFile(filePath, "utf8")) as T;
}

async function collectArticleJsonlFiles(root: string): Promise<string[]> {
  if (!fs.existsSync(root)) return [];
  const files: string[] = [];
  async function visit(dir: string): Promise<void> {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const entryPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "raw" || entry.name === "node_modules") continue;
        await visit(entryPath);
      } else if (entry.isFile() && entry.name === "articles.jsonl") {
        files.push(entryPath);
      }
    }
  }
  await visit(root);
  return files.sort();
}

async function loadPrioritySourceNames(
  category: DeepDiveRefreshCategory,
  priorityStatusPath: string
): Promise<Set<string>> {
  const payload = await readJsonIfExists<{
    rows?: Array<{ source_name?: string; priority_track?: string; quarantined?: string }>;
  }>(priorityStatusPath);
  const names = new Set<string>();
  for (const row of payload?.rows || []) {
    if (row.quarantined === "yes") continue;
    if (row.priority_track && !priorityTrackIncludes(row.priority_track, category)) continue;
    if (row.source_name) names.add(sourceNameKey(row.source_name));
  }
  return names;
}

function priorityTrackIncludes(
  priorityTrack: string,
  category: DeepDiveRefreshCategory
): boolean {
  return priorityTrack
    .split(/[|,;/\s]+/)
    .map((track) => track.trim().toLowerCase())
    .filter(Boolean)
    .includes(category);
}

async function loadApprovedSourceNames(
  category: DeepDiveRefreshCategory,
  sourceRegistryPath: string
): Promise<Set<string>> {
  if (!fs.existsSync(sourceRegistryPath)) return new Set();
  const rows = (await fs.promises.readFile(sourceRegistryPath, "utf8")).split(/\r?\n/);
  const names = new Set<string>();
  for (const [index, row] of rows.entries()) {
    if (index === 0 || !row.trim()) continue;
    const cells = row.split(",");
    const name = cells[0]?.trim();
    const inHome = cells[1]?.trim() === "yes";
    const inBeauty = cells[2]?.trim() === "yes";
    if (name && ((category === "home" && inHome) || (category === "beauty" && inBeauty))) {
      names.add(sourceNameKey(name));
    }
  }
  return names;
}

async function defaultScrapedArticleReader(
  options: Pick<
    DeepDiveRefreshRunOptions,
    | "scrapedRoot"
    | "sinceUtc"
    | "untilUtc"
    | "minFreshnessDate"
    | "priorityOnly"
    | "categories"
    | "sourceRegistryPath"
    | "priorityStatusPath"
    | "maxArticles"
  >
): Promise<DeepDiveRefreshArticle[]> {
  const root = options.scrapedRoot || path.join(process.cwd(), "data-collection", "collected");
  const categories = options.categories?.length ? options.categories : (["home", "beauty"] as const);
  const sourceRegistryPath =
    options.sourceRegistryPath ||
    path.join(process.cwd(), "data-collection", "sources", "sources_registry.csv");
  const priorityStatusPath =
    options.priorityStatusPath ||
    path.join(process.cwd(), "data-collection", "tracking", "priority-source-status-latest.json");
  const priorityByCategory = new Map<DeepDiveRefreshCategory, Set<string>>();
  const approvedByCategory = new Map<DeepDiveRefreshCategory, Set<string>>();
  for (const category of categories) {
    priorityByCategory.set(category, await loadPrioritySourceNames(category, priorityStatusPath));
    approvedByCategory.set(category, await loadApprovedSourceNames(category, sourceRegistryPath));
  }
  const sinceMs = dateMs(options.sinceUtc);
  const untilMs = dateMs(options.untilUtc);
  const minFreshnessMs = resolveSourceQualityFreshnessPolicy(options).minFreshnessMs;
  const byUrl = new Map<string, DeepDiveRefreshArticle>();
  let index = 0;

  for (const filePath of await collectArticleJsonlFiles(root)) {
    const lines = (await fs.promises.readFile(filePath, "utf8")).split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      let raw: DeepDiveRefreshArticleInput;
      try {
        raw = JSON.parse(line) as DeepDiveRefreshArticleInput;
      } catch {
        continue;
      }
      const article = normalizeScrapedArticle(raw, index++);
      if (!article) continue;
      const scrapedMs = dateMs(article.scrapedAtUtc);
      const effectiveMs = article.effectiveDateUnix;
      if (sinceMs && scrapedMs && scrapedMs < sinceMs) continue;
      if (untilMs && scrapedMs && scrapedMs > untilMs) continue;
      if (minFreshnessMs && effectiveMs && effectiveMs < minFreshnessMs) continue;
      const sourceKey = sourceNameKey(article.sourceName);
      const allowedCategories = categories.filter((category) => {
        const prioritySet = priorityByCategory.get(category);
        const approvedSet = approvedByCategory.get(category);
        if (options.priorityOnly !== false && prioritySet?.size) {
          return prioritySet.has(sourceKey);
        }
        return !approvedSet?.size || approvedSet.has(sourceKey);
      });
      if (allowedCategories.length === 0) continue;
      article.allowedCategories = allowedCategories;

      const existing = byUrl.get(article.normalizedUrl);
      if (!existing || article.effectiveDateUnix > existing.effectiveDateUnix) {
        byUrl.set(article.normalizedUrl, article);
      }
    }
  }

  const sorted = [...byUrl.values()].sort(sortArticlesNewestFirst);
  return options.maxArticles && options.maxArticles > 0
    ? sorted.slice(0, options.maxArticles)
    : sorted;
}

function sortArticlesNewestFirst(a: DeepDiveRefreshArticle, b: DeepDiveRefreshArticle): number {
  return b.effectiveDateUnix - a.effectiveDateUnix || b.scrapedAtUtc.localeCompare(a.scrapedAtUtc);
}

async function defaultTargetReader(
  options: Pick<DeepDiveRefreshRunOptions, "categories" | "slugs" | "cacheRoot">
): Promise<DeepDiveRefreshTarget[]> {
  const cacheRoot = options.cacheRoot || path.join(process.cwd(), "data", "cache");
  const categories = options.categories?.length ? options.categories : (["home", "beauty"] as const);
  const wanted = parseWantedSlugs(options.slugs || [], categories);
  const targets: DeepDiveRefreshTarget[] = [];
  const targetIndex = await loadCurrentHubDeepDiveTargetIndex(cacheRoot);

  for (const category of categories) {
    const categoryDir = path.join(cacheRoot, category);
    if (!fs.existsSync(categoryDir)) continue;
    for (const slug of (await fs.promises.readdir(categoryDir)).sort()) {
      if (wanted.size && !wanted.has(`${category}/${slug}`)) continue;
      const activePath = path.join(categoryDir, slug, "active.txt");
      if (!fs.existsSync(activePath)) continue;
      const version = (await fs.promises.readFile(activePath, "utf8")).trim();
      if (!version || version === "seed") continue;
      const versionPath = path.join(categoryDir, slug, `${version}.json`);
      const cached = await readJsonIfExists<{ data?: unknown }>(versionPath);
      if (!isRecord(cached?.data)) continue;
      if (!isDeepDiveRefreshableTargetPayload(category, cached.data)) continue;
      const safety = assessDeepDiveTargetPayloadSafetySync({
        category,
        slug,
        data: cached.data,
        index: targetIndex,
        requirePromoted: true,
        requireReady: true,
        requireRealVisibleSources: true,
        blockStrongTemplateMarkers: true,
      });
      if (!safety.safe) continue;
      targets.push({ category, slug, version, data: cached.data });
    }
  }
  return targets;
}

function parseWantedSlugs(slugs: string[], categories: readonly DeepDiveRefreshCategory[]): Set<string> {
  const wanted = new Set<string>();
  for (const raw of slugs) {
    const value = raw.trim();
    if (!value) continue;
    if (value.includes("/")) {
      wanted.add(value);
    } else {
      for (const category of categories) wanted.add(`${category}/${value}`);
    }
  }
  return wanted;
}

export function collectExistingDeepDiveSourceUrls(payload: unknown): Set<string> {
  const urls = new Set<string>();
  function visit(value: unknown, key = ""): void {
    if (typeof value === "string") {
      if (isSourceUrlKey(key)) {
        const normalized = normalizeDeepDiveSourceUrl(value);
        if (normalized) urls.add(normalized);
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) visit(item, key);
      return;
    }
    if (isRecord(value)) {
      for (const [childKey, childValue] of Object.entries(value)) visit(childValue, childKey);
    }
  }
  visit(payload);
  return urls;
}

function collectTextFields(value: unknown, parts: string[], depth = 0): void {
  if (depth > 4) return;
  if (typeof value === "string") {
    if (value.length > 2 && !/^https?:\/\//i.test(value)) parts.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 12)) collectTextFields(item, parts, depth + 1);
    return;
  }
  if (isRecord(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (
        /url|image|timestamp|generated|metadata/i.test(key) ||
        /^(source|sourceLabel|linkText|provider)$/i.test(key)
      ) {
        continue;
      }
      collectTextFields(child, parts, depth + 1);
    }
  }
}

export function buildDeepDiveDescriptor(target: DeepDiveRefreshTarget): DeepDiveDescriptor {
  const title =
    stringValue(target.data.title) ||
    stringValue(target.data.trendLabel) ||
    target.slug.replace(/-/g, " ");
  const description =
    stringValue(target.data.heroDescription) ||
    stringValue(target.data.heroSubtitle) ||
    stringValue(target.data.trendLabel);
  const parts: string[] = [title, description, target.slug.replace(/-/g, " ")];
  for (const key of [
    "keyProofPoints",
    "proofPoints",
    "industryIntelligence",
    "pressNews",
    "productImpacts",
    "designSignals",
    "lifestyle",
    "newsMedia",
    "retailerObservations",
    "marketDynamics",
    "strategicSoWhat",
  ]) {
    collectTextFields(target.data[key], parts);
  }
  const titleTerms = tokenize(`${title} ${target.slug.replace(/-/g, " ")}`).slice(0, 10);
  const allTerms = tokenize(parts.join(" ")).slice(0, 40);
  return { title, description, titleTerms, allTerms };
}

function isHomeBuilderRefreshPayload(data: Record<string, unknown>): boolean {
  const metadata = data.sectionGenerationMetadata;
  if (!isRecord(metadata)) return false;
  const proofPoints = metadata.proofPoints;
  if (!isRecord(proofPoints)) return false;
  return typeof proofPoints.promptHash === "string" && proofPoints.promptHash.includes("home-deep-dive-builder");
}

function isBeautyStyleRefreshPayload(data: Record<string, unknown>): boolean {
  return Boolean(data.keyProofPoints && data.marketDynamics && data.heroDescription);
}

export function isDeepDiveRefreshableTargetPayload(
  category: DeepDiveRefreshCategory,
  data: unknown
): boolean {
  if (!isRecord(data)) return false;
  if (category === "beauty") return isBeautyStyleRefreshPayload(data);
  return isHomeBuilderRefreshPayload(data) || isBeautyStyleRefreshPayload(data);
}

export function scoreArticleForDeepDive(
  article: DeepDiveRefreshArticle,
  descriptor: DeepDiveDescriptor
): { score: number; matchedTerms: string[]; anchorMatches: number } {
  const articleTitle = normalizeText(article.title);
  const articleText = normalizeText(
    `${article.title} ${article.description} ${article.body.slice(0, 2200)}`
  );
  let score = 0;
  let anchorMatches = 0;
  const matched: string[] = [];

  const normalizedTitlePhrase = normalizeText(descriptor.title);
  if (normalizedTitlePhrase && normalizedTitlePhrase.length >= 8 && articleText.includes(normalizedTitlePhrase)) {
    score += 12;
  }

  for (const term of descriptor.titleTerms) {
    if (containsTerm(articleTitle, term)) {
      score += 6;
      anchorMatches += 1;
      matched.push(term);
    } else if (containsTerm(articleText, term)) {
      score += 3;
      anchorMatches += 1;
      matched.push(term);
    }
  }

  for (const term of descriptor.allTerms) {
    if (descriptor.titleTerms.includes(term)) continue;
    if (containsTerm(articleTitle, term)) {
      score += 2;
      matched.push(term);
    } else if (containsTerm(articleText, term)) {
      score += 1;
      matched.push(term);
    }
  }

  return { score, matchedTerms: unique(matched).slice(0, 16), anchorMatches };
}

function articleExcerpt(article: DeepDiveRefreshArticle): string {
  return (
    article.description ||
    article.body
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 260) ||
    `New supporting article from ${article.sourceName}.`
  );
}

function firstUsefulImage(article: DeepDiveRefreshArticle): string {
  return article.imageUrls.find((url) => /^https?:\/\//i.test(url) && !/SPONSORED_IMAGE_URL/i.test(url)) || "";
}

function hasBeautyStylePayload(data: Record<string, unknown>): boolean {
  return isRecord(data.keyProofPoints) || isRecord(data.pressNews) || isRecord(data.productImpacts);
}

function buildBeautyAppendItem(
  article: DeepDiveRefreshArticle,
  runId: string,
  matchedTerms: string[]
): Record<string, unknown> {
  const imageUrl = firstUsefulImage(article);
  return {
    title: article.title,
    summary: articleExcerpt(article),
    sourceLabel: article.sourceName,
    citationUrls: [article.articleUrl],
    ...(imageUrl
      ? {
          imageUrl,
          imageAlt: article.title,
          alternativeImages: [
            {
              imageUrl,
              originUrl: article.articleUrl,
              provider: "scraped-refresh",
            },
          ],
        }
      : {}),
    sourceRefresh: {
      runId,
      scrapedAtUtc: article.scrapedAtUtc,
      publishedAtUtc: article.effectiveDate,
      matchedTerms,
    },
  };
}

function buildHomeAppendItem(
  article: DeepDiveRefreshArticle,
  runId: string,
  matchedTerms: string[]
): Record<string, unknown> {
  return {
    source: article.sourceName,
    quote: articleExcerpt(article),
    linkText: article.title,
    articleUrl: article.articleUrl,
    citationUrls: [article.articleUrl],
    sourceRefresh: {
      runId,
      scrapedAtUtc: article.scrapedAtUtc,
      publishedAtUtc: article.effectiveDate,
      matchedTerms,
    },
  };
}

function appendArticleToPayload(input: {
  payload: Record<string, unknown>;
  article: DeepDiveRefreshArticle;
  runId: string;
  matchedTerms: string[];
}): { data: Record<string, unknown>; insertionPath: string } {
  const data = JSON.parse(JSON.stringify(input.payload)) as Record<string, unknown>;
  if (hasBeautyStylePayload(data)) {
    if (!isRecord(data.keyProofPoints)) data.keyProofPoints = { items: [] };
    const section = data.keyProofPoints as Record<string, unknown>;
    const items = Array.isArray(section.items) ? section.items : [];
    section.items = items;
    items.push(buildBeautyAppendItem(input.article, input.runId, input.matchedTerms));
    return { data, insertionPath: `keyProofPoints.items[${items.length - 1}]` };
  }

  if (!isRecord(data.newsMedia)) data.newsMedia = { items: [] };
  const section = data.newsMedia as Record<string, unknown>;
  const items = Array.isArray(section.items) ? section.items : [];
  section.items = items;
  items.push(buildHomeAppendItem(input.article, input.runId, input.matchedTerms));
  return { data, insertionPath: `newsMedia.items[${items.length - 1}]` };
}

function candidateMiniPayload(
  target: DeepDiveRefreshTarget,
  article: DeepDiveRefreshArticle,
  matchedTerms: string[]
): Record<string, unknown> {
  const base = {
    slug: target.slug,
    title: stringValue(target.data.title) || target.slug.replace(/-/g, " "),
    heroDescription:
      stringValue(target.data.heroDescription) || stringValue(target.data.heroSubtitle),
  };
  if (hasBeautyStylePayload(target.data)) {
    return {
      ...base,
      keyProofPoints: {
        items: [buildBeautyAppendItem(article, "candidate-quality-gate", matchedTerms)],
      },
    };
  }
  return {
    ...base,
    newsMedia: {
      items: [buildHomeAppendItem(article, "candidate-quality-gate", matchedTerms)],
    },
  };
}

function candidateQualityRejection(
  article: DeepDiveRefreshArticle,
  reasons: string[]
): CandidateQualityResult {
  return {
    accepted: false,
    warning: reasons.join("; "),
    finalVisibleSourceCount: 0,
    decisions: [
      {
        url: article.articleUrl,
        action: "remove",
        reasons,
      },
    ],
  };
}

function isEntertainmentProfileArticle(article: DeepDiveRefreshArticle): boolean {
  const text = normalizeText(`${article.sourceName} ${article.title} ${article.articleUrl}`);
  const titleText = normalizeText(article.title);
  return (
    /(^|\s)celebs?($|\s)/.test(text) ||
    /(^|\s)celebrity($|\s)/.test(text) ||
    (/bio/.test(titleText) && /age/.test(titleText) && /net worth/.test(titleText)) ||
    (/career/.test(titleText) && /personal life/.test(titleText))
  );
}

function deterministicCandidateRejectionReasons(input: {
  target: DeepDiveRefreshTarget;
  article: DeepDiveRefreshArticle;
  descriptor: DeepDiveDescriptor;
  scored: { score: number; matchedTerms: string[]; anchorMatches: number };
}): string[] {
  const reasons: string[] = [];
  if (isEntertainmentProfileArticle(input.article)) {
    reasons.push("entertainment-profile-not-trend-evidence");
  }
  return reasons;
}

export async function defaultCandidateQualityGate(input: {
  target: DeepDiveRefreshTarget;
  article: DeepDiveRefreshArticle;
  useLlm: boolean;
  fetchMissing: boolean;
  failOnWarning: boolean;
  freshnessPolicy: SourceQualityFreshnessPolicy;
  judgeClient?: DeepDiveSourceQualityJudgeClient;
}): Promise<CandidateQualityResult> {
  const descriptor = buildDeepDiveDescriptor(input.target);
  const scored = scoreArticleForDeepDive(input.article, descriptor);
  const deterministicReasons = deterministicCandidateRejectionReasons({
    target: input.target,
    article: input.article,
    descriptor,
    scored,
  });
  if (deterministicReasons.length > 0) {
    return candidateQualityRejection(input.article, deterministicReasons);
  }
  const payload = candidateMiniPayload(input.target, input.article, scored.matchedTerms);
  const articlesByUrl = new Map<string, EvidenceArticleRecord>([
    [input.article.articleUrl, input.article],
    [input.article.normalizedUrl, input.article],
  ]);
  const result = await runDeepDiveSourceQualityGate({
    category: input.target.category,
    slug: input.target.slug,
    payload,
    trendTitle: descriptor.title,
    trendDescription: descriptor.description,
    articlesByUrl,
    useLlm: input.useLlm,
    fetchMissing: input.fetchMissing,
    minFreshnessDate: input.freshnessPolicy.minFreshnessDate,
    attachMetadata: false,
    judgeClient: input.judgeClient,
  });
  const warning = result.report.warning?.message || result.report.warning?.code;
  const accepted =
    result.report.finalVisibleSourceCount > 0 && !(input.failOnWarning && Boolean(warning));
  return {
    accepted,
    warning,
    finalVisibleSourceCount: result.report.finalVisibleSourceCount,
    decisions: result.decisions.map((decision) => ({
      url: decision.url,
      action: decision.action,
      reasons: decision.reasons,
    })),
  };
}

async function defaultCacheWriter(input: {
  category: DeepDiveRefreshCategory;
  slug: string;
  data: Record<string, unknown>;
  runId: string;
}): Promise<{ version: string }> {
  const { setCachedResult } = await import("@/lib/data");
  const version = await setCachedResult(
    input.category,
    input.slug,
    input.data,
    `deep-dive-source-refresh:${input.runId}`,
    "deep-dive-source-refresh"
  );
  return { version };
}

function defaultSinceUtc(now: Date): string {
  return new Date(now.getTime() - DEFAULT_RECENT_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

function runIdFor(mode: DeepDiveRefreshMode, now: Date): string {
  return `deep-dive-refresh-${mode}-${now.toISOString().replace(/[:.]/g, "-")}`;
}

interface DeepDiveRefreshTargetWorkState {
  target: DeepDiveRefreshTarget;
  descriptor: DeepDiveDescriptor;
  existingUrls: Set<string>;
  accepted: DeepDiveRefreshAcceptedCandidate[];
  rejected: DeepDiveRefreshRejectedCandidate[];
  workingData: Record<string, unknown>;
  candidates: DeepDiveRefreshCandidate[];
}

function sortCandidates(a: DeepDiveRefreshCandidate, b: DeepDiveRefreshCandidate): number {
  return (
    Number(Boolean(b.fromDeferred)) - Number(Boolean(a.fromDeferred)) ||
    b.score - a.score ||
    b.article.effectiveDateUnix - a.article.effectiveDateUnix ||
    a.article.articleUrl.localeCompare(b.article.articleUrl)
  );
}

function buildCandidateForArticle(input: {
  target: DeepDiveRefreshTarget;
  descriptor: DeepDiveDescriptor;
  existingUrls: Set<string>;
  article: DeepDiveRefreshArticle;
  minScore: number;
  deferred?: DeepDiveRefreshDeferredSource;
}): DeepDiveRefreshCandidate | null {
  const scored = scoreArticleForDeepDive(input.article, input.descriptor);
  const score = Math.max(scored.score, input.deferred?.score ?? 0);
  const anchorMatches = Math.max(scored.anchorMatches, input.deferred?.anchorMatches ?? 0);
  const matchedTerms = unique([
    ...scored.matchedTerms,
    ...(input.deferred?.matchedTerms || []),
  ]).slice(0, 16);
  const existingUrl = input.existingUrls.has(input.article.normalizedUrl);
  const fromDeferred = Boolean(input.deferred);
  if (!existingUrl && (score < input.minScore || anchorMatches <= 0)) {
    return null;
  }
  const deferredKey = deferredSourceKey({
    category: input.target.category,
    slug: input.target.slug,
    normalizedUrl: input.article.normalizedUrl,
  });
  return {
    category: input.target.category,
    slug: input.target.slug,
    article: input.article,
    score,
    anchorMatches,
    matchedTerms,
    existingUrl,
    fromDeferred,
    deferredKey: fromDeferred ? deferredKey : undefined,
  };
}

function buildTargetCandidateList(input: {
  target: DeepDiveRefreshTarget;
  descriptor: DeepDiveDescriptor;
  articles: DeepDiveRefreshArticle[];
  existingUrls: Set<string>;
  deferredByKey: Map<string, DeepDiveRefreshDeferredSource>;
  minScore: number;
  highConfidenceScore: number;
  maxCandidatesPerTarget?: number;
}): {
  candidates: DeepDiveRefreshCandidate[];
  budgetRejected: DeepDiveRefreshRejectedCandidate[];
} {
  const byUrl = new Map<string, DeepDiveRefreshCandidate>();
  for (const article of input.articles) {
    if (article.allowedCategories?.length && !article.allowedCategories.includes(input.target.category)) {
      continue;
    }
    const key = deferredSourceKey({
      category: input.target.category,
      slug: input.target.slug,
      normalizedUrl: article.normalizedUrl,
    });
    const candidate = buildCandidateForArticle({
      target: input.target,
      descriptor: input.descriptor,
      existingUrls: input.existingUrls,
      article,
      minScore: input.minScore,
      deferred: input.deferredByKey.get(key),
    });
    if (candidate) byUrl.set(article.normalizedUrl, candidate);
  }

  for (const deferred of input.deferredByKey.values()) {
    if (deferred.category !== input.target.category || deferred.slug !== input.target.slug) continue;
    if (byUrl.has(deferred.article.normalizedUrl)) continue;
    const article = articleFromSummary(deferred.article);
    const candidate = buildCandidateForArticle({
      target: input.target,
      descriptor: input.descriptor,
      existingUrls: input.existingUrls,
      article,
      minScore: input.minScore,
      deferred,
    });
    if (candidate) byUrl.set(article.normalizedUrl, candidate);
  }

  const allCandidates = [...byUrl.values()].sort(sortCandidates);
  const candidates: DeepDiveRefreshCandidate[] = [];
  const budgetRejected: DeepDiveRefreshRejectedCandidate[] = [];
  let reviewCandidateCount = 0;

  for (const candidate of allCandidates) {
    if (candidate.existingUrl || input.existingUrls.has(candidate.article.normalizedUrl)) {
      candidates.push(candidate);
      continue;
    }
    const isHighConfidence =
      Boolean(candidate.fromDeferred) || candidate.score >= input.highConfidenceScore;
    if (
      input.maxCandidatesPerTarget &&
      reviewCandidateCount >= input.maxCandidatesPerTarget &&
      !isHighConfidence
    ) {
      budgetRejected.push({ ...candidate, reason: "not-reviewed-candidate-budget" });
      continue;
    }
    reviewCandidateCount += 1;
    candidates.push(candidate);
  }

  return { candidates, budgetRejected };
}

function pruneDeferredSourcesBelowThreshold(
  deferredByKey: Map<string, DeepDiveRefreshDeferredSource>,
  categories: DeepDiveRefreshCategory[],
  minScore: number
): void {
  const refreshCategories = new Set(categories);
  for (const [key, source] of deferredByKey) {
    if (!refreshCategories.has(source.category)) continue;
    if (source.score < minScore || source.anchorMatches <= 0) {
      deferredByKey.delete(key);
    }
  }
}

function pruneDeferredSourcesToTargets(
  deferredByKey: Map<string, DeepDiveRefreshDeferredSource>,
  categories: DeepDiveRefreshCategory[],
  targets: DeepDiveRefreshTarget[]
): void {
  const refreshCategories = new Set(categories);
  const allowedTargets = new Set(targets.map((target) => `${target.category}/${target.slug}`));
  for (const [key, source] of deferredByKey) {
    if (!refreshCategories.has(source.category)) continue;
    if (!allowedTargets.has(`${source.category}/${source.slug}`)) {
      deferredByKey.delete(key);
    }
  }
}

function upsertDeferredSource(input: {
  deferredByKey: Map<string, DeepDiveRefreshDeferredSource>;
  candidate: DeepDiveRefreshCandidate;
  target: DeepDiveRefreshTarget;
  trendTitle: string;
  quality: CandidateQualityResult;
  reason: string;
  runId: string;
  nowIso: string;
}): void {
  const key = deferredSourceKey({
    category: input.target.category,
    slug: input.target.slug,
    normalizedUrl: input.candidate.article.normalizedUrl,
  });
  const existing = input.deferredByKey.get(key);
  input.deferredByKey.set(key, {
    category: input.target.category,
    slug: input.target.slug,
    trendTitle: input.trendTitle,
    article: summarizeRefreshArticle(input.candidate.article),
    score: input.candidate.score,
    anchorMatches: input.candidate.anchorMatches,
    matchedTerms: input.candidate.matchedTerms,
    quality: input.quality,
    deferredReason: input.reason,
    firstSeenRunId: existing?.firstSeenRunId || input.runId,
    lastSeenRunId: input.runId,
    firstSeenAtUtc: existing?.firstSeenAtUtc || input.nowIso,
    lastSeenAtUtc: input.nowIso,
  });
}

function interleaveTargetWorkStatesByCategory<T extends { target: DeepDiveRefreshTarget }>(
  states: T[]
): T[] {
  const categoryOrder: DeepDiveRefreshCategory[] = [];
  const statesByCategory = new Map<DeepDiveRefreshCategory, T[]>();

  for (const state of states) {
    const category = state.target.category;
    let categoryStates = statesByCategory.get(category);
    if (!categoryStates) {
      categoryStates = [];
      statesByCategory.set(category, categoryStates);
      categoryOrder.push(category);
    }
    categoryStates.push(state);
  }

  const maxCategoryLength = Math.max(
    0,
    ...[...statesByCategory.values()].map((categoryStates) => categoryStates.length)
  );
  const interleaved: T[] = [];
  for (let index = 0; index < maxCategoryLength; index += 1) {
    for (const category of categoryOrder) {
      const state = statesByCategory.get(category)?.[index];
      if (state) interleaved.push(state);
    }
  }

  return interleaved;
}

export async function runDeepDiveSourceRefresh(
  options: DeepDiveRefreshRunOptions
): Promise<DeepDiveRefreshRunResult> {
  const now = options.now || new Date();
  const freshnessPolicy = resolveSourceQualityFreshnessPolicy({
    ...options,
    freshnessNow: options.freshnessNow || now,
  });
  const runId = runIdFor(options.mode, now);
  const sinceUtc = options.sinceUtc || defaultSinceUtc(now);
  const targetReader = options.targetReader || defaultTargetReader;
  const articleReader = options.articleReader || defaultScrapedArticleReader;
  const qualityGate = options.qualityGate || defaultCandidateQualityGate;
  const cacheWriter = options.cacheWriter || defaultCacheWriter;
  const categories: DeepDiveRefreshCategory[] = options.categories?.length
    ? options.categories
    : ["home", "beauty"];
  const maxAdditions = options.maxAdditionsPerDeepDive ?? DEFAULT_MAX_ADDITIONS;
  const minScore = options.minMatchScore ?? DEFAULT_MIN_MATCH_SCORE;
  const useLlm = options.useLlm ?? true;
  const fetchMissing = options.fetchMissing ?? false;
  const failOnWarning = options.failOnQualityWarning ?? Boolean(useLlm);
  const maxCandidatesPerTarget = options.maxCandidatesPerTarget;
  const maxTotalAdditions = options.maxTotalAdditions;
  const maxQualityChecksPerRun = options.maxQualityChecksPerRun;
  const highConfidenceScore = options.highConfidenceScore ?? DEFAULT_HIGH_CONFIDENCE_SCORE;
  const requireLlmForApply = options.requireLlmForApply ?? true;
  const useDeferredLedger = options.recordDeferred ?? Boolean(options.deferredLedgerPath);
  const deferredLedgerPath =
    options.deferredLedgerPath || getDeepDiveRefreshDeferredLedgerPath();
  if (options.apply && requireLlmForApply && !useLlm) {
    throw new Error("Refusing apply-mode deep-dive refresh without LLM source judging");
  }
  const targets = await targetReader({
    categories,
    slugs: options.slugs,
    cacheRoot: options.cacheRoot,
  });
  const articles = await articleReader({
    scrapedRoot: options.scrapedRoot,
    sinceUtc,
    untilUtc: options.untilUtc,
    minFreshnessDate: freshnessPolicy.minFreshnessDate,
    priorityOnly: options.priorityOnly ?? true,
    categories,
    sourceRegistryPath: options.sourceRegistryPath,
    priorityStatusPath: options.priorityStatusPath,
    maxArticles: options.maxArticles,
  });
  const deferredLedger = useDeferredLedger
    ? await loadDeepDiveRefreshDeferredLedger(deferredLedgerPath)
    : emptyDeepDiveRefreshDeferredLedger();
  const deferredByKey = new Map(
    deferredLedger.sources.map((source) => [
      deferredSourceKey({
        category: source.category,
        slug: source.slug,
        normalizedUrl: source.article.normalizedUrl,
      }),
      source,
    ])
  );
  pruneDeferredSourcesBelowThreshold(deferredByKey, categories, minScore);
  pruneDeferredSourcesToTargets(deferredByKey, categories, targets);

  const states: DeepDiveRefreshTargetWorkState[] = targets.map((target) => {
    const descriptor = buildDeepDiveDescriptor(target);
    const existingUrls = collectExistingDeepDiveSourceUrls(target.data);
    const candidateList = buildTargetCandidateList({
      target,
      descriptor,
      articles,
      existingUrls,
      deferredByKey,
      minScore,
      highConfidenceScore,
      maxCandidatesPerTarget,
    });
    return {
      target,
      descriptor,
      existingUrls,
      accepted: [],
      rejected: [...candidateList.budgetRejected],
      workingData: JSON.parse(JSON.stringify(target.data)) as Record<string, unknown>,
      candidates: candidateList.candidates,
    };
  });
  const processingStates = interleaveTargetWorkStatesByCategory(states);

  let totalAccepted = 0;
  let qualityCheckCount = 0;
  const nowIso = now.toISOString();

  for (let rank = 0; ; rank += 1) {
    let processedAtRank = false;
    for (const state of processingStates) {
      const candidate = state.candidates[rank];
      if (!candidate) continue;
      processedAtRank = true;
      const deferredKey = deferredSourceKey({
        category: state.target.category,
        slug: state.target.slug,
        normalizedUrl: candidate.article.normalizedUrl,
      });

      if (candidate.existingUrl || state.existingUrls.has(candidate.article.normalizedUrl)) {
        state.rejected.push({ ...candidate, reason: "duplicate-existing-url" });
        deferredByKey.delete(deferredKey);
        continue;
      }
      if (candidate.score < minScore) {
        state.rejected.push({ ...candidate, reason: "below-match-threshold" });
        continue;
      }
      if (maxQualityChecksPerRun && qualityCheckCount >= maxQualityChecksPerRun) {
        state.rejected.push({ ...candidate, reason: "not-reviewed-quality-budget" });
        continue;
      }
      let quality: CandidateQualityResult;
      try {
        qualityCheckCount += 1;
        quality = await qualityGate({
          target: state.target,
          article: candidate.article,
          useLlm,
          fetchMissing,
          failOnWarning,
          freshnessPolicy,
          judgeClient: options.judgeClient,
        });
      } catch (error) {
        state.rejected.push({
          ...candidate,
          reason: "quality-gate-error",
          quality: {
            accepted: false,
            warning: error instanceof Error ? error.message : String(error),
            finalVisibleSourceCount: 0,
            decisions: [
              {
                url: candidate.article.articleUrl,
                action: "error",
                reasons: [error instanceof Error ? error.message : String(error)],
              },
            ],
          },
        });
        continue;
      }
      if (!quality.accepted) {
        state.rejected.push({ ...candidate, reason: "source-quality-rejected", quality });
        deferredByKey.delete(deferredKey);
        continue;
      }

      const deferredReason =
        state.accepted.length >= maxAdditions
          ? "quality-accepted-deferred-per-deep-dive-cap"
          : maxTotalAdditions && totalAccepted >= maxTotalAdditions
            ? "quality-accepted-deferred-global-cap"
            : undefined;
      if (deferredReason) {
        state.rejected.push({ ...candidate, reason: deferredReason, quality });
        if (useDeferredLedger) {
          upsertDeferredSource({
            deferredByKey,
            candidate,
            target: state.target,
            trendTitle: state.descriptor.title,
            quality,
            reason: deferredReason,
            runId,
            nowIso,
          });
        }
        continue;
      }

      const appended = appendArticleToPayload({
        payload: state.workingData,
        article: candidate.article,
        runId,
        matchedTerms: candidate.matchedTerms,
      });
      state.workingData = appended.data;
      state.existingUrls.add(candidate.article.normalizedUrl);
      state.accepted.push({
        ...candidate,
        quality,
        insertionPath: appended.insertionPath,
      });
      totalAccepted += 1;
      if (!options.apply && useDeferredLedger) {
        upsertDeferredSource({
          deferredByKey,
          candidate,
          target: state.target,
          trendTitle: state.descriptor.title,
          quality,
          reason: "quality-accepted-dry-run",
          runId,
          nowIso,
        });
      } else {
        deferredByKey.delete(deferredKey);
      }
    }
    if (!processedAtRank) break;
  }

  const results: DeepDiveRefreshTargetResult[] = [];

  for (const state of states) {
    const target = state.target;
    const descriptor = state.descriptor;

    let appliedVersion: string | undefined;
    if (options.apply && state.accepted.length > 0) {
      attachRefreshMetadata(state.workingData, {
        runId,
        mode: options.mode,
        appendedCount: state.accepted.length,
        generatedAtUtc: now.toISOString(),
      });
      appliedVersion = (await cacheWriter({
        category: target.category,
        slug: target.slug,
        data: state.workingData,
        runId,
      })).version;
    }

    results.push({
      category: target.category,
      slug: target.slug,
      trendTitle: descriptor.title,
      version: target.version,
      appliedVersion,
      beforeSourceUrlCount: collectExistingDeepDiveSourceUrls(target.data).size,
      afterSourceUrlCount: collectExistingDeepDiveSourceUrls(state.workingData).size,
      accepted: state.accepted,
      rejected: state.rejected,
      unchanged: state.accepted.length === 0,
    });
  }

  if (useDeferredLedger) {
    await writeDeepDiveRefreshDeferredLedger(
      {
        schemaVersion: DEFERRED_LEDGER_SCHEMA_VERSION,
        updatedAtUtc: nowIso,
        sources: [...deferredByKey.values()].sort((a, b) =>
          b.lastSeenAtUtc.localeCompare(a.lastSeenAtUtc) ||
          a.category.localeCompare(b.category) ||
          a.slug.localeCompare(b.slug) ||
          a.article.normalizedUrl.localeCompare(b.article.normalizedUrl)
        ),
      },
      deferredLedgerPath
    );
  }

  const result: DeepDiveRefreshRunResult = {
    runId,
    mode: options.mode,
    applied: Boolean(options.apply),
    sinceUtc,
    freshnessPolicy: sourceQualityFreshnessPolicySummary(freshnessPolicy),
    trigger: options.trigger,
    windowLabel: options.windowLabel,
    config: {
      categories,
      priorityOnly: options.priorityOnly ?? true,
      useLlm,
      fetchMissing,
      minMatchScore: minScore,
      highConfidenceScore,
      maxAdditionsPerDeepDive: maxAdditions,
      maxCandidatesPerTarget,
      maxTotalAdditions,
      maxQualityChecksPerRun,
      requireLlmForApply,
      recordDeferred: useDeferredLedger,
    },
    articles: articles.map(summarizeRefreshArticle),
    articleCount: articles.length,
    targetCount: targets.length,
    acceptedCount: results.reduce((sum, result) => sum + result.accepted.length, 0),
    rejectedCount: results.reduce((sum, result) => sum + result.rejected.length, 0),
    targets: results,
  };
  if (options.recordNotification) {
    await recordDeepDiveRefreshNotificationRun(result, {
      ledgerPath: options.notificationLedgerPath,
      maxRuns: options.notificationMaxRuns,
      completedAtUtc: now.toISOString(),
      untilUtc: options.untilUtc,
    });
  }
  return result;
}

function attachRefreshMetadata(
  data: Record<string, unknown>,
  metadata: {
    runId: string;
    mode: DeepDiveRefreshMode;
    appendedCount: number;
    generatedAtUtc: string;
  }
): void {
  const existing = isRecord(data.deepDiveSourceRefresh) ? data.deepDiveSourceRefresh : {};
  data.deepDiveSourceRefresh = {
    ...existing,
    lastRunId: metadata.runId,
    lastMode: metadata.mode,
    lastAppendedCount: metadata.appendedCount,
    lastGeneratedAtUtc: metadata.generatedAtUtc,
  };
}

export function summarizeDeepDiveRefreshResult(result: DeepDiveRefreshRunResult): string {
  const lines = [
    `${result.mode} ${result.applied ? "apply" : "dry-run"} ${result.runId}`,
    `Articles scanned: ${result.articleCount}`,
    `Deep dives checked: ${result.targetCount}`,
    `Accepted additions: ${result.acceptedCount}`,
    `Rejected candidates: ${result.rejectedCount}`,
  ];
  for (const target of result.targets.filter((item) => item.accepted.length > 0).slice(0, 20)) {
    lines.push(
      `- ${target.category}/${target.slug}: ${target.accepted.length} accepted` +
        (target.appliedVersion ? ` -> ${target.appliedVersion}` : "")
    );
    for (const accepted of target.accepted) {
      lines.push(
        `  * ${accepted.article.sourceName}: ${accepted.article.title} (${accepted.score})`
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

export function formatDeepDiveRefreshMarkdown(result: DeepDiveRefreshRunResult): string {
  const rows = result.targets.flatMap((target) =>
    target.accepted.map((accepted) =>
      `| ${[
        target.category,
        target.slug,
        accepted.article.sourceName,
        accepted.article.title.replace(/\|/g, "\\|"),
        accepted.score,
        accepted.article.articleUrl,
        target.appliedVersion || "",
      ].join(" | ")} |`
    )
  );
  return [
    `# Deep-Dive Source Refresh ${result.runId}`,
    "",
    `- Mode: ${result.mode}`,
    `- Applied: ${result.applied ? "yes" : "no"}`,
    `- Since UTC: ${result.sinceUtc}`,
    `- Freshness policy: ${JSON.stringify(result.freshnessPolicy || {})}`,
    `- Articles scanned: ${result.articleCount}`,
    `- Deep dives checked: ${result.targetCount}`,
    `- Accepted additions: ${result.acceptedCount}`,
    `- Rejected candidates: ${result.rejectedCount}`,
    "",
    "| Category | Slug | Source | Title | Score | URL | Applied Version |",
    "|---|---|---|---:|---:|---|---|",
    ...(rows.length ? rows : ["| n/a | n/a | n/a | No accepted additions | 0 | n/a | n/a |"]),
    "",
  ].join("\n");
}

async function writeAudit(outPath: string, result: DeepDiveRefreshRunResult): Promise<void> {
  await fs.promises.mkdir(path.dirname(outPath), { recursive: true });
  const body = outPath.endsWith(".md")
    ? formatDeepDiveRefreshMarkdown(result)
    : `${JSON.stringify(result, null, 2)}\n`;
  await fs.promises.writeFile(outPath, body, "utf8");
}

export function parseDeepDiveRefreshCliArgs(
  mode: DeepDiveRefreshMode,
  argv: string[]
): DeepDiveRefreshRunOptions & { out?: string } {
  const envDays = envNumber("DEEP_DIVE_REFRESH_DAYS");
  const options: DeepDiveRefreshRunOptions & { out?: string } = {
    mode,
    apply: envFlag("DEEP_DIVE_REFRESH_APPLY"),
    recordNotification: envFlag("DEEP_DIVE_REFRESH_NOTIFY"),
    scrapedRoot: process.env.DEEP_DIVE_REFRESH_SCRAPED_ROOT || undefined,
    cacheRoot: process.env.DEEP_DIVE_REFRESH_CACHE_ROOT || undefined,
    notificationLedgerPath: process.env.DEEP_DIVE_REFRESH_NOTIFICATION_LEDGER || undefined,
    sinceUtc: process.env.DEEP_DIVE_REFRESH_SINCE
      ? normalizeCliDate(process.env.DEEP_DIVE_REFRESH_SINCE)
      : envDays
        ? new Date(Date.now() - envDays * 24 * 60 * 60 * 1000).toISOString()
      : undefined,
    untilUtc: process.env.DEEP_DIVE_REFRESH_UNTIL
      ? normalizeCliDate(process.env.DEEP_DIVE_REFRESH_UNTIL)
      : undefined,
    maxArticles: envNumber("DEEP_DIVE_REFRESH_MAX_ARTICLES"),
    maxAdditionsPerDeepDive: envNumber("DEEP_DIVE_REFRESH_MAX_ADDITIONS"),
    maxCandidatesPerTarget: envNumber("DEEP_DIVE_REFRESH_MAX_CANDIDATES_PER_TARGET"),
    maxTotalAdditions: envNumber("DEEP_DIVE_REFRESH_MAX_TOTAL_ADDITIONS"),
    maxQualityChecksPerRun: envNumber("DEEP_DIVE_REFRESH_MAX_QUALITY_CHECKS"),
    highConfidenceScore: envNumber("DEEP_DIVE_REFRESH_HIGH_CONFIDENCE_SCORE"),
    minMatchScore: envNumber("DEEP_DIVE_REFRESH_MIN_SCORE"),
    requireLlmForApply: envFlag("DEEP_DIVE_REFRESH_REQUIRE_LLM_FOR_APPLY") ?? true,
    recordDeferred: envFlag("DEEP_DIVE_REFRESH_RECORD_DEFERRED"),
    deferredLedgerPath: process.env.DEEP_DIVE_REFRESH_DEFERRED_LEDGER || undefined,
    trigger: process.env.DEEP_DIVE_REFRESH_TRIGGER || undefined,
    windowLabel: process.env.DEEP_DIVE_REFRESH_WINDOW_LABEL || undefined,
    minFreshnessDate: process.env.SOURCE_QUALITY_MIN_FRESHNESS_DATE || undefined,
    freshnessWindowDays: envNumber("SOURCE_QUALITY_FRESHNESS_WINDOW_DAYS"),
    freshnessWindowMonths: envNumber("SOURCE_QUALITY_FRESHNESS_WINDOW_MONTHS"),
  };
  const envCategories = process.env.DEEP_DIVE_REFRESH_CATEGORIES;
  if (envCategories) {
    options.categories = envCategories.split(",").filter(isRefreshCategory);
  }
  const envSlugs = process.env.DEEP_DIVE_REFRESH_SLUGS;
  if (envSlugs) {
    options.slugs = envSlugs.split(",").map((item) => item.trim()).filter(Boolean);
  }
  const envAllSources = envFlag("DEEP_DIVE_REFRESH_ALL_SOURCES");
  if (envAllSources === true) {
    options.priorityOnly = false;
  }
  const envPriorityOnly = envFlag("DEEP_DIVE_REFRESH_PRIORITY_ONLY");
  if (envPriorityOnly !== undefined) {
    options.priorityOnly = envPriorityOnly;
  }
  const envUseLlm = envFlag("DEEP_DIVE_REFRESH_LLM");
  if (envUseLlm !== undefined) {
    options.useLlm = envUseLlm;
  }
  const envFetchMissing = envFlag("DEEP_DIVE_REFRESH_FETCH_MISSING");
  if (envFetchMissing !== undefined) {
    options.fetchMissing = envFetchMissing;
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => argv[++index] || "";
    const readValue = (prefix: string) => (arg.includes("=") ? arg.slice(prefix.length) : next());
    if (arg === "--apply") options.apply = true;
    else if (arg === "--dry-run") options.apply = false;
    else if (arg === "--record-notification") options.recordNotification = true;
    else if (arg === "--no-notification") options.recordNotification = false;
    else if (arg === "--no-llm") options.useLlm = false;
    else if (arg === "--llm") options.useLlm = true;
    else if (arg === "--require-llm-for-apply") options.requireLlmForApply = true;
    else if (arg === "--allow-no-llm-apply") options.requireLlmForApply = false;
    else if (arg === "--fetch-missing") options.fetchMissing = true;
    else if (arg === "--all-sources") options.priorityOnly = false;
    else if (arg.startsWith("--category")) {
      const categories = readValue("--category=").split(",").filter(Boolean);
      options.categories = categories.filter(isRefreshCategory);
    } else if (arg.startsWith("--slugs")) {
      options.slugs = readValue("--slugs=").split(",").map((item) => item.trim()).filter(Boolean);
    } else if (arg.startsWith("--since")) {
      options.sinceUtc = normalizeCliDate(readValue("--since="));
    } else if (arg.startsWith("--until")) {
      options.untilUtc = normalizeCliDate(readValue("--until="));
    } else if (arg.startsWith("--days")) {
      const days = Number(readValue("--days="));
      if (Number.isFinite(days) && days > 0) {
        options.sinceUtc = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
      }
    } else if (arg.startsWith("--max-articles")) {
      options.maxArticles = Number(readValue("--max-articles=")) || undefined;
    } else if (arg.startsWith("--max-additions")) {
      options.maxAdditionsPerDeepDive = Number(readValue("--max-additions=")) || undefined;
    } else if (arg.startsWith("--max-candidates-per-target")) {
      options.maxCandidatesPerTarget =
        Number(readValue("--max-candidates-per-target=")) || undefined;
    } else if (arg.startsWith("--max-total-additions")) {
      options.maxTotalAdditions = Number(readValue("--max-total-additions=")) || undefined;
    } else if (arg.startsWith("--max-quality-checks")) {
      options.maxQualityChecksPerRun = Number(readValue("--max-quality-checks=")) || undefined;
    } else if (arg.startsWith("--high-confidence-score")) {
      options.highConfidenceScore = Number(readValue("--high-confidence-score=")) || undefined;
    } else if (arg.startsWith("--min-score")) {
      options.minMatchScore = Number(readValue("--min-score=")) || undefined;
    } else if (arg.startsWith("--trigger")) {
      options.trigger = readValue("--trigger=") || undefined;
    } else if (arg.startsWith("--window-label")) {
      options.windowLabel = readValue("--window-label=") || undefined;
    } else if (arg.startsWith("--min-freshness-date")) {
      options.minFreshnessDate = normalizeCliDate(readValue("--min-freshness-date="));
    } else if (arg.startsWith("--freshness-window-days")) {
      options.freshnessWindowDays = Number(readValue("--freshness-window-days=")) || undefined;
      delete options.minFreshnessDate;
    } else if (arg.startsWith("--freshness-window-months")) {
      options.freshnessWindowMonths = Number(readValue("--freshness-window-months=")) || undefined;
      delete options.minFreshnessDate;
    } else if (arg.startsWith("--scraped-root")) {
      options.scrapedRoot = readValue("--scraped-root=");
    } else if (arg.startsWith("--cache-root")) {
      options.cacheRoot = readValue("--cache-root=");
    } else if (arg.startsWith("--notification-ledger")) {
      options.notificationLedgerPath = readValue("--notification-ledger=");
    } else if (arg.startsWith("--notification-max-runs")) {
      options.notificationMaxRuns = Number(readValue("--notification-max-runs=")) || undefined;
    } else if (arg === "--record-deferred") {
      options.recordDeferred = true;
    } else if (arg === "--no-deferred") {
      options.recordDeferred = false;
    } else if (arg.startsWith("--deferred-ledger")) {
      options.deferredLedgerPath = readValue("--deferred-ledger=");
    } else if (arg.startsWith("--out")) {
      options.out = readValue("--out=");
    }
  }
  if (options.recordDeferred === undefined) {
    options.recordDeferred = Boolean(options.deferredLedgerPath || options.recordNotification);
  }
  return options;
}

function envFlag(name: string): boolean | undefined {
  const value = process.env[name];
  if (value == null || value === "") return undefined;
  return /^(1|true|yes|on)$/i.test(value);
}

function envNumber(name: string): number | undefined {
  const value = process.env[name];
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function isRefreshCategory(value: string): value is DeepDiveRefreshCategory {
  return value === "home" || value === "beauty";
}

function normalizeCliDate(value: string): string {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return `${value}T00:00:00.000Z`;
  }
  return new Date(value).toISOString();
}

export async function runDeepDiveRefreshCli(
  mode: DeepDiveRefreshMode,
  argv = process.argv.slice(2)
): Promise<void> {
  if (mode === "post-scrape" && envFlag("DEEP_DIVE_REFRESH_AFTER_SCRAPE") === false) {
    process.stdout.write("Post-scrape deep-dive sorting skipped by DEEP_DIVE_REFRESH_AFTER_SCRAPE=0\n");
    return;
  }
  const { out, ...options } = parseDeepDiveRefreshCliArgs(mode, argv);
  const result = await runDeepDiveSourceRefresh(options);
  if (out) await writeAudit(out, result);
  process.stdout.write(summarizeDeepDiveRefreshResult(result));
  if (out) process.stdout.write(`Audit written: ${out}\n`);
}
