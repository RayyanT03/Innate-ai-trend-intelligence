import type {
  StrategicTakeaway,
  ReportMetadata,
} from "@/types/deep-dive-home";

interface StrategicSoWhatSectionProps {
  title: string;
  summary: string;
  takeaways: StrategicTakeaway[];
  metadata: ReportMetadata;
  lastUpdated: string;
}

export default function StrategicSoWhatSection({
  title,
  summary,
  metadata,
  lastUpdated,
}: StrategicSoWhatSectionProps) {
  return (
    <section className="bg-primary text-white py-32 group">
      <div className="max-w-[1400px] mx-auto px-8">
        <div className="flex flex-col md:flex-row justify-between items-start gap-20">
          <div className="max-w-xl">
            <div className="flex items-center gap-4 mb-8">
              <h2 className="font-display text-5xl italic">{title}</h2>
            </div>
            <p className="text-xl font-light leading-relaxed text-white/80 mb-12">
              {summary}
            </p>
            <div className="mt-12">
              <span className="text-[9px] uppercase tracking-[0.2em] text-white/40 flex items-center gap-2">
                Last Updated: {lastUpdated}
              </span>
            </div>
          </div>
          <div className="bg-black/20 p-12 w-full md:w-96 border border-white/10">
            <h4 className="text-xs font-bold tracking-widest uppercase mb-6">
              Report Metadata
            </h4>
            <div className="space-y-4 text-[11px] font-medium tracking-widest text-white/60">
              <div className="flex justify-between">
                <span>VERSION</span>
                <span>{metadata.version}</span>
              </div>
              <div className="flex justify-between">
                <span>AUTHOR</span>
                <span>{metadata.author}</span>
              </div>
              <div className="flex justify-between">
                <span>STATUS</span>
                <span>{metadata.status}</span>
              </div>
              <div className="flex justify-between">
                <span>NEXT REVIEW</span>
                <span>{metadata.nextReview}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
