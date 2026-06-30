import type { ExportHub, HubSummary } from "@/lib/export/hub-export-model";

interface ExportCoverProps {
  hub: ExportHub;
  label: string;
  summary: HubSummary;
  dateLabel: string;
  /** Up to three lead images for the cover montage. */
  coverImages: string[];
}

/**
 * Full-bleed magazine cover: brand wordmark masthead, an oversized Playfair
 * title, an edition line, and a triptych image band. Forest-green ground with
 * cream type. `data-print-bg` / `.export-cover` force color rendering in print.
 */
export default function ExportCover({
  label,
  summary,
  dateLabel,
  coverImages,
}: ExportCoverProps) {
  const images = coverImages.slice(0, 3);

  return (
    <div
      className="export-cover export-page--cover flex flex-col text-[var(--paper)]"
      style={{ backgroundColor: "var(--forest)" }}
      data-print-bg
    >
      {/* Masthead */}
      <div className="px-[18mm] pt-[18mm]">
        <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.42em] text-[var(--paper)]/75">
          <span>Innate AI</span>
          <span>Trend Intelligence</span>
        </div>
        <div className="mt-4 h-px w-full bg-[var(--paper)]/25" />
      </div>

      {/* Title block */}
      <div className="flex flex-1 flex-col justify-center px-[18mm]">
        <p className="mb-6 text-[11px] font-bold uppercase tracking-[0.5em] text-[var(--ochre)]">
          Trend Intelligence Report
        </p>
        <h1 className="font-display text-[88px] italic leading-[0.92] tracking-tight">
          {label}
        </h1>
        <div className="mt-8 flex items-center gap-4">
          <span className="h-px w-16 bg-[var(--ochre)]" data-print-bg />
          <p className="text-[12px] font-light uppercase tracking-[0.32em] text-[var(--paper)]/80">
            Edition · {dateLabel}
          </p>
        </div>
        <p className="mt-3 text-[12px] font-light uppercase tracking-[0.32em] text-[var(--paper)]/55">
          {summary.sectionCount} Section{summary.sectionCount === 1 ? "" : "s"} ·{" "}
          {summary.trendCount} Trend{summary.trendCount === 1 ? "" : "s"}
        </p>
      </div>

      {/* Triptych band */}
      {images.length > 0 && (
        <div className="grid grid-cols-3 gap-[3px] bg-[var(--paper)]/20 px-[18mm] pb-[18mm] pt-0">
          {images.map((src, i) => (
            <div
              key={i}
              className="relative aspect-[3/4] overflow-hidden"
              data-print-bg
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={src}
                alt=""
                loading="eager"
                decoding="sync"
                className="h-full w-full object-cover"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
