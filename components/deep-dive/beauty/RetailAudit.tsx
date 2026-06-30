import MaterialIcon from "@/components/shared/MaterialIcon";
import EditButton from "@/components/deep-dive/shared/EditButton";
import { toCitationSources } from "@/components/deep-dive/shared/citation-preview-utils";
import type { CitationPreviewPayload } from "@/types/citation-preview";
import type { RetailCard } from "@/types/deep-dive-beauty";

interface RetailAuditProps {
  title: string;
  subtitle: string;
  cards: RetailCard[];
  fieldNotesTitle: string;
  timestamp: string;
  onOpenCitations?: (payload: CitationPreviewPayload) => void;
}

export default function RetailAudit({
  title,
  subtitle,
  cards,
  fieldNotesTitle,
  timestamp,
  onOpenCitations,
}: RetailAuditProps) {
  return (
    <section className="module-container p-12 bg-[#F2EFED]">
      <EditButton label="Edit Audit" />
      <div className="flex justify-between items-end mb-12">
        <h3 className="font-display text-4xl italic">{title}</h3>
        <span className="text-[10px] font-black uppercase tracking-widest opacity-60">
          {subtitle}
        </span>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
        {cards.map((card, i) => (
          <button
            key={card.label}
            type="button"
            className={`group relative aspect-square bg-white border-8 border-white shadow-xl ${card.rotation} hover:rotate-0 transition-all duration-300`}
            aria-label={`Open citations for ${card.label}`}
            onClick={() =>
              onOpenCitations?.({
                title: card.label,
                subtitle: subtitle,
                sources: toCitationSources(card.citationUrls || [], {
                  fallbackTitle: card.label,
                }),
              })
            }
          >
            <div className="absolute inset-0 bg-gray-50 flex items-center justify-center overflow-hidden">
              <MaterialIcon
                name="add_a_photo"
                className="text-4xl opacity-10"
              />
            </div>
            <div className="absolute bottom-0 inset-x-0 bg-black/60 p-2 text-white text-[9px] uppercase font-black text-center">
              {card.label}
            </div>
          </button>
        ))}
      </div>
      <div className="mt-16 max-w-3xl mx-auto">
        <div className="bg-white p-8 shadow-sm border border-gray-100">
          <h4 className="font-display text-2xl mb-4 italic text-primary">
            {fieldNotesTitle}
          </h4>
          <div className="space-y-4">
            <textarea
              className="w-full bg-cream-light border-none p-4 font-hand text-2xl focus:ring-1 focus:ring-primary min-h-[120px]"
              placeholder="Type notes..."
            />
            <div className="flex justify-end">
              <button className="bg-primary text-white px-10 py-3 text-[10px] font-black uppercase tracking-widest hover:bg-black transition-colors">
                Log Entry
              </button>
            </div>
          </div>
        </div>
      </div>
      <span className="timestamp">{timestamp}</span>
    </section>
  );
}
