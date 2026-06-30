import EditButton from "@/components/deep-dive/shared/EditButton";
import { toCitationSources } from "@/components/deep-dive/shared/citation-preview-utils";
import type { CitationPreviewPayload } from "@/types/citation-preview";
import type { StatItem } from "@/types/deep-dive-beauty";

interface StatsDashboardProps {
  title: string;
  items: StatItem[];
  timestamp: string;
  onOpenCitations?: (payload: CitationPreviewPayload) => void;
}

export default function StatsDashboard({
  title,
  items,
  timestamp,
  onOpenCitations,
}: StatsDashboardProps) {
  return (
    <section className="module-container p-8 bg-white">
      <EditButton label="Edit Data" />
      <h3 className="font-display text-3xl italic text-primary mb-8 border-b border-gray-100 pb-3">
        {title}
      </h3>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {items.map((item, i) => (
          <button
            key={`${item.label}-${i}`}
            type="button"
            className="text-left rounded-md border border-gray-200 p-5 hover:border-primary/40 hover:bg-primary/5 transition-colors min-h-[180px]"
            aria-label={`Open citations for ${item.label}`}
            onClick={() =>
              onOpenCitations?.({
                title: item.label,
                subtitle: item.sourceLabel || item.asOf || "Stats Dashboard",
                sources: toCitationSources(item.citationUrls || [], {
                  fallbackTitle: item.label,
                }),
              })
            }
          >
            <p className="text-[10px] font-bold uppercase tracking-widest text-gray-500">
              {item.label}
            </p>
            <p className="mt-5 text-3xl font-display text-primary leading-tight">
              {item.value}
            </p>
            <p className="mt-6 text-[10px] uppercase tracking-widest text-primary/70">
              {item.sourceLabel || "Citation-backed metric"}
              {item.asOf ? ` • ${item.asOf}` : ""}
            </p>
          </button>
        ))}
      </div>
      <span className="timestamp">{timestamp}</span>
    </section>
  );
}
