import { createHash } from "crypto";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { JSDOM, VirtualConsole } from "jsdom";
import Anthropic from "@anthropic-ai/sdk";
import {
  DEFAULT_STRUCTURED_GENERATION_MODEL,
  getOpenAIClient,
} from "@/lib/openai";
import { deriveSourceLabelFromUrl } from "@/lib/image-sourcing";
import { getArticlesByUrls, type EvidenceArticleRecord } from "@/lib/trend-evidence";
import { isApprovedSourceUrl, normalizeSourceName } from "@/lib/sources";

// Bump this whenever citation fetch normalization changes enough that older cache
// entries would produce stale or misleading deep-dive reruns/debug traces.
const CITATION_FETCH_CACHE_SCHEMA_VERSION = 2;

export type SupplementalSearchProvider = "anthropic" | "openai" | "perplexity";

export interface SupplementalEvidenceOptions {
  category: "home" | "beauty";
  trendTitle: string;
  searchQuery?: string;
  provider?: SupplementalSearchProvider;
  maxUrls?: number;
  approvedOnly?: boolean;
  domainHints?: string[];
}

export interface SupplementalEvidenceRejectedUrl {
  url: string;
  reason: string;
}

export interface SupplementalEvidenceResult {
  provider: SupplementalSearchProvider;
  rawUrls: string[];
  records: EvidenceArticleRecord[];
  rejectedUrls: SupplementalEvidenceRejectedUrl[];
}

let anthropicSupplementalClient: Anthropic | null = null;

function getAnthropicSupplementalClient(): Anthropic {
  if (!anthropicSupplementalClient) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey || apiKey === "your-api-key-here") {
      throw new Error("ANTHROPIC_API_KEY is not configured in .env.local");
    }
    anthropicSupplementalClient = new Anthropic({ apiKey });
  }
  return anthropicSupplementalClient;
}

function uniq<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function extractUrlsFromText(content: string | undefined): string[] {
  if (!content) {
    return [];
  }

  try {
    const parsed = JSON.parse(content);
    if (Array.isArray(parsed)) {
      return parsed.filter((value): value is string => typeof value === "string");
    }
    if (parsed && typeof parsed === "object") {
      const urls = (parsed.urls || parsed.citationUrls || []) as unknown[];
      if (Array.isArray(urls)) {
        return urls.filter((value): value is string => typeof value === "string");
      }
    }
  } catch {
    // Fall through to regex extraction.
  }

  const urlRegex = /https?:\/\/[^\s"'<>\])+,]+/g;
  return content.match(urlRegex) || [];
}

function normalizeCandidateUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) {
    return "";
  }

  if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) {
    return "";
  }

  const duplicateHostMatch = trimmed.match(/^https:\/\/([^/]+)\/https?:\/\/(.+)$/i);
  if (duplicateHostMatch) {
    return `https://${duplicateHostMatch[2]}`;
  }

  const prefixedHostMatch = trimmed.match(/^https:\/\/([^/]+)\/www\.([^/]+)\/(.+)$/i);
  if (prefixedHostMatch) {
    return `https://www.${prefixedHostMatch[2]}/${prefixedHostMatch[3]}`;
  }

  return trimmed;
}

async function searchWithPerplexity(
  prompt: string,
  domainHints: string[]
): Promise<string[]> {
  const apiKey = process.env.PERPLEXITY_API_KEY;
  if (!apiKey) {
    return [];
  }

  const requestBody: Record<string, unknown> = {
    model: "sonar",
    messages: [{ role: "user", content: prompt }],
    return_related_questions: false,
  };

  if (domainHints.length > 0) {
    requestBody.search_domain_filter = domainHints.slice(0, 10);
  }

  const response = await fetch("https://api.perplexity.ai/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(requestBody),
    signal: AbortSignal.timeout(20_000),
  });

  if (!response.ok) {
    throw new Error(`Perplexity supplemental search failed: ${response.status}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;
  const citations = Array.isArray(data.citations) ? data.citations : [];
  return uniq(
    [...extractUrlsFromText(content), ...citations]
      .map((url) => normalizeCandidateUrl(url))
      .filter(Boolean)
  );
}

function extractOpenAIResponsesUrls(response: unknown): string[] {
  const urls: string[] = [];
  const outputText = (response as { output_text?: string } | null)?.output_text;
  urls.push(...extractUrlsFromText(outputText));

  const output = (response as { output?: unknown[] } | null)?.output;
  if (!Array.isArray(output)) {
    return uniq(urls.map((url) => normalizeCandidateUrl(url)).filter(Boolean));
  }

  for (const item of output) {
    const content = (item as { content?: unknown[] } | null)?.content;
    if (!Array.isArray(content)) {
      continue;
    }
    for (const block of content) {
      const text =
        (block as { text?: string } | null)?.text ||
        (block as { output_text?: string } | null)?.output_text;
      urls.push(...extractUrlsFromText(text));

      const annotations = (block as { annotations?: unknown[] } | null)?.annotations;
      if (!Array.isArray(annotations)) {
        continue;
      }
      for (const annotation of annotations) {
        const url = (annotation as { url?: string } | null)?.url;
        if (typeof url === "string") {
          urls.push(url);
        }
      }
    }
  }

  return uniq(urls.map((url) => normalizeCandidateUrl(url)).filter(Boolean));
}

async function searchWithOpenAI(
  prompt: string,
  maxUrls: number
): Promise<string[]> {
  const openai = getOpenAIClient();
  const response = await (openai.responses as unknown as {
    create: (params: Record<string, unknown>) => Promise<unknown>;
  }).create({
    model: "gpt-5.4",
    tools: [{ type: "web_search_preview" }],
    input: [
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text: `${prompt}\n\nReturn only a JSON object: {"urls":["https://..."]}`,
          },
        ],
      },
    ],
    max_output_tokens: 1200,
    text: { format: { type: "text" } },
    store: true,
  });

  return extractOpenAIResponsesUrls(response).slice(0, maxUrls * 2);
}

async function searchWithAnthropic(
  prompt: string,
  maxUrls: number,
  domainHints: string[]
): Promise<string[]> {
  const anthropic = getAnthropicSupplementalClient();
  const tool: Anthropic.Messages.WebSearchTool20250305 = {
    type: "web_search_20250305",
    name: "web_search",
    max_uses: 3,
  };

  if (domainHints.length > 0) {
    tool.allowed_domains = domainHints.slice(0, 10);
  }

  const domainHintText =
    domainHints.length > 0
      ? `\n\nPrioritize these approved domains when available: ${domainHints.join(", ")}.`
      : "";
  const request = {
    model:
      process.env.ANTHROPIC_SUPPLEMENTAL_SEARCH_MODEL ||
      DEFAULT_STRUCTURED_GENERATION_MODEL,
    max_tokens: 1200,
    temperature: 0,
    system:
      "Use web search for current URLs when needed. Return only a JSON object: {\"urls\":[\"https://...\"]}.",
    messages: [
      {
        role: "user" as const,
        content: `${prompt}${domainHintText}\n\nReturn up to ${maxUrls} URLs.`,
      },
    ],
    tools: [tool],
  };

  let response: Anthropic.Message;
  try {
    response = await anthropic.messages.create(request);
  } catch (error) {
    const inaccessibleDomainError =
      error instanceof Error &&
      /domains are not accessible to our user agent/i.test(error.message);
    if (!tool.allowed_domains || !inaccessibleDomainError) {
      throw error;
    }
    const retryTool = { ...tool };
    delete retryTool.allowed_domains;
    response = await anthropic.messages.create({
      ...request,
      tools: [retryTool],
    });
  }

  const content = response.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n");

  return extractUrlsFromText(content).slice(0, maxUrls * 2);
}

function getSearchPrompt(
  options: SupplementalEvidenceOptions,
  maxUrls: number
): string {
  const query = options.searchQuery || options.trendTitle;
  return `Find up to ${maxUrls} real article URLs that materially support the trend "${options.trendTitle}" for the ${options.category} category.

Search focus: ${query}

Rules:
- Return only real article URLs, not category pages, product pages, collection pages, or social profile pages
- Prefer editorial, market, retailer, or trade-analysis coverage over thin campaign pages
- URLs must materially support the trend, not just mention a tangential topic
- Do not invent or guess URLs`;
}

function extractMetaContent(document: Document, selectors: string[]): string {
  for (const selector of selectors) {
    const value =
      document.querySelector(selector)?.getAttribute("content") ||
      document.querySelector(selector)?.getAttribute("datetime") ||
      document.querySelector(selector)?.textContent ||
      "";
    const trimmed = value.trim();
    if (trimmed) {
      return trimmed;
    }
  }
  return "";
}

function resolveAbsoluteUrl(pageUrl: string, candidate: string): string {
  const trimmed = candidate.trim();
  if (!trimmed) {
    return "";
  }
  try {
    return normalizeCandidateUrl(new URL(trimmed, pageUrl).toString());
  } catch {
    return "";
  }
}

function extractJsonLdDates(document: Document): string[] {
  const values: string[] = [];
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    const raw = script.textContent?.trim();
    if (!raw) {
      continue;
    }
    try {
      const parsed = JSON.parse(raw) as unknown;
      const stack = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (stack.length > 0) {
        const next = stack.pop();
        if (!next || typeof next !== "object") {
          continue;
        }
        const candidate = next as Record<string, unknown>;
        const dateValue =
          candidate.datePublished || candidate.dateCreated || candidate.dateModified;
        if (typeof dateValue === "string" && dateValue.trim()) {
          values.push(dateValue.trim());
        }
        for (const value of Object.values(candidate)) {
          if (value && typeof value === "object") {
            stack.push(value);
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD.
    }
  }
  return values;
}

function normalizeDiscoveredDate(value: string | undefined): string {
  if (!value) {
    return "";
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }
  const direct = Date.parse(trimmed);
  if (!Number.isNaN(direct)) {
    return new Date(direct).toISOString();
  }

  const monthYear = trimmed.match(
    /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{4})\b/i
  );
  if (monthYear) {
    const parsed = Date.parse(`${monthYear[1]} 1, ${monthYear[2]}`);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }

  const yearMonthDay = trimmed.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (yearMonthDay) {
    const parsed = Date.parse(
      `${yearMonthDay[1]}-${yearMonthDay[2].padStart(2, "0")}-${yearMonthDay[3].padStart(2, "0")}T00:00:00.000Z`
    );
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }

  const yearMonth = trimmed.match(/\b(20\d{2})[-/](\d{1,2})\b/);
  if (yearMonth) {
    const parsed = Date.parse(
      `${yearMonth[1]}-${yearMonth[2].padStart(2, "0")}-01T00:00:00.000Z`
    );
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }

  const yearOnly = trimmed.match(/\b(20\d{2})\b/);
  if (yearOnly) {
    const parsed = Date.parse(`${yearOnly[1]}-01-01T00:00:00.000Z`);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }

  return "";
}

function extractDateFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return normalizeDiscoveredDate(parsed.pathname) || normalizeDiscoveredDate(parsed.search);
  } catch {
    return "";
  }
}

function extractArticleImageUrls(document: Document, pageUrl: string): string[] {
  const candidates = new Set<string>();

  const metaCandidates = [
    extractMetaContent(document, ['meta[property="og:image"]']),
    extractMetaContent(document, ['meta[name="twitter:image"]']),
    extractMetaContent(document, ['meta[property="og:image:url"]']),
  ];

  for (const value of metaCandidates) {
    const absolute = resolveAbsoluteUrl(pageUrl, value);
    if (absolute) {
      candidates.add(absolute);
    }
  }

  const scopes = [
    document.querySelector("article"),
    document.querySelector("main"),
    document.body,
  ].filter(Boolean) as Element[];

  for (const scope of scopes) {
    for (const image of scope.querySelectorAll("img")) {
      const rawValues = [
        image.getAttribute("src"),
        image.getAttribute("data-src"),
        image.getAttribute("data-lazy-src"),
        image.getAttribute("data-original"),
      ].filter(Boolean) as string[];

      const srcset =
        image.getAttribute("srcset") ||
        image.getAttribute("data-srcset") ||
        image.getAttribute("data-lazy-srcset") ||
        "";
      if (srcset) {
        rawValues.push(
          ...srcset
            .split(",")
            .map((entry) => entry.trim().split(/\s+/)[0] || "")
            .filter(Boolean)
        );
      }

      for (const value of rawValues) {
        const absolute = resolveAbsoluteUrl(pageUrl, value);
        if (absolute) {
          candidates.add(absolute);
        }
      }
    }
  }

  return [...candidates].slice(0, 8);
}

function normalizeFetchedRecord(
  url: string,
  html: string,
  category: "home" | "beauty"
): EvidenceArticleRecord | null {
  // We only read meta tags / JSON-LD here, not CSS. A bare VirtualConsole
  // swallows the "Could not parse CSS stylesheet" noise jsdom emits for the
  // malformed CSS common on fetched third-party pages (mirrors source-audit.ts).
  const dom = new JSDOM(html, { virtualConsole: new VirtualConsole() });
  const { document } = dom.window;
  const title = extractMetaContent(document, [
    'meta[property="og:title"]',
    'meta[name="twitter:title"]',
    "title",
  ]);
  const description = extractMetaContent(document, [
    'meta[name="description"]',
    'meta[property="og:description"]',
  ]);
  const publishedAt = extractMetaContent(document, [
    'meta[property="article:published_time"]',
    'meta[name="article:published_time"]',
    'meta[name="parsely-pub-date"]',
    'meta[name="publish-date"]',
    'meta[name="publication_date"]',
    'meta[name="date"]',
    'meta[property="og:published_time"]',
    'meta[property="article:modified_time"]',
    '[itemprop="datePublished"]',
    '[itemprop="dateModified"]',
    "time[datetime]",
  ]);
  const jsonLdPublishedAt = extractJsonLdDates(document)[0] || "";
  const bodySource =
    document.querySelector("article") ||
    document.querySelector("main") ||
    document.body;
  const body = (bodySource?.textContent || "").replace(/\s+/g, " ").trim();
  const imageCandidates = extractArticleImageUrls(document, url);

  if (!title) {
    return null;
  }

  const normalizedDescription = description || body.slice(0, 280) || title;
  const normalizedBody = body.slice(0, 20_000) || normalizedDescription || title;

  const sourceName =
    deriveSourceLabelFromUrl(url) ||
    normalizeSourceName(new URL(url).hostname.replace(/^www\./, ""));
  const effectiveDate =
    normalizeDiscoveredDate(publishedAt) ||
    normalizeDiscoveredDate(jsonLdPublishedAt) ||
    extractDateFromUrl(url) ||
    new Date().toISOString();

  return {
    id: 0,
    articleUrl: url,
    sourceName,
    title,
    description: normalizedDescription,
    body: normalizedBody,
    effectiveDate,
    effectiveDateUnix: Date.parse(effectiveDate),
    weight: 0,
    relevanceScore: 0,
    imageUrls: imageCandidates,
    sourceUrl: `${new URL(url).origin}/`,
    listingUrl: `${new URL(url).origin}/`,
    rawHtmlPath: "",
    runId: `supplemental:${category}`,
  };
}

async function fetchSupplementalRecord(
  url: string,
  category: "home" | "beauty"
): Promise<EvidenceArticleRecord | null> {
  const response = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (compatible; Innate-SupplementalEvidence/1.0; +https://innate.ai)",
    },
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    return null;
  }

  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("text/html")) {
    return null;
  }

  const html = await response.text();
  return normalizeFetchedRecord(url, html, category);
}

export interface UrlEvidenceCollectionResult {
  records: EvidenceArticleRecord[];
  rejectedUrls: SupplementalEvidenceRejectedUrl[];
  recordSources: Array<{
    url: string;
    source: "evidence-db" | "citation-fetch-cache" | "live-fetch";
  }>;
}

const CITATION_FETCH_CACHE_ROOT = path.join(
  process.cwd(),
  "data",
  "cache",
  "citation-fetch"
);

function getCitationFetchCachePath(
  category: "home" | "beauty",
  url: string
): string {
  const hash = createHash("sha256").update(url).digest("hex");
  return path.join(CITATION_FETCH_CACHE_ROOT, category, `${hash}.json`);
}

async function loadCachedSupplementalRecord(
  category: "home" | "beauty",
  url: string
): Promise<EvidenceArticleRecord | null> {
  try {
    const payload = JSON.parse(
      await readFile(getCitationFetchCachePath(category, url), "utf8")
    ) as {
      version?: number;
      url: string;
      record: EvidenceArticleRecord;
    };
    if (
      payload?.version !== CITATION_FETCH_CACHE_SCHEMA_VERSION ||
      payload?.url !== url ||
      !payload?.record
    ) {
      return null;
    }
    return payload.record;
  } catch {
    return null;
  }
}

async function saveCachedSupplementalRecord(
  category: "home" | "beauty",
  url: string,
  record: EvidenceArticleRecord
): Promise<void> {
  const cachePath = getCitationFetchCachePath(category, url);
  await mkdir(path.dirname(cachePath), { recursive: true });
  await writeFile(
    cachePath,
    `${JSON.stringify(
      {
        version: CITATION_FETCH_CACHE_SCHEMA_VERSION,
        url,
        record,
      },
      null,
      2
    )}\n`,
    "utf8"
  );
}

export async function collectEvidenceForUrls({
  category,
  urls,
  approvedOnly = true,
}: {
  category: "home" | "beauty";
  urls: string[];
  approvedOnly?: boolean;
}): Promise<UrlEvidenceCollectionResult> {
  const normalizedUrls = uniq(
    urls
      .map((url) => normalizeCandidateUrl(url))
      .filter(Boolean)
  );

  const rejectedUrls: SupplementalEvidenceRejectedUrl[] = [];
  const filteredUrls = normalizedUrls.filter((url) => {
    if (!url.startsWith("https://")) {
      rejectedUrls.push({ url, reason: "non-https URL" });
      return false;
    }
    if (approvedOnly && !isApprovedSourceUrl(category, url)) {
      rejectedUrls.push({ url, reason: "non-approved source domain" });
      return false;
    }
    return true;
  });

  const existingRecords = await getArticlesByUrls(filteredUrls);
  const existingByUrl = new Map(
    existingRecords.map((record) => [record.articleUrl, record] as const)
  );
  const missingUrls = filteredUrls.filter((url) => !existingByUrl.has(url));
  const recordSources: UrlEvidenceCollectionResult["recordSources"] = existingRecords.map(
    (record) => ({
      url: record.articleUrl,
      source: "evidence-db",
    })
  );

  const fetchedRecords: EvidenceArticleRecord[] = [];
  for (const url of missingUrls) {
    try {
      const cachedRecord = await loadCachedSupplementalRecord(category, url);
      if (cachedRecord) {
        fetchedRecords.push(cachedRecord);
        recordSources.push({ url, source: "citation-fetch-cache" });
        continue;
      }

      const record = await fetchSupplementalRecord(url, category);
      if (record) {
        fetchedRecords.push(record);
        recordSources.push({ url, source: "live-fetch" });
        await saveCachedSupplementalRecord(category, url, record);
      } else {
        rejectedUrls.push({ url, reason: "unable to normalize remote article" });
      }
    } catch {
      rejectedUrls.push({ url, reason: "remote fetch failed" });
    }
  }

  return {
    records: [
      ...existingRecords,
      ...fetchedRecords.filter(
        (record, index, arr) =>
          arr.findIndex((candidate) => candidate.articleUrl === record.articleUrl) ===
            index && !existingByUrl.has(record.articleUrl)
      ),
    ],
    rejectedUrls,
    recordSources,
  };
}

export async function collectSupplementalEvidence(
  options: SupplementalEvidenceOptions
): Promise<SupplementalEvidenceResult> {
  const provider = options.provider || "anthropic";
  const maxUrls = Math.max(1, options.maxUrls || 5);
  const approvedOnly = options.approvedOnly ?? true;
  const domainHints = options.domainHints || [];
  const prompt = getSearchPrompt(options, maxUrls);

  const rawUrls =
    provider === "anthropic"
      ? await searchWithAnthropic(prompt, maxUrls, domainHints)
      : provider === "perplexity"
        ? await searchWithPerplexity(prompt, domainHints)
        : await searchWithOpenAI(prompt, maxUrls);

  const rejectedUrls: SupplementalEvidenceRejectedUrl[] = [];
  const filteredUrls = uniq(
    rawUrls
      .map((url) => normalizeCandidateUrl(url))
      .filter(Boolean)
      .filter((url) => {
        if (!url.startsWith("https://")) {
          rejectedUrls.push({ url, reason: "non-https URL" });
          return false;
        }
        if (approvedOnly && !isApprovedSourceUrl(options.category, url)) {
          rejectedUrls.push({ url, reason: "non-approved source domain" });
          return false;
        }
        return true;
      })
      .slice(0, maxUrls)
  );

  const collected = await collectEvidenceForUrls({
    category: options.category,
    urls: filteredUrls,
    approvedOnly: false,
  });
  rejectedUrls.push(...collected.rejectedUrls);

  return {
    provider,
    rawUrls,
    records: collected.records,
    rejectedUrls,
  };
}
