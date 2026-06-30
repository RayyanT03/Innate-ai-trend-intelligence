import TimestampBadge from "@/components/deep-dive/shared/TimestampBadge";
import {
  getPrimaryCitationDateLabel,
  toCitationSources,
} from "@/components/deep-dive/shared/citation-preview-utils";
import type {
  CitationPreviewMetadata,
  CitationPreviewPayload,
} from "@/types/citation-preview";
import type { MarketMetric } from "@/types/deep-dive-home";

interface MarketDynamicsSectionProps {
  timestamp: string;
  metrics: MarketMetric[];
  citationCatalog?: Record<string, CitationPreviewMetadata>;
  onOpenCitations?: (payload: CitationPreviewPayload) => void;
}

export default function MarketDynamicsSection({
  timestamp,
  metrics,
  citationCatalog,
  onOpenCitations,
}: MarketDynamicsSectionProps) {
  return (
    <section>
      <div className="section-header">
        <h2 className="font-display text-3xl italic">Market Dynamics</h2>
        <TimestampBadge text={timestamp} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {metrics.map((metric, i) => {
          const citationSources = toCitationSources(metric.citationUrls || [], {
            fallbackTitle: metric.label,
            metadataByUrl: citationCatalog,
          });
          const citationDateLabel = getPrimaryCitationDateLabel(
            metric.citationUrls,
            citationCatalog
          );

          return (
            <button
              key={`${metric.label}-${i}`}
              type="button"
              onClick={() =>
                onOpenCitations?.({
                  title: metric.label,
                  subtitle: metric.sourceLabel || metric.asOf || "Market Dynamics",
                  sources: citationSources,
                })
              }
              className={`text-left rounded-md border p-5 min-h-[190px] flex flex-col gap-3 transition-colors hover:border-primary/40 ${
                metric.variant === "dark"
                  ? "bg-black text-white border-black"
                  : "bg-white border-gray-200 text-gray-900"
              }`}
              aria-label={`Open citations for ${metric.label}`}
            >
              <span
                className={`text-[10px] tracking-widest uppercase ${
                  metric.variant === "dark" ? "text-white/60" : "text-gray-500"
                }`}
              >
                {metric.label}
              </span>
              <div className="text-2xl lg:text-3xl font-light leading-tight">{metric.value}</div>
              <p
                className={`text-xs leading-relaxed flex-1 ${
                  metric.variant === "dark" ? "text-white/80" : "text-gray-600"
                }`}
              >
                {metric.description}
              </p>
              <div className="text-[10px] uppercase tracking-widest text-primary/70">
                {metric.sourceLabel || "Citation-backed metric"}
                {metric.asOf ? ` • ${metric.asOf}` : ""}
                {citationDateLabel ? (
                  <span className="block mt-1 text-primary/50">
                    {citationDateLabel}
                  </span>
                ) : null}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
