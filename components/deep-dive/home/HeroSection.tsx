import SafeImage from "@/components/shared/SafeImage";
import {
  getPrimaryCitationDateLabel,
  toCitationSources,
} from "@/components/deep-dive/shared/citation-preview-utils";
import type {
  CitationPreviewMetadata,
  CitationPreviewPayload,
} from "@/types/citation-preview";

interface HeroSectionProps {
  trendLabel: string;
  title: string;
  subtitle: string;
  heroImageUrl: string;
  lastUpdated: string;
  heroCitationUrls?: string[];
  citationCatalog?: Record<string, CitationPreviewMetadata>;
  onOpenCitations?: (payload: CitationPreviewPayload) => void;
}

export default function HeroSection({
  trendLabel,
  title,
  subtitle,
  heroImageUrl,
  lastUpdated,
  heroCitationUrls,
  citationCatalog,
  onOpenCitations,
}: HeroSectionProps) {
  const citationSources = toCitationSources(heroCitationUrls || [], {
    fallbackTitle: `${title} citation`,
    thumbnailUrl: heroImageUrl,
    metadataByUrl: citationCatalog,
  });
  const citationDateLabel = getPrimaryCitationDateLabel(
    heroCitationUrls,
    citationCatalog
  );

  return (
    <section className="relative h-screen w-full flex items-center justify-center group">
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
          alt="Lush indoor-outdoor space"
          className="absolute inset-0 w-full h-screen object-cover"
          src={heroImageUrl}
          fill
          priority
          sizes="100vw"
        />
      </button>
      {/* Gentle wash keeps the photo bright/beautiful around the scrim panel */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/35 via-black/15 to-black/40" />
      <div className="relative z-10 mx-auto w-full max-w-3xl px-4">
        {/* Frosted scrim panel — frosts the busy photo behind the text for crisp contrast */}
        <div className="rounded-[1.75rem] bg-black/45 px-8 py-10 text-center text-white shadow-2xl ring-1 ring-white/15 backdrop-blur-md md:px-14 md:py-14">
          <span className="text-[12px] uppercase tracking-[0.6em] mb-6 block font-light text-white/85">
            {trendLabel}
          </span>
          <h1 className="font-display text-5xl md:text-7xl font-light italic mb-7 [text-shadow:0_1px_12px_rgba(0,0,0,0.3)]">
            {title}
          </h1>
          <p className="text-lg font-light leading-relaxed max-w-2xl mx-auto mb-8 text-white/90">
            {subtitle}
          </p>
          <div className="flex items-center justify-center">
            <span className="text-[9px] uppercase tracking-[0.2em] text-white/55 flex items-center gap-2">
              Last Updated: {lastUpdated}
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
