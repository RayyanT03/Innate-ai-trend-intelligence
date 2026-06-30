import SafeImage from "@/components/shared/SafeImage";
import EditButton from "@/components/deep-dive/shared/EditButton";
import {
  getPrimaryCitationDateLabel,
  toCitationSources,
} from "@/components/deep-dive/shared/citation-preview-utils";
import type {
  CitationPreviewMetadata,
  CitationPreviewPayload,
} from "@/types/citation-preview";

interface HeroModuleProps {
  trendLabel: string;
  title: string;
  description: string;
  imageUrl: string;
  imageAlt: string;
  quote: string;
  timestamp: string;
  heroCitationUrls?: string[];
  citationCatalog?: Record<string, CitationPreviewMetadata>;
  onOpenCitations?: (payload: CitationPreviewPayload) => void;
}

export default function HeroModule({
  trendLabel,
  title,
  description,
  imageUrl,
  imageAlt,
  quote,
  timestamp,
  heroCitationUrls,
  citationCatalog,
  onOpenCitations,
}: HeroModuleProps) {
  const citationSources = toCitationSources(heroCitationUrls || [], {
    fallbackTitle: title,
    thumbnailUrl: imageUrl,
    metadataByUrl: citationCatalog,
  });
  const citationDateLabel = getPrimaryCitationDateLabel(
    heroCitationUrls,
    citationCatalog
  );
  // Only make the hero open the citations panel when there are real sources to show.
  // Otherwise the click opened an empty "No citation links available" panel.
  const hasCitations = citationSources.length > 0;

  return (
    <section className="relative flex min-h-[100svh] w-full items-center justify-center overflow-hidden px-4 py-16 md:px-6 md:py-24 lg:py-32 group">
      <EditButton label="Edit Hero" />
      {hasCitations ? (
        <button
          type="button"
          className="absolute inset-0 text-left"
          aria-label={`Open citations for ${title}`}
          onClick={() =>
            onOpenCitations?.({
              title,
              subtitle: trendLabel,
              sources: citationSources,
            })
          }
        >
          <SafeImage
            alt={imageAlt}
            className="absolute inset-0 h-full w-full object-cover"
            src={imageUrl}
            fill
            priority
            sizes="100vw"
          />
        </button>
      ) : (
        <div className="absolute inset-0">
          <SafeImage
            alt={imageAlt}
            className="absolute inset-0 h-full w-full object-cover"
            src={imageUrl}
            fill
            priority
            sizes="100vw"
          />
        </div>
      )}
      {/* Gentle wash keeps the photo bright/beautiful around the scrim panel */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/35 via-black/15 to-black/40" />
      <div className="relative z-10 mx-auto w-full max-w-3xl px-4">
        {/* Frosted scrim panel — frosts the busy photo behind the text for crisp contrast */}
        <div className="rounded-[1.75rem] bg-black/45 px-8 py-10 text-center text-white shadow-2xl ring-1 ring-white/15 backdrop-blur-md md:px-14 md:py-14">
          <span className="mb-6 block text-[12px] font-light uppercase tracking-[0.6em] text-white/85">
            {trendLabel}
          </span>
          <h1 className="mb-7 font-display text-5xl font-light italic md:text-6xl lg:text-7xl [text-shadow:0_1px_12px_rgba(0,0,0,0.3)]">
            {title}
          </h1>
          <p className="mx-auto mb-8 max-w-2xl text-lg font-light leading-relaxed text-white/90">
            {description}
          </p>
          <p className="mx-auto max-w-2xl font-display text-xl italic leading-relaxed text-[#f3e8d7] md:text-2xl">
            {quote}
          </p>
          <div className="mt-8 flex items-center justify-center">
            <span className="text-[9px] uppercase tracking-[0.2em] text-white/55">
              {timestamp}
            </span>
          </div>
          {citationDateLabel ? (
            <p className="mt-3 text-[9px] uppercase tracking-[0.2em] text-white/60">
              {citationDateLabel}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
