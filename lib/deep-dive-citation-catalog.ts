import "server-only";

import { createHash } from "crypto";
import { existsSync, readFileSync } from "fs";
import path from "path";
import { readCachedCitationMetadataByUrl } from "@/lib/citation-metadata";
import { getArticlesByUrls } from "@/lib/trend-evidence";
import type { CitationPreviewMetadata } from "@/types/citation-preview";

interface CitationFetchCacheRecord {
  articleUrl?: string;
  sourceName?: string;
  title?: string;
  effectiveDate?: string;
  publishedAt?: string;
  modifiedAt?: string;
  imageUrls?: string[];
}

interface CitationFetchCachePayload {
  url?: string;
  record?: CitationFetchCacheRecord;
}

export function normalizeCitationUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    parsed.hash = "";
    const normalized = parsed.toString();
    return normalized.endsWith("/") ? normalized.slice(0, -1) : normalized;
  } catch {
    return url.trim();
  }
}

export function getCitationDomainLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function collectHttpCitationUrls(values: Array<string | undefined>): string[] {
  return [
    ...new Set(
      values
        .map((value) => String(value || "").trim())
        .filter((value) => value.startsWith("https://") || value.startsWith("http://"))
        .map(normalizeCitationUrl)
    ),
  ];
}

export async function buildCitationCatalogForUrls(
  urls: string[],
  existing: Record<string, CitationPreviewMetadata> = {}
): Promise<Record<string, CitationPreviewMetadata>> {
  const normalizedUrls = collectHttpCitationUrls(urls);
  if (normalizedUrls.length === 0) {
    return existing;
  }

  const catalog: Record<string, CitationPreviewMetadata> = {};
  for (const [url, metadata] of Object.entries(existing)) {
    catalog[normalizeCitationUrl(url)] = metadata;
  }

  const cachedByUrl = readCachedCitationMetadataByUrl(normalizedUrls);
  for (const url of normalizedUrls) {
    const cached = cachedByUrl[url] || cachedByUrl[normalizeCitationUrl(url)];
    if (!cached) continue;
    const current = catalog[url] || {};
    catalog[url] = {
      ...current,
      title: cached.title || current.title || url,
      domain: current.domain || getCitationDomainLabel(cached.canonicalUrl || cached.url || url),
      sourceName: cached.source || current.sourceName,
      publishedAt: cached.publishedAt || current.publishedAt,
      modifiedAt: cached.modifiedAt || current.modifiedAt,
      effectiveDate: cached.effectiveDate || current.effectiveDate,
      dateConfidence: cached.dateConfidence || current.dateConfidence,
    };
  }

  for (const [url, metadata] of Object.entries(readCitationFetchCache(normalizedUrls))) {
    const current = catalog[url] || {};
    catalog[url] = {
      ...current,
      title: current.title || metadata.title || url,
      domain: current.domain || metadata.domain || getCitationDomainLabel(url),
      thumbnailUrl: current.thumbnailUrl || metadata.thumbnailUrl,
      sourceName: current.sourceName || metadata.sourceName,
      publishedAt: current.publishedAt || metadata.publishedAt,
      modifiedAt: current.modifiedAt || metadata.modifiedAt,
      effectiveDate: current.effectiveDate || metadata.effectiveDate,
      dateConfidence: current.dateConfidence || metadata.dateConfidence,
    };
  }

  const articles = await getArticlesByUrls(expandUrlVariants(normalizedUrls));
  for (const article of articles) {
    const url = normalizeCitationUrl(article.articleUrl);
    const current = catalog[url] || {};
    catalog[url] = {
      ...current,
      title: current.title || article.title || article.articleUrl,
      domain: current.domain || getCitationDomainLabel(url),
      thumbnailUrl: current.thumbnailUrl || article.imageUrls.find(Boolean),
      sourceName: current.sourceName || article.sourceName,
      effectiveDate: current.effectiveDate || article.effectiveDate,
      dateConfidence: current.dateConfidence || "high",
    };
  }

  for (const url of normalizedUrls) {
    if (!catalog[url]) {
      catalog[url] = {
        title: url,
        domain: getCitationDomainLabel(url),
      };
    }
  }

  return catalog;
}

function expandUrlVariants(urls: string[]): string[] {
  return [
    ...new Set(
      urls.flatMap((url) => {
        const trimmed = url.trim();
        if (!trimmed) return [];
        return trimmed.endsWith("/") ? [trimmed, trimmed.slice(0, -1)] : [trimmed, `${trimmed}/`];
      })
    ),
  ];
}

function readCitationFetchCache(
  urls: string[]
): Record<string, CitationPreviewMetadata> {
  const records: Record<string, CitationPreviewMetadata> = {};
  for (const url of expandUrlVariants(urls)) {
    const payload = readCitationFetchCachePayload(url);
    const record = payload?.record;
    const articleUrl = normalizeCitationUrl(record?.articleUrl || payload?.url || url);
    if (!record || !articleUrl) continue;
    records[articleUrl] = {
      title: record.title,
      domain: getCitationDomainLabel(articleUrl),
      thumbnailUrl: record.imageUrls?.find(Boolean),
      sourceName: record.sourceName,
      publishedAt: record.publishedAt,
      modifiedAt: record.modifiedAt,
      effectiveDate: record.effectiveDate,
      dateConfidence:
        record.publishedAt || record.effectiveDate
          ? "high"
          : record.modifiedAt
            ? "medium"
            : undefined,
    };
  }
  return records;
}

function readCitationFetchCachePayload(
  url: string
): CitationFetchCachePayload | null {
  const hash = createHash("sha256").update(url).digest("hex");
  for (const category of ["home", "beauty"]) {
    const filePath = path.join(
      process.cwd(),
      "data",
      "cache",
      "citation-fetch",
      category,
      `${hash}.json`
    );
    if (!existsSync(filePath)) continue;
    try {
      return JSON.parse(readFileSync(filePath, "utf8")) as CitationFetchCachePayload;
    } catch {
      return null;
    }
  }
  return null;
}
