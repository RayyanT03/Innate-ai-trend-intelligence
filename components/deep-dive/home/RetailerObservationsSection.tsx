import SafeImage from "@/components/shared/SafeImage";
import TimestampBadge from "@/components/deep-dive/shared/TimestampBadge";
import {
  getPrimaryCitationDateLabel,
  toCitationSources,
} from "@/components/deep-dive/shared/citation-preview-utils";
import type { RetailerObservation } from "@/types/deep-dive-home";
import type {
  CitationPreviewMetadata,
  CitationPreviewPayload,
} from "@/types/citation-preview";

interface RetailerObservationsSectionProps {
  timestamp: string;
  items: RetailerObservation[];
  citationCatalog?: Record<string, CitationPreviewMetadata>;
  onOpenCitations?: (payload: CitationPreviewPayload) => void;
}

export default function RetailerObservationsSection({
  timestamp,
  items,
  citationCatalog,
  onOpenCitations,
}: RetailerObservationsSectionProps) {
  return (
    <section>
      <div className="section-header">
        <h2 className="font-display text-3xl italic">
          Retailer Observations
        </h2>
        <TimestampBadge text={timestamp} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
        {items.map((item) => {
          const citationDateLabel = getPrimaryCitationDateLabel(
            item.citationUrls,
            citationCatalog
          );
          return (
          <div key={item.retailer} className="bg-white p-2">
            <button
              type="button"
              className="w-full text-left"
              aria-label={`Open citations for ${item.retailer}`}
              onClick={() =>
                onOpenCitations?.({
                  title: item.retailer,
                  subtitle: item.type,
                  sources: toCitationSources(item.citationUrls || [], {
                    fallbackTitle: item.retailer,
                    thumbnailUrl: item.imageUrl,
                    metadataByUrl: citationCatalog,
                  }),
                })
              }
            >
              <SafeImage
                className="w-full h-80 object-cover mb-6"
                src={item.imageUrl}
                alt={item.retailer}
                width={700}
                height={320}
              />
            </button>
            <div className="px-6 pb-6">
              <div className="flex justify-between items-center mb-4">
                <span className="text-xs font-bold tracking-widest uppercase">
                  {item.retailer}
                </span>
                <span className="text-[10px] text-gray-400 italic">
                  {item.type}
                </span>
              </div>
              {citationDateLabel ? (
                <p className="mb-4 text-[9px] uppercase tracking-[0.18em] text-primary/45">
                  {citationDateLabel}
                </p>
              ) : null}
              <p className="text-sm text-gray-500 italic">{item.observation}</p>
            </div>
          </div>
          );
        })}
      </div>
    </section>
  );
}
