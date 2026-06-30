import SafeImage from "@/components/shared/SafeImage";
import TimestampBadge from "@/components/deep-dive/shared/TimestampBadge";
import {
  getPrimaryCitationDateLabel,
  toCitationSources,
} from "@/components/deep-dive/shared/citation-preview-utils";
import type { LifestyleItem } from "@/types/deep-dive-home";
import type {
  CitationPreviewMetadata,
  CitationPreviewPayload,
} from "@/types/citation-preview";

interface LifestyleSectionProps {
  timestamp: string;
  items: LifestyleItem[];
  citationCatalog?: Record<string, CitationPreviewMetadata>;
  onOpenCitations?: (payload: CitationPreviewPayload) => void;
}

export default function LifestyleSection({
  timestamp,
  items,
  citationCatalog,
  onOpenCitations,
}: LifestyleSectionProps) {
  return (
    <section>
      <div className="section-header">
        <h2 className="font-display text-3xl italic">
          Lifestyle &amp; Interiors
        </h2>
        <TimestampBadge text={timestamp} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
        {items.map((item) => {
          const citationDateLabel = getPrimaryCitationDateLabel(
            item.citationUrls,
            citationCatalog
          );
          return (
          <div
            key={item.title}
            className={`space-y-6${item.staggerClass ? ` ${item.staggerClass}` : ""}`}
          >
            {item.isCard ? (
              <div className="bg-white p-8 border border-gray-100 h-full flex flex-col justify-between">
                <div>
                  <span className="text-[9px] uppercase tracking-[0.4em] text-gray-400">
                    {item.source}
                  </span>
                  {citationDateLabel ? (
                    <p className="mt-2 text-[9px] uppercase tracking-[0.18em] text-primary/45">
                      {citationDateLabel}
                    </p>
                  ) : null}
                  <h3 className="font-display text-2xl italic mt-4">
                    {item.title}
                  </h3>
                  <p className="text-sm text-gray-600 leading-relaxed mt-4 italic font-light">
                    &ldquo;{item.quote}&rdquo;
                  </p>
                </div>
                {item.ctaText && (
                  item.citationUrls?.[0] ? (
                    <a
                      className="mt-8 self-start text-[10px] uppercase tracking-widest border-b border-black pb-1"
                      href={item.citationUrls[0]}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {item.ctaText}
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="mt-8 self-start text-[10px] uppercase tracking-widest border-b border-black pb-1"
                      onClick={() =>
                        onOpenCitations?.({
                          title: item.title,
                          subtitle: item.source,
                          sources: toCitationSources(item.citationUrls || [], {
                            fallbackTitle: item.source,
                            thumbnailUrl: item.imageUrl,
                            metadataByUrl: citationCatalog,
                          }),
                        })
                      }
                    >
                      {item.ctaText}
                    </button>
                  )
                )}
              </div>
            ) : (
              <>
                {item.imageUrl && (
                  <button
                    type="button"
                    className="w-full text-left"
                    aria-label={`Open citations for ${item.title}`}
                    onClick={() =>
                      onOpenCitations?.({
                        title: item.title,
                        subtitle: item.source,
                        sources: toCitationSources(item.citationUrls || [], {
                          fallbackTitle: item.source,
                          thumbnailUrl: item.imageUrl,
                          metadataByUrl: citationCatalog,
                        }),
                      })
                    }
                  >
                    <SafeImage
                      className="w-full aspect-[4/5] object-cover"
                      src={item.imageUrl}
                      alt={item.title}
                      width={600}
                      height={750}
                    />
                  </button>
                )}
                <div className="border-l-2 border-black pl-4">
                  <span className="text-[9px] uppercase tracking-[0.4em] text-gray-400">
                    {item.source}
                  </span>
                  {citationDateLabel ? (
                    <p className="mt-2 text-[9px] uppercase tracking-[0.18em] text-primary/45">
                      {citationDateLabel}
                    </p>
                  ) : null}
                  <h3 className="font-display text-xl italic mt-2">
                    {item.title}
                  </h3>
                  <p className="text-xs text-gray-500 leading-relaxed mt-3">
                    &ldquo;{item.quote}&rdquo;
                  </p>
                </div>
              </>
            )}
          </div>
          );
        })}
      </div>
    </section>
  );
}
