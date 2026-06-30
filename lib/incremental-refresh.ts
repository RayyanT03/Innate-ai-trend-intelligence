/**
 * Weekly incremental refresh: proposes a small, bounded number of NEW candidate
 * cards per enabled section (never rewrites existing ones) using the Anthropic
 * SDK over fresh scraped evidence. Candidates land in the section's card pool
 * as "pending" for human review. Sections opt in via INCREMENTAL_REFRESH_SECTIONS;
 * the cron entry point is scripts/scheduled-refresh.ts.
 */
import Anthropic from "@anthropic-ai/sdk";
import crypto from "crypto";
import type { CitationMetadata, ManagedCard, HomeTrend, CardPool } from "@/types/home";

// --- Feature gate ---

export const INCREMENTAL_REFRESH_SECTIONS = new Set([
  // Beauty themes
  "sustained-themes",
  "emerging-themes",
  // Beauty categories (C1-C7)
  "fragrance",
  "ingredients-formulation",
  "packaging-vessel",
  "consumer-mindset",
  "retail-intelligence",
  "product-trends",
  "social-cultural",
  // Home themes
  "sustained-themes", // shared ID with beauty
  "emerging-themes", // shared ID with beauty
  // Home categories (C1-C9)
  "colour-aesthetics",
  "interior-lifestyle",
  "fragrance-scent",
  "vessel-packaging",
  // "consumer-mindset" already listed
  // "retail-intelligence" already listed
  "trade-shows",
  // "product-trends" already listed
  // "social-cultural" already listed
]);

export function isIncrementalRefreshEnabled(sectionId: string): boolean {
  return INCREMENTAL_REFRESH_SECTIONS.has(sectionId);
}

// --- Refresh preamble ---

export const MIN_INCREMENTAL_REFRESH_SOURCE_URLS = 2;

export const INCREMENTAL_REFRESH_SOURCE_CONTRACT = `INCREMENTAL REFRESH SOURCE CONTRACT:
- Return at most 3 genuinely new signals.
- Every returned signal must include at least 2 distinct usable evidence URLs in its evidence array. Prefer 3-5 evidence URLs when available.
- The first evidence item should be the primary source; remaining evidence items should corroborate the same trend from separate article/report pages where possible.
- Prefer at least 2 distinct domains. Use specific article/report URLs, not homepages, search pages, tag pages, product listing pages, or generic publication front pages.
- A signal with only 1 usable source URL is not a real trend for this refresh. Do not return it.
- If no genuinely new signal meets this evidence bar, return []. Do not pad with weak trends.

FINAL OUTPUT FORMAT OVERRIDE:
- Return the final answer as a JSON array only.
- The first non-whitespace character must be [ and the last non-whitespace character must be ].
- Do not include prose, notes, reasoning, markdown fences, or a preamble outside the JSON array.`;

const REFRESH_PREAMBLE_TEMPLATE = `EXISTING AND RECENT CARDS FOR THIS CATEGORY:
[{{CURRENT_CARDS_JSON}}]

REFRESH INSTRUCTIONS: The cards above include promoted cards, visible pending cards, hidden cards, and queued back-pocket cards. Your job on this refresh is to:
1. Search for genuinely NEW signals not already captured above. Prioritise these.
2. Do not simply reword, rename, narrow, broaden, or repackage existing cards as new signals.
3. If nothing genuinely new has emerged since the last run, return an empty array []. This is fine — not every refresh will surface new intelligence.
4. Return up to 3 new signals.

Now run the following research:`;

function normalizeSourceUrlKey(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    const normalized = parsed.toString();
    return normalized.endsWith("/") ? normalized.slice(0, -1) : normalized;
  } catch {
    return url.trim().replace(/\/$/, "").toLowerCase();
  }
}

export function isUsableIncrementalSourceUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return ![
      "example.com",
      "www.example.com",
      "localhost",
      "127.0.0.1",
      "placeholder.com",
      "placeholder.co",
      "placehold.co",
    ].includes(host);
  } catch {
    return false;
  }
}

function pushUsableUrl(urls: string[], value: unknown) {
  if (isUsableIncrementalSourceUrl(value)) {
    urls.push(value.trim());
  }
}

function pushUrlArray(urls: string[], value: unknown) {
  if (!Array.isArray(value)) return;
  for (const item of value) {
    if (typeof item === "string") {
      pushUsableUrl(urls, item);
      continue;
    }
    if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      pushUsableUrl(urls, record.url);
      pushUsableUrl(urls, record.sourceUrl);
      pushUsableUrl(urls, record.source_url);
      pushUsableUrl(urls, record.articleUrl);
      pushUsableUrl(urls, record.article_url);
    }
  }
}

export function dedupeIncrementalSourceUrls(values: unknown[]): string[] {
  const urls: string[] = [];
  for (const value of values) {
    if (Array.isArray(value)) {
      pushUrlArray(urls, value);
    } else {
      pushUsableUrl(urls, value);
    }
  }

  const seen = new Set<string>();
  return urls.filter((url) => {
    const key = normalizeSourceUrlKey(url).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function getIncrementalRefreshSourceUrls(
  trend: Pick<HomeTrend, "sourceUrl" | "citationUrls">
): string[] {
  return dedupeIncrementalSourceUrls([
    trend.sourceUrl,
    ...(trend.citationUrls || []),
  ]);
}

export function getIncrementalRawTrendSourceUrls(
  trend: Record<string, unknown>
): string[] {
  return dedupeIncrementalSourceUrls([
    trend.sourceUrl,
    trend.source_url,
    trend.url,
    trend.articleUrl,
    trend.article_url,
    trend.citationUrls,
    trend.citation_urls,
    trend.citations,
    trend.sources,
    trend.urls,
    trend.evidence,
  ]);
}

function slugifyTrendTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const FUTURE_GENERATED_DATE_TOLERANCE_MS = 2 * 24 * 60 * 60 * 1000;
const GENERATED_DATE_MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function referenceDateMs(value?: string | Date): number {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value.getTime();
  }
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now();
}

function utcDateFromParts(
  year: number,
  month: number,
  day: number
): number | undefined {
  if (year < 2000 || year > 2030 || month < 1 || month > 12 || day < 1 || day > 31) {
    return undefined;
  }
  const timestamp = Date.UTC(year, month - 1, day);
  const date = new Date(timestamp);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return undefined;
  }
  return timestamp;
}

function parseExactGeneratedCitationDate(value: string): number | undefined {
  const trimmed = value.trim();
  const iso = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[T\s].*)?$/);
  if (iso) {
    return utcDateFromParts(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }

  const numeric = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (numeric) {
    const first = Number(numeric[1]);
    const second = Number(numeric[2]);
    const year = Number(numeric[3]);
    if (first > 12) return utcDateFromParts(year, second, first);
    if (second > 12) return utcDateFromParts(year, first, second);
    return undefined;
  }

  const monthFirst = trimmed.match(
    /^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/
  );
  if (monthFirst) {
    const month = GENERATED_DATE_MONTHS[monthFirst[1].replace(".", "").toLowerCase()];
    return month
      ? utcDateFromParts(Number(monthFirst[3]), month, Number(monthFirst[2]))
      : undefined;
  }

  const dayFirst = trimmed.match(/^(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{4})$/);
  if (dayFirst) {
    const month = GENERATED_DATE_MONTHS[dayFirst[2].replace(".", "").toLowerCase()];
    return month
      ? utcDateFromParts(Number(dayFirst[3]), month, Number(dayFirst[1]))
      : undefined;
  }

  return undefined;
}

export function normalizeGeneratedCitationDate(
  value: unknown,
  now?: string | Date
): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || /^\d{4}$/.test(trimmed)) {
    return undefined;
  }
  const parsed = parseExactGeneratedCitationDate(trimmed);
  if (parsed === undefined) return undefined;
  if (parsed > referenceDateMs(now) + FUTURE_GENERATED_DATE_TOLERANCE_MS) {
    return undefined;
  }
  return new Date(parsed).toISOString();
}

export function citationMetadataFromGeneratedEvidence(
  evidence: unknown,
  now?: string | Date
): CitationMetadata[] {
  if (!Array.isArray(evidence)) return [];
  const metadata: CitationMetadata[] = [];
  const seen = new Set<string>();

  for (const item of evidence) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const urls = dedupeIncrementalSourceUrls([
      record.url,
      record.sourceUrl,
      record.source_url,
      record.articleUrl,
      record.article_url,
    ]);
    const url = urls[0];
    if (!url || seen.has(normalizeSourceUrlKey(url).toLowerCase())) continue;
    const normalizedDate = normalizeGeneratedCitationDate(
      record.date ||
        record.timestamp ||
        record.publishedAt ||
        record.published_at ||
        record.effectiveDate ||
        record.effective_date,
      now
    );
    if (!normalizedDate) continue;
    seen.add(normalizeSourceUrlKey(url).toLowerCase());
    metadata.push({
      url,
      title:
        typeof record.title === "string" && record.title.trim()
          ? record.title.trim()
          : undefined,
      source:
        typeof record.source === "string" && record.source.trim()
          ? record.source.trim()
          : undefined,
      publishedAt: normalizedDate,
      effectiveDate: normalizedDate,
      dateConfidence: "high",
      fetchStatus: "resolved",
    });
  }

  return metadata;
}

function extractProofSummary(
  trend: Record<string, unknown>
): HomeTrend["proofSummary"] | undefined {
  if (!Array.isArray(trend.evidence)) return undefined;
  const proof = trend.evidence
    .filter((item): item is Record<string, unknown> =>
      Boolean(item && typeof item === "object")
    )
    .map((item) => ({
      type: "evidence",
      claim: String(item.finding || item.extract || item.claim || item.summary || ""),
      source: String(item.source || ""),
      timestamp: String(item.date || item.timestamp || ""),
    }))
    .filter((item) => item.claim || item.source || item.timestamp);
  return proof.length > 0 ? proof : undefined;
}

export interface IncrementalRefreshSourceDecision {
  title: string;
  sourceCount: number;
  urls: string[];
  accepted: boolean;
  reason?: string;
  freshnessChecked?: boolean;
  freshnessCutoffDate?: string;
  freshnessWindowDays?: number;
  freshSourceCount?: number;
  freshUrls?: string[];
  staleUrls?: string[];
}

export function getIncrementalRefreshRawTrends(
  parsed: unknown
): Record<string, unknown>[] {
  const raw = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>).trends ??
        (parsed as Record<string, unknown>).signals ??
        (parsed as Record<string, unknown>).results ??
        []
      : [];

  return Array.isArray(raw)
    ? raw.filter((item): item is Record<string, unknown> =>
        Boolean(item && typeof item === "object")
      )
    : [];
}

export function normalizeIncrementalRefreshRawTrends(
  rawTrends: Record<string, unknown>[]
): {
  trends: HomeTrend[];
  decisions: IncrementalRefreshSourceDecision[];
} {
  const decisions: IncrementalRefreshSourceDecision[] = [];
  const trends = rawTrends.map((trend) => {
    const title = String(trend.trend_name || trend.title || "Untitled");
    const urls = getIncrementalRawTrendSourceUrls(trend);
    const firstEvidenceSource =
      Array.isArray(trend.evidence) && trend.evidence[0] && typeof trend.evidence[0] === "object"
        ? String((trend.evidence[0] as Record<string, unknown>).source || "")
        : "";
    decisions.push({
      title,
      sourceCount: urls.length,
      urls,
      accepted: urls.length >= MIN_INCREMENTAL_REFRESH_SOURCE_URLS,
      reason:
        urls.length >= MIN_INCREMENTAL_REFRESH_SOURCE_URLS
          ? undefined
          : `requires at least ${MIN_INCREMENTAL_REFRESH_SOURCE_URLS} usable source URLs`,
    });
    return {
      title,
      description: String(trend.summary || trend.description || ""),
      source: String(trend.source || firstEvidenceSource || "Research"),
      sourceUrl: urls[0],
      citationUrls: urls,
      citationMetadata: citationMetadataFromGeneratedEvidence(trend.evidence),
      imageUrl: String(trend.image_url || trend.imageUrl || ""),
      imageAlt: String(trend.title || trend.trend_name || ""),
      slug: slugifyTrendTitle(title),
      horizon: String(trend.temporal_tier || trend.horizon || ""),
      confidence: String(trend.confidence || "Medium"),
      proofSummary: extractProofSummary(trend),
      whyItMatters: trend.so_what ? String(trend.so_what) : undefined,
    };
  });

  return { trends, decisions };
}

export function filterIncrementalRefreshTrendsBySourceCount<T extends HomeTrend>(
  trends: T[]
): {
  accepted: T[];
  rejected: T[];
  decisions: IncrementalRefreshSourceDecision[];
} {
  const accepted: T[] = [];
  const rejected: T[] = [];
  const decisions = trends.map((trend) => {
    const urls = getIncrementalRefreshSourceUrls(trend);
    const decision: IncrementalRefreshSourceDecision = {
      title: trend.title,
      sourceCount: urls.length,
      urls,
      accepted: urls.length >= MIN_INCREMENTAL_REFRESH_SOURCE_URLS,
      reason:
        urls.length >= MIN_INCREMENTAL_REFRESH_SOURCE_URLS
          ? undefined
          : `requires at least ${MIN_INCREMENTAL_REFRESH_SOURCE_URLS} usable source URLs`,
    };
    if (decision.accepted) {
      accepted.push({
        ...trend,
        sourceUrl: urls[0],
        citationUrls: urls,
      });
    } else {
      rejected.push(trend);
    }
    return decision;
  });
  return { accepted, rejected, decisions };
}

export function mergeIncrementalHydratedMediaPreservingEvidence<T extends HomeTrend>(
  canonicalTrends: T[],
  hydratedTrends: T[]
): T[] {
  return hydratedTrends.map((hydrated, index) => {
    const canonical = canonicalTrends[index];
    if (!canonical) return hydrated;
    return {
      ...hydrated,
      source: canonical.source,
      sourceUrl: canonical.sourceUrl,
      citationUrls: canonical.citationUrls,
      proofSummary: canonical.proofSummary ?? hydrated.proofSummary,
    };
  });
}

export function buildIncrementalRefreshPrompt({
  preamble,
  basePrompt,
}: {
  preamble?: string;
  basePrompt: string;
}): string {
  return [preamble, basePrompt, INCREMENTAL_REFRESH_SOURCE_CONTRACT]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join("\n\n");
}

export function buildCardSummaryForRefresh(cards: ManagedCard[]): string {
  const summary = cards.map((c) => ({
    trend_name: c.title,
    summary: c.description,
    card_status: c.status,
    temporal_tier: c.horizon || "unknown",
    confidence: c.confidence || "Medium",
    evidence_count: getIncrementalRefreshSourceUrls(c).length,
  }));
  return JSON.stringify(summary, null, 2);
}

export function buildRefreshPreamble(cards: ManagedCard[]): string {
  const summaryJson = buildCardSummaryForRefresh(cards);
  return REFRESH_PREAMBLE_TEMPLATE.replace("{{CURRENT_CARDS_JSON}}", summaryJson);
}

// --- Anthropic streaming refresh runner ---

export function parseJsonFromText(text: string | null | undefined): unknown {
  if (!text) return null;
  const trimmed = text.trim();
  const fenced = trimmed.match(/```json\s*([\s\S]*?)\s*```/i)?.[1]?.trim();
  const candidates = [fenced, trimmed].filter(
    (value): value is string => Boolean(value)
  );

  const arrayStart = trimmed.indexOf("[");
  const arrayEnd = trimmed.lastIndexOf("]");
  if (arrayStart >= 0 && arrayEnd > arrayStart) {
    candidates.push(trimmed.slice(arrayStart, arrayEnd + 1).trim());
  }
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) {
    candidates.push(trimmed.slice(start, end + 1).trim());
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      continue;
    }
  }
  return null;
}

export interface IncrementalRefreshResult {
  outputText: string;
  parsed: unknown;
  latencyMs: number;
  estimatedCostUsd: number | null;
  usage: Anthropic.Messages.Usage | null;
}

export async function runIncrementalRefresh(args: {
  prompt: string;
  model?: string;
  maxTokens?: number;
  tools?: ("web_search" | "web_fetch")[];
}): Promise<IncrementalRefreshResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY is required for incremental refresh.");
  }

  const model = args.model || "claude-sonnet-4-6";
  const maxTokens = args.maxTokens || 12_000;
  const started = performance.now();

  const client = new Anthropic({ apiKey });

  const toolDefs: Anthropic.Tool[] = [];
  if (args.tools?.includes("web_search")) {
    toolDefs.push({
      type: "web_search_20250305",
      name: "web_search",
    } as unknown as Anthropic.Tool);
  }
  if (args.tools?.includes("web_fetch")) {
    toolDefs.push({
      type: "web_fetch_20260209",
      name: "web_fetch",
    } as unknown as Anthropic.Tool);
  }

  const stream = await client.messages.stream({
    model,
    max_tokens: maxTokens,
    messages: [{ role: "user", content: args.prompt }],
    ...(toolDefs.length > 0 ? { tools: toolDefs } : {}),
  });

  let text = "";
  stream.on("text", (delta) => {
    text += delta;
  });

  const finalMessage = await stream.finalMessage();
  const outputText =
    (finalMessage.content ?? [])
      .filter(
        (block): block is Anthropic.TextBlock => block?.type === "text"
      )
      .map((block) => block.text ?? "")
      .join("\n")
      .trim() || text.trim();

  const usage = finalMessage.usage ?? null;
  const serverToolUse = (usage as unknown as Record<string, unknown> | null)?.server_tool_use as
    | { web_search_requests?: number; web_fetch_requests?: number }
    | undefined;
  const estimatedCostUsd = usage
    ? (usage.input_tokens / 1_000_000) * 3 +
      (usage.output_tokens / 1_000_000) * 15 +
      (serverToolUse
        ? (serverToolUse.web_search_requests ?? 0) * 0.01 +
          (serverToolUse.web_fetch_requests ?? 0) * 0.01
        : 0)
    : null;

  return {
    outputText,
    parsed: parseJsonFromText(outputText),
    latencyMs: Math.round(performance.now() - started),
    estimatedCostUsd,
    usage,
  };
}

export async function repairIncrementalRefreshJson(args: {
  outputText: string;
  model?: string;
  maxTokens?: number;
}): Promise<IncrementalRefreshResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY is required for incremental refresh JSON repair.");
  }

  const model = args.model || "claude-sonnet-4-6";
  const maxTokens = args.maxTokens || 4_000;
  const started = performance.now();
  const client = new Anthropic({ apiKey });
  const repairPrompt = `${INCREMENTAL_REFRESH_SOURCE_CONTRACT}

The text below came from an incremental refresh attempt, but it was not valid JSON. Convert only explicitly supported candidate signals from the text into the required JSON array. Do not invent URLs or sources. If the text does not explicitly include at least ${MIN_INCREMENTAL_REFRESH_SOURCE_URLS} usable URLs for a candidate, omit it. If no candidate qualifies, return [].

TEXT TO CONVERT:
${args.outputText}`;

  const message = await client.messages.create({
    model,
    max_tokens: maxTokens,
    messages: [{ role: "user", content: repairPrompt }],
  });
  const outputText = (message.content ?? [])
    .filter((block): block is Anthropic.TextBlock => block?.type === "text")
    .map((block) => block.text ?? "")
    .join("\n")
    .trim();
  const usage = message.usage ?? null;
  const estimatedCostUsd = usage
    ? (usage.input_tokens / 1_000_000) * 3 +
      (usage.output_tokens / 1_000_000) * 15
    : null;

  return {
    outputText,
    parsed: parseJsonFromText(outputText),
    latencyMs: Math.round(performance.now() - started),
    estimatedCostUsd,
    usage,
  };
}

// --- Card conversion helpers ---

export function trendToManagedCard(
  trend: HomeTrend,
  opts: {
    status: ManagedCard["status"];
    refreshBatchId: string;
    refreshType: ManagedCard["refreshType"];
  }
): ManagedCard {
  return {
    ...trend,
    cardId: crypto.randomUUID(),
    status: opts.status,
    addedAt: new Date().toISOString(),
    refreshBatchId: opts.refreshBatchId,
    refreshType: opts.refreshType,
  };
}

export function buildSectionFromPool(
  pool: CardPool
): import("@/types/home").HomeTrendSection {
  const promoted = pool.cards
    .filter((c) => c.status === "promoted")
    .sort((a, b) => new Date(a.addedAt).getTime() - new Date(b.addedAt).getTime());
  return {
    id: pool.sectionMeta.id,
    title: pool.sectionMeta.title,
    subtitle: pool.sectionMeta.subtitle,
    variant: pool.sectionMeta.variant,
    trends: promoted,
    ...(pool.imageQualityCache
      ? { imageQualityCache: pool.imageQualityCache }
      : {}),
  };
}
