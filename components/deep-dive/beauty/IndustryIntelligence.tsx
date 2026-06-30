import EditButton from "@/components/deep-dive/shared/EditButton";
import { toCitationSources } from "@/components/deep-dive/shared/citation-preview-utils";
import type { CitationPreviewPayload } from "@/types/citation-preview";
import type { IntelligenceReport } from "@/types/deep-dive-beauty";

interface IndustryIntelligenceProps {
  sectionLabel: string;
  title: string;
  sourceLabels: string;
  reports: IntelligenceReport[];
  timestamp: string;
  onOpenCitations?: (payload: CitationPreviewPayload) => void;
}

export default function IndustryIntelligence({
  sectionLabel,
  title,
  sourceLabels,
  reports,
  timestamp,
  onOpenCitations,
}: IndustryIntelligenceProps) {
  return (
    <section className="space-y-8">
      <div className="flex justify-between items-end border-b border-primary/20 pb-4">
        <div className="space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-widest text-primary/60">
            {sectionLabel}
          </span>
          <h3 className="font-display text-4xl italic">{title}</h3>
        </div>
        <span className="text-[10px] font-bold uppercase tracking-widest opacity-40">
          {sourceLabels}
        </span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 relative">
        <EditButton label="Edit Intelligence" />
        {reports.map((report, i) => (
          <button
            key={report.title}
            type="button"
            className={`module-container p-8 border-t-4 ${report.borderColor}`}
            onClick={() =>
              onOpenCitations?.({
                title: report.title,
                subtitle: report.source,
                sources: toCitationSources(report.citationUrls || [], {
                  fallbackTitle: report.source,
                }),
              })
            }
            aria-label={`Open citations for ${report.title}`}
          >
            <div className="flex justify-between items-start mb-6">
              <span
                className={`text-[10px] font-black uppercase tracking-widest px-2 py-1 ${report.badgeBg} ${report.badgeText}`}
              >
                {report.source}
              </span>
              <span className="text-[10px] font-bold opacity-40 italic">
                {report.sourceLabel}
              </span>
            </div>
            <h4 className="font-display text-xl mb-4 italic">
              {report.title}
            </h4>
            <p className="text-sm leading-relaxed text-gray-600 mb-6">
              {report.description}
            </p>
            <div className="pt-4 border-t border-gray-100 flex items-center justify-between">
              <span className="text-[10px] font-bold text-primary">
                {report.correlation}
              </span>
              <span className="text-[10px] font-bold opacity-40 uppercase">
                {report.period}
              </span>
            </div>
          </button>
        ))}
        <span className="timestamp">{timestamp}</span>
      </div>
    </section>
  );
}
