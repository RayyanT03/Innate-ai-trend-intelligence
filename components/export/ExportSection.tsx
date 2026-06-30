import type { HomeTrendSection } from "@/types/home";
import type { ExportHub } from "@/lib/export/hub-export-model";
import ExportTrendCard from "./ExportTrendCard";

interface ExportSectionProps {
  section: HomeTrendSection;
  hub: ExportHub;
  /** 1-based section number for the editorial running head. */
  sectionNumber: number;
  totalSections: number;
}

/**
 * A section opener (numbered running head + title + subtitle + hairline) and a
 * two-column magazine grid of its trends. Each section begins on a fresh
 * printed page via `.export-break-before`.
 */
export default function ExportSection({
  section,
  hub,
  sectionNumber,
  totalSections,
}: ExportSectionProps) {
  const num = String(sectionNumber).padStart(2, "0");
  const total = String(totalSections).padStart(2, "0");

  return (
    <section className="export-page export-break-before">
      <header className="export-section-head mb-10">
        <div className="mb-3 flex items-baseline justify-between text-[9px] font-bold uppercase tracking-[0.3em] text-[var(--forest)]/45">
          <span>
            Section {num} / {total}
          </span>
          <span>
            {section.trends.length} Trend{section.trends.length === 1 ? "" : "s"}
          </span>
        </div>
        <div className="flex items-end gap-5">
          <span className="font-display text-6xl italic leading-none text-[var(--clay)]">
            {num}
          </span>
          <div className="flex-1">
            <h2 className="font-display text-[34px] italic leading-[1.05] text-[var(--forest)]">
              {section.title}
            </h2>
            {section.subtitle && (
              <p className="mt-1 max-w-2xl text-[12px] font-light italic leading-relaxed text-neutral-500">
                {section.subtitle}
              </p>
            )}
          </div>
        </div>
        <div className="mt-5 flex items-center gap-3">
          <span className="h-px flex-1 bg-[var(--forest)]/15" />
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--clay)]" data-print-bg />
        </div>
      </header>

      <div className="grid grid-cols-2 gap-x-8 gap-y-12">
        {section.trends.map((trend, i) => (
          <ExportTrendCard
            key={trend.cardId || trend.slug || `${section.id}-${i}`}
            trend={trend}
            hub={hub}
            index={i + 1}
          />
        ))}
      </div>
    </section>
  );
}
