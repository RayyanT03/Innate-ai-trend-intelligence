import type { HomeTrendSection } from "@/types/home";
import {
  formatExportDate,
  hubLabelFor,
  resolveExportImageUrl,
  summarizeHub,
  themeColorsFor,
  type ExportHub,
} from "@/lib/export/hub-export-model";
import ExportCover from "./ExportCover";
import ExportSection from "./ExportSection";

interface ExportMagazineProps {
  hub: ExportHub;
  sections: HomeTrendSection[];
  /** Override the document date (tests/determinism). Defaults to now. */
  date?: Date;
}

/**
 * Top-level presentation-only export layout: a stack of "paper" pages
 * (cover → contents → numbered section spreads → colophon) that renders as a
 * document on screen and paginates cleanly in print. Reused by the PDF print
 * route today and available for deep-dive export later.
 */
export default function ExportMagazine({
  hub,
  sections,
  date,
}: ExportMagazineProps) {
  const label = hubLabelFor(hub);
  const colors = themeColorsFor(hub);
  const summary = summarizeHub(sections);
  const dateLabel = formatExportDate(date);

  const coverImages = sections
    .flatMap((section) => section.trends.slice(0, 1))
    .slice(0, 3)
    .map((trend) => resolveExportImageUrl(trend, hub));

  return (
    <div
      className="export-root"
      data-theme={hub === "beauty" ? "beauty" : undefined}
      style={{ ["--export-forest" as string]: colors.primary }}
    >
      <div className="export-doc">
        <ExportCover
          hub={hub}
          label={label}
          summary={summary}
          dateLabel={dateLabel}
          coverImages={coverImages}
        />

        {sections.length > 1 && (
          <ExportContents sections={sections} summary={summary} />
        )}

        {sections.map((section, i) => (
          <ExportSection
            key={section.id}
            section={section}
            hub={hub}
            sectionNumber={i + 1}
            totalSections={sections.length}
          />
        ))}

        <ExportColophon dateLabel={dateLabel} label={label} />
      </div>
    </div>
  );
}

function ExportContents({
  sections,
  summary,
}: {
  sections: HomeTrendSection[];
  summary: ReturnType<typeof summarizeHub>;
}) {
  return (
    <section className="export-page export-break-before">
      <div className="mb-10 flex items-baseline justify-between">
        <h2 className="font-display text-[40px] italic leading-none text-[var(--forest)]">
          Contents
        </h2>
        <span className="text-[10px] font-bold uppercase tracking-[0.3em] text-[var(--forest)]/45">
          {summary.trendCount} Trends
        </span>
      </div>
      <ol className="divide-y divide-[#0a2e1f]/10">
        {sections.map((section, i) => (
          <li
            key={section.id}
            className="flex items-baseline gap-5 py-4 break-inside-avoid"
          >
            <span className="font-display text-2xl italic text-[var(--clay)]">
              {String(i + 1).padStart(2, "0")}
            </span>
            <div className="flex-1">
              <h3 className="font-display text-[20px] italic leading-tight text-[var(--ink)]">
                {section.title}
              </h3>
              {section.subtitle && (
                <p className="mt-0.5 text-[11px] font-light text-neutral-500">
                  {section.subtitle}
                </p>
              )}
            </div>
            <span className="whitespace-nowrap text-[10px] font-bold uppercase tracking-[0.22em] text-[var(--forest)]/50">
              {section.trends.length} Trend
              {section.trends.length === 1 ? "" : "s"}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function ExportColophon({
  dateLabel,
  label,
}: {
  dateLabel: string;
  label: string;
}) {
  return (
    <section className="export-page export-break-before flex min-h-[140mm] flex-col justify-end">
      <div className="h-px w-full bg-[var(--forest)]/20" />
      <div className="mt-6 flex items-end justify-between">
        <div>
          <p className="font-display text-2xl italic text-[var(--forest)]">
            Innate AI
          </p>
          <p className="mt-1 max-w-md text-[11px] font-light leading-relaxed text-neutral-500">
            {label} trend intelligence, compiled from monitored industry,
            retail, editorial, and social sources. For internal strategic use.
          </p>
        </div>
        <p className="text-[9px] uppercase tracking-[0.3em] text-neutral-400">
          Generated {dateLabel}
        </p>
      </div>
    </section>
  );
}
