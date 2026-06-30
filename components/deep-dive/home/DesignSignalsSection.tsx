import SafeImage from "@/components/shared/SafeImage";
import TimestampBadge from "@/components/deep-dive/shared/TimestampBadge";
import {
  getPrimaryCitationDateLabel,
  toCitationSources,
} from "@/components/deep-dive/shared/citation-preview-utils";
import type { DesignSignal } from "@/types/deep-dive-home";
import type {
  CitationPreviewMetadata,
  CitationPreviewPayload,
} from "@/types/citation-preview";

interface DesignSignalsSectionProps {
  timestamp: string;
  signals: DesignSignal[];
  citationCatalog?: Record<string, CitationPreviewMetadata>;
  onOpenCitations?: (payload: CitationPreviewPayload) => void;
}

export default function DesignSignalsSection({
  timestamp,
  signals,
  citationCatalog,
  onOpenCitations,
}: DesignSignalsSectionProps) {
  return (
    <section>
      <div className="section-header">
        <h2 className="font-display text-3xl italic">Design Signals</h2>
        <TimestampBadge text={timestamp} />
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
        {signals.map((signal) => {
          const citationDateLabel = getPrimaryCitationDateLabel(
            signal.citationUrls,
            citationCatalog
          );
          return (
          <div
            key={signal.title}
            className={`space-y-4${signal.staggered ? " md:mt-12" : ""}`}
          >
            <button
              type="button"
              className="w-full text-left"
              aria-label={`Open citations for ${signal.title}`}
              onClick={() =>
                onOpenCitations?.({
                  title: signal.title,
                  subtitle: "Design Signal",
                  sources: toCitationSources(signal.citationUrls || [], {
                    fallbackTitle: signal.title,
                    thumbnailUrl: signal.imageUrl,
                    metadataByUrl: citationCatalog,
                  }),
                })
              }
            >
              <SafeImage
                className="w-full h-80 object-cover"
                src={signal.imageUrl}
                alt={signal.title}
                width={400}
                height={320}
              />
            </button>
            <div>
              <p className="text-[10px] uppercase font-bold tracking-widest mb-2">
                {signal.title}
              </p>
              <p className="text-xs text-gray-500 leading-relaxed font-light">
                {signal.description}
              </p>
              {citationDateLabel ? (
                <p className="mt-3 text-[9px] uppercase tracking-[0.18em] text-primary/45">
                  {citationDateLabel}
                </p>
              ) : null}
            </div>
          </div>
          );
        })}
      </div>
    </section>
  );
}
