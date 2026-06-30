"use client";

import { useEffect, useMemo, useState } from "react";
import type { CitationMetadata } from "@/types/home";
import { formatVisibleCitationDateLabel } from "@/lib/citation-display";

interface CitationLinksProps {
  sourceUrl?: string;
  citationUrls?: string[];
  citationMetadata?: CitationMetadata[];
  verifiedAt?: string;
  className?: string;
  resolveDates?: boolean;
  onMetadataResolved?: (metadata: CitationMetadata[]) => void;
}

// Stable empty default so omitting `citationMetadata` doesn't create a fresh
// array reference each render (which would re-fire the sync effect forever).
const EMPTY_CITATION_METADATA: CitationMetadata[] = [];

function truncateUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.length > 30
      ? u.pathname.slice(0, 30) + "..."
      : u.pathname;
    return u.hostname.replace("www.", "") + path;
  } catch {
    return url.length > 50 ? url.slice(0, 50) + "..." : url;
  }
}

export default function CitationLinks({
  sourceUrl,
  citationUrls,
  citationMetadata = EMPTY_CITATION_METADATA,
  verifiedAt,
  className = "",
  resolveDates = false,
  onMetadataResolved,
}: CitationLinksProps) {
  const [resolvedMetadata, setResolvedMetadata] =
    useState<CitationMetadata[]>(citationMetadata);
  const [isResolving, setIsResolving] = useState(false);
  const allUrls = useMemo(() => {
    const urls: string[] = [];
    if (sourceUrl) urls.push(sourceUrl);
    if (citationUrls) {
      for (const url of citationUrls) {
        if (!urls.includes(url)) urls.push(url);
      }
    }
    return urls;
  }, [citationUrls, sourceUrl]);
  const hasCitations = allUrls.length > 0;
  const metadataByUrl = useMemo(
    () => new Map(resolvedMetadata.map((metadata) => [metadata.url, metadata])),
    [resolvedMetadata]
  );

  useEffect(() => {
    setResolvedMetadata(citationMetadata);
  }, [citationMetadata]);

  const unresolvedKey = useMemo(
    () =>
      allUrls
        .filter((url) => !metadataByUrl.get(url)?.fetchedAt)
        .join("|"),
    [allUrls, metadataByUrl]
  );

  useEffect(() => {
    if (!resolveDates || !unresolvedKey) return;
    let cancelled = false;
    async function resolve() {
      setIsResolving(true);
      try {
        const response = await fetch("/api/citations/resolve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ urls: allUrls }),
        });
        if (!response.ok) return;
        const data = (await response.json()) as {
          citations?: CitationMetadata[];
        };
        if (cancelled) return;
        const citations = data.citations || [];
        setResolvedMetadata(citations);
        onMetadataResolved?.(citations);
      } finally {
        if (!cancelled) setIsResolving(false);
      }
    }
    void resolve();
    return () => {
      cancelled = true;
    };
  }, [allUrls, onMetadataResolved, resolveDates, unresolvedKey]);

  if (!hasCitations) {
    return (
      <div className={`mt-2 py-2 border-t border-gray-100 ${className}`.trim()}>
        <p className="text-[9px] uppercase tracking-widest text-gray-400 font-bold mb-1">
          Citations
        </p>
        <p className="text-[10px] text-gray-400 italic">
          No verified citations — sources may need manual verification
        </p>
      </div>
    );
  }

  return (
    <div className={`mt-2 py-2 border-t border-gray-100 ${className}`.trim()}>
      <div className="flex items-center gap-2 mb-1.5">
        <p className="text-[9px] uppercase tracking-widest text-gray-400 font-bold">
          Citations ({allUrls.length})
        </p>
        {verifiedAt && (
          <span className="text-[8px] text-green-600 flex items-center gap-0.5">
            <span className="material-symbols-outlined text-[10px]">verified</span>
            Verified
          </span>
        )}
        {isResolving && (
          <span className="text-[8px] text-primary/35">Resolving dates...</span>
        )}
      </div>
      <div className="space-y-1">
        {allUrls.map((url, i) => {
          const metadata = metadataByUrl.get(url) || null;
          const dateLabel = formatVisibleCitationDateLabel(metadata);
          const hasFetchedMetadata = Boolean(metadata?.fetchedAt);
          return (
            <a
              key={`${url}-${i}`}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 text-[10px] text-primary/70 hover:text-primary transition-colors group"
            >
              <span className="material-symbols-outlined text-[11px] opacity-60 group-hover:opacity-100">
                open_in_new
              </span>
              <span className="truncate">{truncateUrl(url)}</span>
              {dateLabel ? (
                <span className="flex-shrink-0 text-[8px] text-primary/50">
                  {dateLabel}
                </span>
              ) : hasFetchedMetadata ? (
                <span className="flex-shrink-0 text-[8px] text-primary/30">
                  Date unavailable
                </span>
              ) : null}
              {i === 0 && sourceUrl && (
                <span className="flex-shrink-0 text-[8px] bg-primary/10 text-primary/70 px-1 py-0.5 uppercase tracking-widest font-bold">
                  Primary
                </span>
              )}
            </a>
          );
        })}
      </div>
    </div>
  );
}
