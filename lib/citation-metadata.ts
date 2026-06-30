import { getHubStateDb } from "@/lib/hub-state/db";
import { decodeHtmlEntities } from "@/lib/html-entities";
import type { CitationMetadata } from "@/types/home";
export {
  formatCitationDateLabel,
  getPrimaryCitationMetadata,
  getTrendCitationUrls,
} from "@/lib/citation-display";

interface CitationCacheRow {
  url: string;
  canonical_url: string | null;
  title: string | null;
  source: string | null;
  published_at: string | null;
  modified_at: string | null;
  effective_date: string | null;
  date_confidence: CitationMetadata["dateConfidence"] | null;
  fetched_at: string;
  fetch_status: CitationMetadata["fetchStatus"];
  error: string | null;
}

const REQUEST_TIMEOUT_MS = 8000;
const FUTURE_DATE_TOLERANCE_MS = 2 * 24 * 60 * 60 * 1000;

interface DateNormalizationOptions {
  now?: string | Date;
}

export async function resolveCitationMetadataForUrls(
  urls: string[]
): Promise<CitationMetadata[]> {
  const uniqueUrls = [...new Set(urls.filter(Boolean))];
  const results: CitationMetadata[] = [];
  for (const url of uniqueUrls) {
    results.push(await resolveCitationMetadata(url));
  }
  return results;
}

async function resolveCitationMetadata(url: string): Promise<CitationMetadata> {
  const cached = readCitationMetadata(url);
  if (cached) return cached;

  const fetchedAt = new Date().toISOString();
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const response = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; Innate-Dashboard/1.0; +https://innate-dashboard.local)",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: controller.signal,
      redirect: "follow",
    });
    clearTimeout(timeout);

    if (!response.ok) {
      return writeCitationMetadata({
        url,
        fetchedAt,
        fetchStatus: "failed",
        error: `HTTP ${response.status}`,
      });
    }

    const html = await response.text();
    const extracted = extractCitationMetadataFromHtml(html, response.url || url, {
      now: fetchedAt,
    });
    return writeCitationMetadata({
      ...extracted,
      url,
      fetchedAt,
      fetchStatus: extracted.effectiveDate ? "resolved" : "not_found",
    });
  } catch (error) {
    return writeCitationMetadata({
      url,
      fetchedAt,
      fetchStatus: "failed",
      error: error instanceof Error ? error.message : "Fetch failed",
    });
  }
}

export function extractCitationMetadataFromHtml(
  html: string,
  url: string,
  options: DateNormalizationOptions = {}
): Partial<CitationMetadata> {
  const jsonLd = extractJsonLdArticle(html);
  const publishedAt =
    normalizeDate(jsonLd.publishedAt, options) ||
    normalizeDate(getMetaContent(html, [
      "article:published_time",
      "datePublished",
      "datepublished",
      "pubdate",
      "publishdate",
      "dc.date",
      "dc.date.issued",
      "sailthru.date",
    ]), options) ||
    normalizeDate(extractTimeDatetime(html), options);
  const modifiedAt =
    normalizeDate(jsonLd.modifiedAt, options) ||
    normalizeDate(getMetaContent(html, [
      "article:modified_time",
      "dateModified",
      "datemodified",
      "lastmod",
      "og:updated_time",
    ]), options);
  const effectiveDate = publishedAt || modifiedAt;

  return {
    canonicalUrl: getCanonicalUrl(html, url),
    title:
      jsonLd.title ||
      getMetaContent(html, ["og:title", "twitter:title"]) ||
      extractTitle(html) ||
      undefined,
    source:
      getMetaContent(html, ["og:site_name", "application-name"]) ||
      hostnameFromUrl(url),
    publishedAt,
    modifiedAt,
    effectiveDate,
    dateConfidence: publishedAt ? "high" : modifiedAt ? "medium" : undefined,
  };
}

function readCitationMetadata(url: string): CitationMetadata | null {
  const row = getHubStateDb()
    .prepare("SELECT * FROM citation_metadata_cache WHERE url = ?")
    .get(url) as CitationCacheRow | undefined;
  return row ? rowToCitationMetadata(row) : null;
}

export function readCachedCitationMetadataByUrl(
  urls: string[]
): Record<string, CitationMetadata> {
  const candidates = [
    ...new Set(
      urls
        .flatMap((url) => [url, normalizeCitationCacheUrl(url)])
        .map((url) => url.trim())
        .filter(Boolean)
    ),
  ];
  if (candidates.length === 0) return {};

  const placeholders = candidates.map(() => "?").join(", ");
  const rows = getHubStateDb()
    .prepare(
      `SELECT * FROM citation_metadata_cache
       WHERE url IN (${placeholders})
          OR canonical_url IN (${placeholders})`
    )
    .all(...candidates, ...candidates) as CitationCacheRow[];

  const byUrl: Record<string, CitationMetadata> = {};
  for (const row of rows) {
    const metadata = rowToCitationMetadata(row);
    for (const key of [metadata.url, metadata.canonicalUrl]) {
      if (!key) continue;
      byUrl[key] = metadata;
      byUrl[normalizeCitationCacheUrl(key)] = metadata;
    }
  }
  return byUrl;
}

function writeCitationMetadata(metadata: CitationMetadata): CitationMetadata {
  getHubStateDb()
    .prepare(
      `INSERT INTO citation_metadata_cache (
        url, canonical_url, title, source, published_at, modified_at,
        effective_date, date_confidence, fetched_at, fetch_status, error
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(url) DO UPDATE SET
        canonical_url = excluded.canonical_url,
        title = excluded.title,
        source = excluded.source,
        published_at = excluded.published_at,
        modified_at = excluded.modified_at,
        effective_date = excluded.effective_date,
        date_confidence = excluded.date_confidence,
        fetched_at = excluded.fetched_at,
        fetch_status = excluded.fetch_status,
        error = excluded.error`
    )
    .run(
      metadata.url,
      metadata.canonicalUrl || null,
      metadata.title || null,
      metadata.source || null,
      metadata.publishedAt || null,
      metadata.modifiedAt || null,
      metadata.effectiveDate || null,
      metadata.dateConfidence || null,
      metadata.fetchedAt || new Date().toISOString(),
      metadata.fetchStatus || "not_found",
      metadata.error || null
    );
  return metadata;
}

function rowToCitationMetadata(row: CitationCacheRow): CitationMetadata {
  const options = { now: row.fetched_at };
  const publishedAt = normalizeDate(row.published_at || undefined, options);
  const modifiedAt = normalizeDate(row.modified_at || undefined, options);
  const effectiveDate =
    normalizeDate(row.effective_date || undefined, options) ||
    publishedAt ||
    modifiedAt;
  return {
    url: row.url,
    canonicalUrl: row.canonical_url || undefined,
    title: row.title || undefined,
    source: row.source || undefined,
    publishedAt,
    modifiedAt,
    effectiveDate,
    dateConfidence: publishedAt
      ? row.date_confidence || "high"
      : modifiedAt
        ? "medium"
        : undefined,
    fetchedAt: row.fetched_at,
    fetchStatus: row.fetch_status,
    error: row.error || undefined,
  };
}

function normalizeCitationCacheUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    parsed.hash = "";
    const normalized = parsed.toString();
    return normalized.endsWith("/") ? normalized.slice(0, -1) : normalized;
  } catch {
    return url.trim();
  }
}

function extractJsonLdArticle(html: string): {
  publishedAt?: string;
  modifiedAt?: string;
  title?: string;
} {
  const scripts = html.match(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  ) || [];
  for (const script of scripts) {
    const json = script
      .replace(/^<script[^>]*>/i, "")
      .replace(/<\/script>$/i, "")
      .trim();
    const parsed = safeJsonParse(json);
    const article = findArticleObject(parsed);
    if (article) {
      return {
        publishedAt: stringValue(article.datePublished || article.dateCreated),
        modifiedAt: stringValue(article.dateModified),
        title: stringValue(article.headline || article.name),
      };
    }
  }
  return {};
}

function findArticleObject(value: unknown): Record<string, unknown> | null {
  if (!value) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findArticleObject(item);
      if (found) return found;
    }
    return null;
  }
  if (typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const type = record["@type"];
  const typeValues = Array.isArray(type) ? type : [type];
  if (
    typeValues.some(
      (entry) =>
        typeof entry === "string" &&
        /^(Article|NewsArticle|BlogPosting|Report)$/i.test(entry)
    )
  ) {
    return record;
  }
  if (Array.isArray(record["@graph"])) {
    return findArticleObject(record["@graph"]);
  }
  return null;
}

function getMetaContent(html: string, names: string[]): string | undefined {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(
      `<meta[^>]+(?:property|name|itemprop)=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`,
      "i"
    );
    const reverseRegex = new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name|itemprop)=["']${escaped}["'][^>]*>`,
      "i"
    );
    const match = html.match(regex) || html.match(reverseRegex);
    if (match?.[1]) return decodeHtml(match[1]);
  }
  return undefined;
}

function extractTimeDatetime(html: string): string | undefined {
  return html.match(/<time[^>]+datetime=["']([^"']+)["'][^>]*>/i)?.[1];
}

function extractTitle(html: string): string | undefined {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match?.[1] ? decodeHtml(match[1].replace(/\s+/g, " ").trim()) : undefined;
}

function getCanonicalUrl(html: string, fallback: string): string {
  const href = html.match(
    /<link[^>]+rel=["'][^"']*canonical[^"']*["'][^>]+href=["']([^"']+)["'][^>]*>/i
  )?.[1];
  if (!href) return fallback;
  try {
    return new URL(decodeHtml(href), fallback).toString();
  } catch {
    return fallback;
  }
}

function referenceTimeMs(options: DateNormalizationOptions): number {
  const candidate = options.now;
  if (candidate instanceof Date && Number.isFinite(candidate.getTime())) {
    return candidate.getTime();
  }
  if (typeof candidate === "string") {
    const parsed = Date.parse(candidate);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now();
}

function normalizeDate(
  value: string | undefined,
  options: DateNormalizationOptions = {}
): string | undefined {
  if (!value) return undefined;
  const parsed = new Date(decodeHtml(value).trim());
  const time = parsed.getTime();
  if (Number.isNaN(time)) return undefined;
  const year = parsed.getUTCFullYear();
  if (year < 2000 || year > 2030) return undefined;
  if (time > referenceTimeMs(options) + FUTURE_DATE_TOLERANCE_MS) {
    return undefined;
  }
  return parsed.toISOString();
}

function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function hostnameFromUrl(url: string): string | undefined {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return undefined;
  }
}

function decodeHtml(value: string): string {
  return decodeHtmlEntities(value);
}
