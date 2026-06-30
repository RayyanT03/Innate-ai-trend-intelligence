import Anthropic from "@anthropic-ai/sdk";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  applyDeepDiveSourceQuality,
  assessDeepDiveSource,
  extractVisibleDeepDiveSourceItems,
  getDeepDivePayloadData,
  normalizeDeepDiveSourceUrl,
  sourceQualityDecisionKey,
  type DeepDiveSourceAction,
  type DeepDiveSourceClaimEdit,
  type DeepDiveSourceDecision,
  type VisibleDeepDiveSourceItem,
} from "@/lib/deep-dive-source-quality";
import { normalizeDeepDiveCitationIntegrity } from "@/lib/deep-dive-citation-integrity";
import { extractSourceClaimAtoms } from "@/lib/source-quality-claim-support";
import {
  resolveSourceQualityFreshnessPolicy,
  sourceQualityFreshnessPolicySummary,
  sourceQualityFreshnessPolicyText,
  type SourceQualityFreshnessPolicy,
  type SourceQualityFreshnessPolicyOptions,
} from "@/lib/source-quality-freshness-policy";
import { fetchSourceForAudit } from "@/lib/source-audit";
import { collectEvidenceForUrls } from "@/lib/supplemental-evidence";
import { getArticlesByUrls, type EvidenceArticleRecord } from "@/lib/trend-evidence";
import type { DeepDiveSourceQualityMetadata } from "@/types/regeneration";

export type DeepDiveSourceQualityCategory = "home" | "beauty";

export interface DeepDiveSourceQualityJudgeVerdict {
  path: string;
  url: string;
  action: DeepDiveSourceAction;
  freshnessBasis?: string;
  relevance?: string;
  sourceRole?: string;
  claimSupported?: boolean;
  supportedAtoms?: string[];
  unsupportedAtoms?: string[];
  replacementClaim?: string;
  reason: string;
}

export interface DeepDiveSourceQualityJudgeRequest {
  model: string;
  system: string;
  payload: DeepDiveSourceQualityJudgePayload;
}

export interface DeepDiveSourceQualityJudgeClient {
  judge(request: DeepDiveSourceQualityJudgeRequest): Promise<string>;
}

export interface DeepDiveSourceQualityGateOptions<T>
  extends SourceQualityFreshnessPolicyOptions {
  category: DeepDiveSourceQualityCategory;
  slug: string;
  payload: T;
  trendTitle?: string;
  trendDescription?: string;
  fetchMissing?: boolean;
  useEvidenceDb?: boolean;
  useLlm?: boolean;
  attachMetadata?: boolean;
  articlesByUrl?: Map<string, EvidenceArticleRecord>;
  judgeClient?: DeepDiveSourceQualityJudgeClient;
}

export interface DeepDiveSourceQualityGateResult<T> {
  data: T;
  report: DeepDiveSourceQualityMetadata;
  decisions: Array<{
    path: string;
    title: string;
    role: string;
    url: string;
    action: DeepDiveSourceAction;
    reasons: string[];
    freshness: DeepDiveSourceDecision["freshness"];
    urlClass: DeepDiveSourceDecision["urlClass"];
  }>;
  removedItems: ReturnType<typeof applyDeepDiveSourceQuality>["removedItems"];
  judged: DeepDiveSourceQualityJudgeVerdict[];
}

export type DeepDiveSourceQualitySourcePacket = {
  id: string;
  path: string;
  role: string;
  url: string;
  visibleTitle: string;
  visibleClaim: string;
  deterministicReasons: string[];
  deterministicAction: DeepDiveSourceAction;
  urlClass: string;
  freshness: DeepDiveSourceDecision["freshness"];
  title: string;
  sourceName: string;
  effectiveDate: string;
  description: string;
  chunks: string[];
  claimAtoms: string[];
};

export interface DeepDiveSourceQualityJudgePayload {
  trend: {
    hub: DeepDiveSourceQualityCategory;
    slug: string;
    title: string;
    description: string;
  };
  policy: {
    freshness: string;
    freshnessCutoffUtc: string;
    freshnessMode: string;
    freshnessWindowDays?: number;
    freshnessWindowMonths?: number;
    review: string;
    deterministicHardGates: string;
    sourceScope: string;
  };
  sources: DeepDiveSourceQualitySourcePacket[];
  outputContract: {
    sources: Array<{
      id: string;
      action: string;
      freshnessBasis: string;
      relevance: string;
      sourceRole: string;
      claimSupported: string;
      supportedAtoms: string;
      unsupportedAtoms: string;
      replacementClaim: string;
      reason: string;
    }>;
  };
}

const REPO_ROOT = process.cwd();
const DEFAULT_MODEL =
  process.env.SOURCE_AUDIT_ANTHROPIC_MODEL || "claude-haiku-4-5-20251001";
const MAX_LLM_ATTEMPTS = 3;
const SUPPLEMENTAL_EVIDENCE_RETRY_DELAY_MS = 5 * 60_000;
const fetchedArticleCache = new Map<string, Partial<EvidenceArticleRecord> | undefined>();
let supplementalEvidenceDisabledUntil = 0;

export const SOURCE_QUALITY_JUDGE_SYSTEM_PROMPT =
  "You are auditing trend-report citations before production. First judge source quality: freshness, relevance, and link quality. Use the freshness cutoff in the payload policy; do not use a hardcoded calendar year. Keep sources that are fresh and materially relevant to the trend, even when they support only one component of a broader claim or do not contain every exact figure nearby. Judge each source against its role, visibleTitle, visibleClaim, and claimAtoms: hero sources should support the central trend thesis; key-source sources may support a specific proof point or one meaningful part of a multi-part trend; metric sources must support the exact metric label/value/description; product-example sources may support product examples but not independent market proof. Pages with visible updated, revised, reviewed, or modified dates on or after the payload freshness cutoff can be fresh even when first published earlier. A bare trend year is not enough by itself when no reliable publish/update date is present. Paywalled, subscription, or auth-blocked pages can be kept when their title, metadata, snippets, or cached chunks prove freshness and relevance. Exact specific figures, percentages, currency values, rankings, timeframes, and named brands in claimAtoms should be reported in supportedAtoms/unsupportedAtoms, but unsupportedAtoms alone are not a reason to remove an otherwise good source. Remove only when stale, off-topic, dead/broken, a generic landing/category/event page, a direct asset, low-quality, or unable to support any substantive visible trend/source claim. Never keep a source while describing it as off-topic, weak, irrelevant, unrelated, contradictory, stale, missing a reliable freshness date, or unable to support any substantive claim. Use review when plausible but still uncertain after reading the provided chunks. Return only JSON.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function readJsonSafe<T>(filePath: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
  } catch {
    return null;
  }
}

function readCachedCitationFetchRecord(
  category: DeepDiveSourceQualityCategory,
  url: string
): EvidenceArticleRecord | null {
  const hash = createHash("sha256").update(url).digest("hex");
  const filePath = path.join(
    REPO_ROOT,
    "data",
    "cache",
    "citation-fetch",
    category,
    `${hash}.json`
  );
  const payload = readJsonSafe<{
    record?: EvidenceArticleRecord;
  }>(filePath);
  return payload?.record || null;
}

function trendDescriptionFromPayload(payload: unknown): string {
  const data = getDeepDivePayloadData(payload);
  if (!isRecord(data)) return "";
  return String(
    data.heroDescription ||
      data.heroSubtitle ||
      data.description ||
      ""
  );
}

function trendTitleFromPayload(payload: unknown, fallback: string): string {
  const data = getDeepDivePayloadData(payload);
  if (!isRecord(data)) return fallback;
  return String(data.title || fallback);
}

export function countVisibleDeepDiveSources(payload: unknown): number {
  return extractVisibleDeepDiveSourceItems(payload).reduce(
    (sum, item) => sum + item.urls.length,
    0
  );
}

async function collectArticleRecordsForPayload(
  category: DeepDiveSourceQualityCategory,
  payload: unknown,
  options: {
    fetchMissing: boolean;
    useEvidenceDb: boolean;
  }
): Promise<Map<string, EvidenceArticleRecord>> {
  const byUrl = new Map<string, EvidenceArticleRecord>();
  const urls = [
    ...new Set(
      extractVisibleDeepDiveSourceItems(payload)
        .flatMap((item) => item.urls)
        .map(normalizeDeepDiveSourceUrl)
        .filter(Boolean)
    ),
  ];
  if (urls.length === 0) return byUrl;

  if (options.fetchMissing && Date.now() >= supplementalEvidenceDisabledUntil) {
    try {
      const collected = await collectEvidenceForUrls({
        category,
        urls,
        approvedOnly: false,
      });
      for (const record of collected.records) {
        byUrl.set(record.articleUrl, record);
      }
    } catch (error) {
      console.warn(
        "[source-quality] supplemental evidence collection failed; continuing with cached/fetched citation evidence",
        error
      );
      supplementalEvidenceDisabledUntil = Date.now() + SUPPLEMENTAL_EVIDENCE_RETRY_DELAY_MS;
    }
  }

  if (options.useEvidenceDb) {
    try {
      const records = await getArticlesByUrls(urls);
      for (const record of records) {
        byUrl.set(record.articleUrl, record);
      }
    } catch (error) {
      console.warn(
        "[source-quality] evidence database lookup failed; continuing without DB records",
        error
      );
    }
  }

  for (const url of urls) {
    if (byUrl.has(url)) continue;
    const cached = readCachedCitationFetchRecord(category, url);
    if (cached) byUrl.set(cached.articleUrl, cached);
  }

  return byUrl;
}

function initialDecisions(
  payload: unknown,
  options: {
    trendTitle: string;
    trendDescription: string;
    articlesByUrl: Map<string, EvidenceArticleRecord>;
    policy: SourceQualityFreshnessPolicy;
  }
): Array<{
  item: VisibleDeepDiveSourceItem;
  url: string;
  decision: DeepDiveSourceDecision;
}> {
  return extractVisibleDeepDiveSourceItems(payload).flatMap((item) =>
    item.urls.map((url) => {
      const normalized = normalizeDeepDiveSourceUrl(url);
      return {
        item,
        url: normalized || url,
        decision: assessDeepDiveSource({
          url: normalized || url,
          role: item.role,
          trendTitle: options.trendTitle,
          trendDescription: options.trendDescription,
          claimText: item.claimText,
          article: options.articlesByUrl.get(normalized),
          policy: {
            minFreshnessDate: options.policy.minFreshnessDate,
          },
        }),
      };
    })
  );
}

function countActions(
  decisions: Array<{ url: string; decision: { action: DeepDiveSourceAction } }>
): Record<DeepDiveSourceAction, number> {
  const byUrl = new Map<string, DeepDiveSourceAction>();
  for (const item of decisions) byUrl.set(item.url, item.decision.action);
  const counts: Record<DeepDiveSourceAction, number> = {
    keep: 0,
    review: 0,
    remove: 0,
  };
  for (const action of byUrl.values()) counts[action] += 1;
  return counts;
}

function words(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .split(/\s+/)
      .filter((word) => word.length >= 4)
  );
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
}

function relevantChunks(
  article: Partial<EvidenceArticleRecord> | undefined,
  query: string
): string[] {
  const body = (article?.body || article?.description || "").replace(/\s+/g, " ").trim();
  if (!body) return [];
  const terms = words(query);
  const chunks: Array<{ text: string; score: number; index: number }> = [];
  for (let index = 0; index < body.length; index += 700) {
    const text = body.slice(index, index + 900).trim();
    if (!text) continue;
    const chunkWords = words(text);
    const score = [...terms].filter((term) => chunkWords.has(term)).length;
    chunks.push({ text, score, index });
  }
  return chunks
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 4)
    .map((chunk) => chunk.text);
}

async function ensureArticleContent(
  url: string,
  articlesByUrl: Map<string, EvidenceArticleRecord>,
  category: DeepDiveSourceQualityCategory
): Promise<Partial<EvidenceArticleRecord> | undefined> {
  const existing = articlesByUrl.get(url);
  if (existing?.body && existing.body.length >= 400) return existing;
  if (fetchedArticleCache.has(url)) return fetchedArticleCache.get(url);
  try {
    const fetched = await fetchSourceForAudit(url, 12_000);
    if (!fetched.reachable) {
      fetchedArticleCache.set(url, existing);
      return existing;
    }
    const article = {
      articleUrl: url,
      sourceName: fetched.finalUrl ? new URL(fetched.finalUrl).hostname : category,
      title: fetched.title || existing?.title || url,
      description: fetched.description || existing?.description || "",
      body: fetched.excerpt || existing?.body || fetched.description || "",
      effectiveDate: existing?.effectiveDate || "",
    };
    fetchedArticleCache.set(url, article);
    return article;
  } catch {
    fetchedArticleCache.set(url, existing);
    return existing;
  }
}

function parseJsonObject(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text.trim()) as Record<string, unknown>;
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (match) return JSON.parse(match[0]) as Record<string, unknown>;
    throw new Error("LLM did not return JSON");
  }
}

const HARD_FAILURE_REASON_RE =
  /\b(stale|dead|broken|404|410|off-topic|unrelated|irrelevant|contradictory|contradicts|unable to support any substantive|supports no substantive|no substantive support|does not substantively support|doesn't substantively support|insufficient to serve|no specific evidence)\b/i;
const NON_FRESHNESS_HARD_FAILURE_REASON_RE =
  /\b(dead|broken|404|410|off-topic|unrelated|irrelevant|contradictory|contradicts|unable to support any substantive|supports no substantive|no substantive support|does not substantively support|doesn't substantively support|insufficient to serve|no specific evidence)\b/i;
const FRESHNESS_FAILURE_REASON_RE =
  /\b(stale|missing reliable freshness|no reliable freshness|undated|before cutoff|before the cutoff|old date|outside freshness)\b/i;

function reasonHasHardFailureLanguage(reason: string): boolean {
  const withoutNegatedFailures = reason
    .replace(
      /\b(?:not|isn't|is not|wasn't|was not|no)\s+(?:stale|dead|broken|off-topic|unrelated|irrelevant|contradictory)\b/gi,
      ""
    )
    .replace(/\b(?:doesn't|does not|do not|didn't|did not)\s+contradict(?:s|ory)?\b/gi, "");
  return HARD_FAILURE_REASON_RE.test(withoutNegatedFailures);
}

function reasonHasNonFreshnessHardFailureLanguage(reason: string): boolean {
  const withoutNegatedFailures = reason
    .replace(
      /\b(?:not|isn't|is not|wasn't|was not|no)\s+(?:dead|broken|off-topic|unrelated|irrelevant|contradictory)\b/gi,
      ""
    )
    .replace(/\b(?:doesn't|does not|do not|didn't|did not)\s+contradict(?:s|ory)?\b/gi, "");
  return NON_FRESHNESS_HARD_FAILURE_REASON_RE.test(withoutNegatedFailures);
}

function reasonHasFreshnessFailureLanguage(reason: string): boolean {
  return FRESHNESS_FAILURE_REASON_RE.test(reason);
}

class AnthropicDeepDiveSourceJudgeClient implements DeepDiveSourceQualityJudgeClient {
  async judge(request: DeepDiveSourceQualityJudgeRequest): Promise<string> {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey || apiKey === "your-api-key-here") {
      throw new Error("ANTHROPIC_API_KEY is not configured");
    }
    const anthropic = new Anthropic({ apiKey });
    const response = await anthropic.messages.create({
      model: request.model,
      temperature: 0,
      max_tokens: 2400,
      system: request.system,
      messages: [
        {
          role: "user",
          content: JSON.stringify(request.payload),
        },
      ],
    });
    return response.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("\n");
  }
}

async function buildSourcePackets(options: {
  category: DeepDiveSourceQualityCategory;
  trendTitle: string;
  trendDescription: string;
  decisions: Array<{
    item: VisibleDeepDiveSourceItem;
    url: string;
    decision: DeepDiveSourceDecision;
  }>;
  articlesByUrl: Map<string, EvidenceArticleRecord>;
}): Promise<DeepDiveSourceQualitySourcePacket[]> {
  const packets: DeepDiveSourceQualitySourcePacket[] = [];
  for (let index = 0; index < options.decisions.length; index += 1) {
    const item = options.decisions[index];
    const article = await ensureArticleContent(
      item.url,
      options.articlesByUrl,
      options.category
    );
    const query = `${options.trendTitle} ${options.trendDescription} ${item.item.title} ${item.item.claimText}`;
    packets.push({
      id: String(index + 1),
      path: item.item.path,
      role: item.item.role,
      url: item.url,
      visibleTitle: item.item.title,
      visibleClaim: item.item.claimText,
      deterministicReasons: item.decision.reasons,
      deterministicAction: item.decision.action,
      urlClass: item.decision.urlClass,
      freshness: item.decision.freshness,
      title: article?.title || item.url,
      sourceName: article?.sourceName || "",
      effectiveDate: article?.effectiveDate || "",
      description: article?.description || "",
      chunks: relevantChunks(article, query),
      claimAtoms: extractSourceClaimAtoms(
        `${item.item.title} ${item.item.claimText}`
      ).map((atom) => atom.value),
    });
  }
  return packets;
}

function buildJudgePayload(options: {
  category: DeepDiveSourceQualityCategory;
  slug: string;
  trendTitle: string;
  trendDescription: string;
  packets: DeepDiveSourceQualitySourcePacket[];
  freshnessPolicy: SourceQualityFreshnessPolicy;
}): DeepDiveSourceQualityJudgePayload {
  return {
    trend: {
      hub: options.category,
      slug: options.slug,
      title: options.trendTitle,
      description: options.trendDescription,
    },
    policy: {
      freshness: sourceQualityFreshnessPolicyText(options.freshnessPolicy),
      freshnessCutoffUtc: options.freshnessPolicy.minFreshnessDate,
      freshnessMode: options.freshnessPolicy.mode,
      freshnessWindowDays: options.freshnessPolicy.windowDays,
      freshnessWindowMonths: options.freshnessPolicy.windowMonths,
      review:
        "If evidence chunks are insufficient after fetch but the source is plausibly relevant, return review. Review sources are only kept automatically when deterministic metadata already proves freshness; otherwise they are removed from public output until better evidence is fetched.",
      deterministicHardGates:
        "Sources with deterministic remove for stale-source, invalid-url, direct-asset, landing-or-event, or product/category used as market proof cannot be kept in public output. Paywalled/auth/subscription report pages are not hard failures when their visible metadata or cached content is fresh and relevant.",
      sourceScope:
        "Judge against the source's role plus visibleTitle, visibleClaim, and claimAtoms. Hero sources should support the central trend. Key-source sources may support a specific proof point or one meaningful component of a multi-part trend. Metric sources must support the exact metric label/value/description. Do not remove a fresh source only because it supports one component rather than every component of the trend. Keep generally relevant sources while listing unsupported exact atoms separately from the source-quality action.",
    },
    sources: options.packets,
    outputContract: {
      sources: [
        {
          id: "same id",
          action: "keep | review | remove",
          freshnessBasis: "updated | published | missing | stale",
          relevance: "direct | market-context | product-example | weak | irrelevant",
          sourceRole: "market-proof | editorial-proof | product-example | visual/social | unsuitable",
          claimSupported: "boolean",
          supportedAtoms: "array of exact claimAtoms found in the chunks",
          unsupportedAtoms: "array of exact claimAtoms not found in the chunks",
          replacementClaim: "visibleClaim rewritten to remove unsupported exact figures/brands, or empty string when no edit is needed",
          reason: "short reason",
        },
      ],
    },
  };
}

function normalizeJudgeVerdicts(
  text: string,
  packets: DeepDiveSourceQualitySourcePacket[]
): DeepDiveSourceQualityJudgeVerdict[] {
  const parsed = parseJsonObject(text);
  const verdicts = Array.isArray(parsed.sources) ? parsed.sources : [];
  const out: DeepDiveSourceQualityJudgeVerdict[] = [];
  for (const verdict of verdicts) {
    const raw = verdict as Record<string, unknown>;
    const id = String(raw.id || "");
    const source = packets[Number(id) - 1];
    if (!source) continue;
    const action =
      raw.action === "keep" || raw.action === "review" || raw.action === "remove"
        ? raw.action
        : "review";
    const reason = typeof raw.reason === "string" ? raw.reason : "No reason returned";
    const relevance = typeof raw.relevance === "string" ? raw.relevance : undefined;
    const relevanceKey = relevance?.toLowerCase();
    const hardRelevanceFailure =
      relevanceKey === "weak" ||
      relevanceKey === "irrelevant" ||
      reasonHasHardFailureLanguage(reason);
    const guardedAction = action === "keep" && hardRelevanceFailure ? "remove" : action;
    out.push({
      path: source.path,
      url: source.url,
      action: guardedAction,
      freshnessBasis:
        typeof raw.freshnessBasis === "string" ? raw.freshnessBasis : undefined,
      relevance,
      sourceRole: typeof raw.sourceRole === "string" ? raw.sourceRole : undefined,
      claimSupported:
        typeof raw.claimSupported === "boolean" ? raw.claimSupported : undefined,
      supportedAtoms: stringArray(raw.supportedAtoms),
      unsupportedAtoms: stringArray(raw.unsupportedAtoms),
      replacementClaim:
        typeof raw.replacementClaim === "string" ? raw.replacementClaim : undefined,
      reason,
    });
  }

  const returnedKeys = new Set(out.map((item) => sourceQualityDecisionKey(item.path, item.url)));
  const missing = packets.filter(
    (packet) => !returnedKeys.has(sourceQualityDecisionKey(packet.path, packet.url))
  );
  if (missing.length > 0) {
    throw new Error(`LLM judge omitted ${missing.length} source verdict(s)`);
  }
  return out;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function judgeAllSources(options: {
  category: DeepDiveSourceQualityCategory;
  slug: string;
  trendTitle: string;
  trendDescription: string;
  packets: DeepDiveSourceQualitySourcePacket[];
  freshnessPolicy: SourceQualityFreshnessPolicy;
  judgeClient?: DeepDiveSourceQualityJudgeClient;
}): Promise<DeepDiveSourceQualityJudgeVerdict[]> {
  if (options.packets.length === 0) return [];
  const model = DEFAULT_MODEL;
  const payload = buildJudgePayload({
    category: options.category,
    slug: options.slug,
    trendTitle: options.trendTitle,
    trendDescription: options.trendDescription,
    packets: options.packets,
    freshnessPolicy: options.freshnessPolicy,
  });
  const judgeClient = options.judgeClient || new AnthropicDeepDiveSourceJudgeClient();
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_LLM_ATTEMPTS; attempt += 1) {
    try {
      const text = await judgeClient.judge({
        model,
        system: SOURCE_QUALITY_JUDGE_SYSTEM_PROMPT,
        payload,
      });
      return normalizeJudgeVerdicts(text, options.packets);
    } catch (error) {
      lastError = error;
      if (attempt < MAX_LLM_ATTEMPTS) {
        await sleep(500 * attempt);
      }
    }
  }
  const message = lastError instanceof Error ? lastError.message : "unknown LLM judge failure";
  throw new Error(message);
}

function applyJudgeOverrides(options: {
  decisions: Array<{
    item: VisibleDeepDiveSourceItem;
    url: string;
    decision: DeepDiveSourceDecision;
  }>;
  judged: DeepDiveSourceQualityJudgeVerdict[];
}): Map<string, DeepDiveSourceAction> {
  const deterministicByKey = new Map(
    options.decisions.map((item) => [
      sourceQualityDecisionKey(item.item.path, item.url),
      item.decision,
    ])
  );
  const overrides = new Map<string, DeepDiveSourceAction>();
  for (const item of options.judged) {
    const key = sourceQualityDecisionKey(item.path, item.url);
    const deterministic = deterministicByKey.get(key);
    const relevance = item.relevance?.toLowerCase();
    const freshnessBasis = item.freshnessBasis?.toLowerCase();
    const deterministicFreshnessFailed = deterministic?.freshness.passes === false;
    const llmResolvedMissingFreshness =
      deterministicFreshnessFailed &&
      item.action === "keep" &&
      (freshnessBasis === "published" || freshnessBasis === "updated") &&
      !/\b(stale|missing|no reliable|undated|before cutoff|before the cutoff|old date)\b/i.test(
        item.reason
      );
    const reviewCanAutoKeep =
      item.action === "review" &&
      deterministic?.action !== "remove" &&
      deterministic?.freshness.passes === true &&
      item.claimSupported !== false &&
      relevance !== "weak" &&
      relevance !== "irrelevant" &&
      !reasonHasHardFailureLanguage(item.reason);
    const invalidKeepDueFreshness =
      deterministicFreshnessFailed &&
      item.action === "keep" &&
      !llmResolvedMissingFreshness;
    const hasDirectPartialSupport =
      item.action === "remove" &&
      deterministic?.action !== "remove" &&
      deterministic?.freshness.passes === true &&
      (relevance === "direct" ||
        relevance === "market-context" ||
        relevance === "product-example") &&
      (item.supportedAtoms?.length || 0) > 0 &&
      !reasonHasNonFreshnessHardFailureLanguage(item.reason) &&
      (!reasonHasFreshnessFailureLanguage(item.reason) ||
        deterministic.freshness.passes === true);
    const action =
      deterministic?.action === "remove"
        ? "remove"
        : hasDirectPartialSupport
          ? "keep"
        : invalidKeepDueFreshness
          ? "remove"
        : item.action === "review"
          ? reviewCanAutoKeep
            ? "keep"
            : "remove"
          : item.action;
    overrides.set(key, action);
  }
  return overrides;
}

function shouldApplyClaimEditForPath(path: string): boolean {
  return path.startsWith("marketDynamics.metrics[");
}

function buildClaimEdits(options: {
  decisions: Array<{
    item: VisibleDeepDiveSourceItem;
    url: string;
    decision: DeepDiveSourceDecision;
  }>;
  judged: DeepDiveSourceQualityJudgeVerdict[];
  overrides?: Map<string, DeepDiveSourceAction>;
}): Map<string, DeepDiveSourceClaimEdit> | undefined {
  if (options.judged.length === 0) return undefined;
  const globallySupported = new Set<string>();
  for (const verdict of options.judged) {
    const key = sourceQualityDecisionKey(verdict.path, verdict.url);
    const finalAction = options.overrides?.get(key) || verdict.action;
    if (finalAction !== "keep") continue;
    for (const atom of verdict.supportedAtoms || []) {
      globallySupported.add(atom.toLowerCase());
    }
  }
  const pathState = new Map<
    string,
    {
      supported: Set<string>;
      unsupported: Set<string>;
      replacement?: string;
    }
  >();
  for (const verdict of options.judged) {
    if (!shouldApplyClaimEditForPath(verdict.path)) continue;
    const key = sourceQualityDecisionKey(verdict.path, verdict.url);
    const finalAction = options.overrides?.get(key) || verdict.action;
    const state =
      pathState.get(verdict.path) ||
      {
        supported: new Set<string>(),
        unsupported: new Set<string>(),
      };
    if (finalAction === "keep") {
      for (const atom of verdict.supportedAtoms || []) {
        state.supported.add(atom.toLowerCase());
      }
    }
    for (const atom of verdict.unsupportedAtoms || []) {
      state.unsupported.add(atom);
    }
    if (!state.replacement && verdict.replacementClaim?.trim()) {
      state.replacement = verdict.replacementClaim.trim();
    }
    pathState.set(verdict.path, state);
  }

  const edits = new Map<string, DeepDiveSourceClaimEdit>();
  for (const [path, state] of pathState) {
    const unsupportedAtoms = [...state.unsupported].filter(
      (atom) =>
        !state.supported.has(atom.toLowerCase()) &&
        !globallySupported.has(atom.toLowerCase())
    );
    if (unsupportedAtoms.length > 0) {
      edits.set(path, {
        unsupportedAtoms,
        replacementText: state.replacement,
      });
    }
  }
  return edits.size > 0 ? edits : undefined;
}

function summarizeDecisions(
  decisions: DeepDiveSourceQualityGateResult<unknown>["decisions"]
): DeepDiveSourceQualityMetadata["decisions"] {
  return decisions.map((item) => ({
    path: item.path,
    title: item.title,
    role: item.role,
    url: item.url,
    action: item.action,
    reasons: item.reasons,
    freshness: item.freshness,
    urlClass: item.urlClass,
  }));
}

function attachSourceQualityMetadata<T>(
  data: T,
  metadata: DeepDiveSourceQualityMetadata
): T {
  const target = getDeepDivePayloadData(data);
  if (isRecord(target)) {
    (target as Record<string, unknown>).sourceQuality = metadata;
  }
  return data;
}

export async function runDeepDiveSourceQualityGate<T>(
  options: DeepDiveSourceQualityGateOptions<T>
): Promise<DeepDiveSourceQualityGateResult<T>> {
  const useLlm = options.useLlm ?? true;
  const attachMetadata = options.attachMetadata ?? true;
  const trendTitle = options.trendTitle || trendTitleFromPayload(options.payload, options.slug);
  const trendDescription =
    options.trendDescription || trendDescriptionFromPayload(options.payload);
  const freshnessPolicy = resolveSourceQualityFreshnessPolicy(options);
  const initialCitationIntegrity = normalizeDeepDiveCitationIntegrity(options.payload);
  const payloadForGate = initialCitationIntegrity.data;
  const initialVisibleSourceCount = countVisibleDeepDiveSources(payloadForGate);
  const articlesByUrl = new Map<string, EvidenceArticleRecord>(
    options.articlesByUrl || []
  );
  const collectedArticlesByUrl = await collectArticleRecordsForPayload(
    options.category,
    payloadForGate,
    {
      fetchMissing: options.fetchMissing ?? true,
      useEvidenceDb: options.useEvidenceDb ?? false,
    }
  );
  for (const [url, article] of collectedArticlesByUrl) {
    if (!articlesByUrl.has(url)) articlesByUrl.set(url, article);
  }
  const decisions = initialDecisions(payloadForGate, {
    trendTitle,
    trendDescription,
    articlesByUrl,
    policy: freshnessPolicy,
  });
  const deterministicCounts = countActions(decisions);
  let judged: DeepDiveSourceQualityJudgeVerdict[] = [];
  let warning: DeepDiveSourceQualityMetadata["warning"];
  let overrides: Map<string, DeepDiveSourceAction> | undefined;

  if (useLlm && decisions.length > 0) {
    try {
      const packets = await buildSourcePackets({
        category: options.category,
        trendTitle,
        trendDescription,
        decisions,
        articlesByUrl,
      });
      judged = await judgeAllSources({
        category: options.category,
        slug: options.slug,
        trendTitle,
        trendDescription,
        packets,
        freshnessPolicy,
        judgeClient: options.judgeClient,
      });
      overrides = applyJudgeOverrides({ decisions, judged });
    } catch (error) {
      warning = {
        code: "llm-judge-unavailable",
        message:
          error instanceof Error
            ? error.message
            : "LLM judge failed; deterministic source gate was used.",
      };
    }
  }
  const claimEdits = buildClaimEdits({ decisions, judged, overrides });

  const result = applyDeepDiveSourceQuality(payloadForGate, {
    trendTitle,
    trendDescription,
    articlesByUrl,
    policy: {
      minFreshnessDate: freshnessPolicy.minFreshnessDate,
      keepReviewSources: true,
      decisionOverrides: overrides,
      claimEdits,
    },
  });
  const finalCitationIntegrity = normalizeDeepDiveCitationIntegrity(result.data);
  const finalVisibleSourceCount = countVisibleDeepDiveSources(finalCitationIntegrity.data);
  const finalDecisions = result.decisions.map((item) => ({
    path: item.path,
    title: item.title,
    role: item.role,
    url: item.url,
    action: item.decision.action,
    reasons: item.decision.reasons,
    freshness: item.decision.freshness,
    urlClass: item.decision.urlClass,
  }));
  const report: DeepDiveSourceQualityMetadata = {
    status:
      finalVisibleSourceCount === 0 || finalCitationIntegrity.violations.length > 0
        ? "failed"
        : warning
          ? "warning"
          : "passed",
    generatedAtUtc: new Date().toISOString(),
    model: useLlm ? DEFAULT_MODEL : null,
    freshnessPolicy: sourceQualityFreshnessPolicySummary(freshnessPolicy),
    initialVisibleSourceCount,
    finalVisibleSourceCount,
    deterministic: deterministicCounts,
    llm: {
      attempted: useLlm && decisions.length > 0,
      judged: judged.length,
      keep: judged.filter((item) => item.action === "keep").length,
      review: judged.filter((item) => item.action === "review").length,
      remove: judged.filter((item) => item.action === "remove").length,
    },
    removedItemCount: result.removedItems.length,
    warning,
    citationIntegrity: {
      recoveredCount: initialCitationIntegrity.recovered.length,
      initialViolationCount: initialCitationIntegrity.violations.length,
      finalViolationCount: finalCitationIntegrity.violations.length,
      recovered: initialCitationIntegrity.recovered,
      violations: finalCitationIntegrity.violations,
    },
    decisions: summarizeDecisions(finalDecisions),
  };

  const data = attachMetadata
    ? attachSourceQualityMetadata(finalCitationIntegrity.data, report)
    : finalCitationIntegrity.data;

  return {
    data,
    report,
    decisions: finalDecisions,
    removedItems: result.removedItems,
    judged,
  };
}

export async function runDeepDiveSourceQualityGateOrThrow<T>(
  options: DeepDiveSourceQualityGateOptions<T>
): Promise<DeepDiveSourceQualityGateResult<T>> {
  const result = await runDeepDiveSourceQualityGate(options);
  if (
    result.report.finalVisibleSourceCount === 0 ||
    (result.report.citationIntegrity?.finalViolationCount || 0) > 0
  ) {
    throw new Error(
      `No acceptable fresh/relevant deep-dive sources for ${options.category}/${options.slug}`
    );
  }
  return result;
}
