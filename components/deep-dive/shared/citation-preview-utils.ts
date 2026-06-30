import type {
  CitationPreviewMetadata,
  CitationPreviewSource,
} from "@/types/citation-preview";
import { formatVisibleCitationDateLabel } from "@/lib/citation-display";

function isHttpUrl(value: string): boolean {
  return value.startsWith("https://") || value.startsWith("http://");
}

function normalizeUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    parsed.hash = "";
    const normalized = parsed.toString();
    return normalized.endsWith("/") ? normalized.slice(0, -1) : normalized;
  } catch {
    return url.trim();
  }
}

export function getDomainLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function toCitationSources(
  urls: string[],
  options?: {
    fallbackTitle?: string;
    thumbnailUrl?: string;
    metadataByUrl?: Record<string, CitationPreviewMetadata>;
  }
): CitationPreviewSource[] {
  const deduped = Array.from(
    new Set(
      urls
        .map((url) => normalizeUrl(url))
        .filter((url) => url.length > 0 && isHttpUrl(url))
    )
  );

  const fallbackTitle = options?.fallbackTitle || "Source";
  return deduped.map((url, index) => {
    const metadata = options?.metadataByUrl?.[url];
    const dateLabel = formatVisibleCitationDateLabel(
      metadata
        ? {
            url,
            publishedAt: metadata.publishedAt,
            modifiedAt: metadata.modifiedAt,
            effectiveDate: metadata.effectiveDate,
            dateConfidence: metadata.dateConfidence,
          }
        : null
    );
    return {
      url,
      title: metadata?.title || `${fallbackTitle} ${index + 1}`,
      domain: metadata?.domain || getDomainLabel(url),
      thumbnailUrl: metadata?.thumbnailUrl || options?.thumbnailUrl,
      publishedAt: metadata?.publishedAt,
      modifiedAt: metadata?.modifiedAt,
      effectiveDate: metadata?.effectiveDate,
      dateConfidence: metadata?.dateConfidence,
      dateLabel: dateLabel || undefined,
    };
  });
}

export function getPrimaryCitationDateLabel(
  urls: string[] | undefined,
  metadataByUrl?: Record<string, CitationPreviewMetadata>
): string | null {
  return (
    toCitationSources(urls || [], { metadataByUrl }).find((source) =>
      Boolean(source.dateLabel)
    )?.dateLabel || null
  );
}
