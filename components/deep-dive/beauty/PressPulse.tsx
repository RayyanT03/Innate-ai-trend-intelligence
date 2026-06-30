import SafeImage from "@/components/shared/SafeImage";
import EditButton from "@/components/deep-dive/shared/EditButton";
import { toCitationSources } from "@/components/deep-dive/shared/citation-preview-utils";
import type { CitationPreviewPayload } from "@/types/citation-preview";
import type { PressItem, EditorialSummary } from "@/types/deep-dive-beauty";

interface PressPulseProps {
  title: string;
  sourceLabel: string;
  items: PressItem[];
  editorial: EditorialSummary;
  timestamp: string;
  onOpenCitations?: (payload: CitationPreviewPayload) => void;
}

const fontClassMap: Record<string, string> = {
  "font-vogue": "font-vogue font-black tracking-tight",
  "font-bazaar": "font-bazaar font-black tracking-tighter",
  "font-display": "font-display font-black tracking-tighter",
};

export default function PressPulse({
  title,
  sourceLabel,
  items,
  editorial,
  timestamp,
  onOpenCitations,
}: PressPulseProps) {
  return (
    <section className="module-container p-12 bg-white">
      <EditButton label="Edit Pulse" />
      <div className="mb-12 border-b-2 border-primary pb-2 flex justify-between items-end">
        <h3 className="font-display text-4xl italic">{title}</h3>
        <span className="text-[10px] font-bold uppercase tracking-widest opacity-40">
          {sourceLabel}
        </span>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
        {items.map((item, i) => (
          <div key={item.headline} className="space-y-6">
            <div className="h-72 w-full overflow-hidden relative">
              <button
                type="button"
                className="absolute inset-0 z-[1]"
                aria-label={`Open citations for ${item.publication}`}
                onClick={() =>
                  onOpenCitations?.({
                    title: item.headline,
                    subtitle: item.publication,
                    sources: toCitationSources(
                      item.citationUrls || (item.articleUrl ? [item.articleUrl] : []),
                      {
                        fallbackTitle: item.publication,
                        thumbnailUrl: item.imageUrl,
                      }
                    ),
                  })
                }
              >
                <SafeImage
                  alt={item.imageAlt}
                  className="w-full h-full object-cover"
                  src={item.imageUrl}
                  fill
                  sizes="(max-width: 1024px) 100vw, 25vw"
                />
              </button>
            </div>
            <div>
              <span
                className={`text-3xl ${fontClassMap[item.publicationFont] ?? item.publicationFont} uppercase block mb-3 ${item.publication === "VOGUE" ? "border-b-2 border-black inline-block" : ""} leading-none`}
              >
                {item.publication}
              </span>
              <p className="text-lg italic font-medium leading-tight mt-2">
                {item.headline}
              </p>
              {item.articleUrl ? (
                <a
                  href={item.articleUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block mt-4 text-[10px] font-black uppercase tracking-widest opacity-50 hover:opacity-90 transition-opacity"
                >
                  {item.linkText}
                </a>
              ) : (
                <span className="inline-block mt-4 text-[10px] font-black uppercase tracking-widest opacity-40">
                  {item.linkText}
                </span>
              )}
            </div>
          </div>
        ))}
        <div className="space-y-6">
          <div className="bg-primary/5 p-8 h-72 flex flex-col justify-center">
            <span className="text-3xl font-display italic text-primary mb-4">
              {editorial.title}
            </span>
            <p className="text-sm font-light leading-relaxed">
              {editorial.description}
            </p>
          </div>
          <div className="pt-2">
            <span className="text-[10px] font-bold opacity-40 uppercase tracking-widest">
              {editorial.sentimentText}
            </span>
          </div>
        </div>
      </div>
      <span className="timestamp">{timestamp}</span>
    </section>
  );
}
