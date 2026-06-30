import EditButton from "@/components/deep-dive/shared/EditButton";
import type { JournalEntry } from "@/types/deep-dive-beauty";

interface AcademicReportsProps {
  title: string;
  subtitle: string;
  entries: JournalEntry[];
  timestamp: string;
}

export default function AcademicReports({
  title,
  subtitle,
  entries,
  timestamp,
}: AcademicReportsProps) {
  return (
    <section className="lg:col-span-4 module-container p-8 bg-white h-full flex flex-col">
      <EditButton label="Edit Journals" />
      <div className="mb-6 border-b-2 border-primary pb-2">
        <h3 className="font-display text-2xl italic text-primary">{title}</h3>
        <p className="text-[9px] font-bold uppercase tracking-widest opacity-40 mt-1">
          {subtitle}
        </p>
      </div>
      <div className="flex flex-col gap-4 flex-grow">
        {entries.map((entry, i) => (
          <div key={entry.journal} className="journal-entry p-5">
            <div className="flex justify-between items-center text-[9px] font-bold uppercase tracking-tighter border-b border-gray-100 pb-2 mb-3">
              <span className="text-primary font-black">{entry.journal}</span>
              <span className="opacity-50">{entry.volume}</span>
            </div>
            <h4 className="font-display text-lg italic leading-tight mb-3">
              {entry.title}
            </h4>
            <p className="text-gray-600 leading-relaxed text-[11px] italic">
              {entry.abstract}
            </p>
          </div>
        ))}
      </div>
      <span className="timestamp">{timestamp}</span>
    </section>
  );
}
