import type { HomeTrend } from "@/types/home";
import {
  domainOf,
  resolveExportImageUrl,
  type ExportHub,
} from "@/lib/export/hub-export-model";

interface ExportTrendCardProps {
  trend: HomeTrend;
  hub: ExportHub;
  /** 1-based index within its section, shown as an editorial feature number. */
  index: number;
}

/**
 * A single trend rendered as a magazine feature: cover image, an eyebrow of
 * source + horizon, a Playfair italic headline, the description, an optional
 * "Why it matters" note, and a citation footnote. Presentation-only — plain
 * `<img>`, no interactivity, safe for the print/server tree.
 */
export default function ExportTrendCard({
  trend,
  hub,
  index,
}: ExportTrendCardProps) {
  const imageUrl = resolveExportImageUrl(trend, hub);
  const citationDomain =
    domainOf(trend.sourceUrl) || domainOf(trend.citationUrls?.[0]);
  const citationCount = trend.citationUrls?.length ?? 0;
  const number = String(index).padStart(2, "0");

  return (
    <article className="export-card break-inside-avoid flex flex-col">
      <div className="relative mb-4 overflow-hidden border border-[#0a2e1f]/10 bg-[#0a2e1f]/[0.04]">
        <div className="standard-aspect" data-print-bg>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={imageUrl}
            alt={trend.imageAlt || trend.title}
            loading="eager"
            decoding="sync"
            className="h-full w-full object-cover"
          />
        </div>
        <span className="absolute left-0 top-0 bg-[var(--paper)] px-2.5 py-1 font-display text-sm italic text-[var(--forest)]">
          {number}
        </span>
      </div>

      <div className="mb-2 flex items-center gap-2 text-[8.5px] font-bold uppercase tracking-[0.24em] text-[var(--forest)]/55">
        <span className="truncate">{trend.source}</span>
        {trend.horizon && (
          <>
            <span className="text-[var(--clay)]">/</span>
            <span className="whitespace-nowrap text-[var(--clay)]">
              {trend.horizon}
            </span>
          </>
        )}
      </div>

      <h3 className="mb-2 font-display text-[19px] italic leading-[1.2] text-[var(--ink)]">
        {trend.title}
      </h3>

      <p className="text-[12px] font-light leading-relaxed text-neutral-700">
        {trend.description}
      </p>

      {trend.whyItMatters && (
        <p className="mt-3 border-l-2 border-[var(--clay)] pl-3 text-[10.5px] font-light leading-relaxed text-neutral-600">
          <span className="mr-1 font-bold uppercase tracking-[0.18em] text-[var(--clay)]">
            Why it matters
          </span>
          {trend.whyItMatters}
        </p>
      )}

      {(citationDomain || trend.confidence) && (
        <div className="mt-3 flex items-center justify-between border-t border-[#0a2e1f]/10 pt-2 text-[8px] uppercase tracking-[0.2em] text-neutral-400">
          <span className="truncate pr-2">
            {citationDomain
              ? `Source · ${citationDomain}${
                  citationCount > 1 ? ` +${citationCount - 1}` : ""
                }`
              : ""}
          </span>
          {trend.confidence && (
            <span className="whitespace-nowrap">{trend.confidence} confidence</span>
          )}
        </div>
      )}
    </article>
  );
}
