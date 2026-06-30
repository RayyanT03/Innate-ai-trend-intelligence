import TimestampBadge from "@/components/deep-dive/shared/TimestampBadge";
import {
  getPrimaryCitationDateLabel,
  toCitationSources,
} from "@/components/deep-dive/shared/citation-preview-utils";
import type { NewsItem } from "@/types/deep-dive-home";
import type {
  CitationPreviewMetadata,
  CitationPreviewPayload,
} from "@/types/citation-preview";

interface NewsMediaSectionProps {
  timestamp: string;
  items: NewsItem[];
  citationCatalog?: Record<string, CitationPreviewMetadata>;
  onOpenCitations?: (payload: CitationPreviewPayload) => void;
}

export default function NewsMediaSection({
  timestamp,
  items,
  citationCatalog,
  onOpenCitations,
}: NewsMediaSectionProps) {
  return (
    <section>
      <div className="section-header">
        <h2 className="font-display text-3xl italic">News &amp; Media</h2>
        <TimestampBadge text={timestamp} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-16">
        {items.map((item, i) => {
          const citationUrls = item.articleUrl ? [item.articleUrl] : [];
          const citationDateLabel = getPrimaryCitationDateLabel(
            citationUrls,
            citationCatalog
          );
          return (
          <div key={`${item.source}-${i}`}>
            <h4 className="text-xs font-bold tracking-widest mb-6">
              {item.source}
            </h4>
            {citationDateLabel ? (
              <p className="text-[9px] uppercase tracking-[0.18em] text-primary/45 -mt-4 mb-5">
                {citationDateLabel}
              </p>
            ) : null}
            {item.isCallout ? (
              <div className="p-6 bg-forest text-white">
                <span className="text-[9px] uppercase tracking-widest mb-2 block">
                  Trend Signal
                </span>
                <h5 className="font-display text-lg italic">
                  {item.calloutTitle}
                </h5>
                <p className="text-xs mt-2 opacity-80 leading-relaxed">
                  {item.calloutDescription}
                </p>
              </div>
            ) : (
              <>
                <p className="text-sm italic text-gray-600 mb-4">
                  &ldquo;{item.quote}&rdquo;
                </p>
                {item.articleUrl ? (
                  <a
                    className="text-[10px] border-b border-black pb-1"
                    href={item.articleUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {item.linkText || "Read Article"}
                  </a>
                ) : (
                  <button
                    type="button"
                    className="text-[10px] border-b border-black pb-1"
                    onClick={() =>
                      onOpenCitations?.({
                        title: item.source,
                        subtitle: "News & Media",
                        sources: toCitationSources(citationUrls, {
                          fallbackTitle: item.source,
                          metadataByUrl: citationCatalog,
                        }),
                      })
                    }
                  >
                    {item.linkText || "Read Article"}
                  </button>
                )}
              </>
            )}
          </div>
          );
        })}
      </div>
    </section>
  );
}
