import MaterialIcon from "@/components/shared/MaterialIcon";
import type { StrategicTakeaway } from "@/types/deep-dive-beauty";

interface StrategicSoWhatProps {
  title: string;
  description: string;
  takeawaysTitle: string;
  takeaways: StrategicTakeaway[];
  timestamp: string;
}

export default function StrategicSoWhat({
  title,
  description,
  timestamp,
}: StrategicSoWhatProps) {
  return (
    <section className="bg-primary text-white py-24 px-12 -mx-8 relative">
      <button className="absolute top-8 right-8 text-white/40 hover:text-white flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest">
        Edit Strategy{" "}
        <MaterialIcon name="edit_note" />
      </button>
      <div className="max-w-7xl mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-24 items-start">
          <div>
            <h2 className="font-display text-7xl mb-12 italic">{title}</h2>
            <p className="text-2xl font-light leading-relaxed opacity-90">
              {description}
            </p>
          </div>
          <div className="space-y-12 bg-white/5 p-12 backdrop-blur-sm border border-white/10">
            <div>
              <h4 className="text-xs uppercase tracking-[0.3em] font-black mb-10 opacity-60">
                Report Metadata
              </h4>
            </div>
          </div>
        </div>
      </div>
      <span className="timestamp text-white/30 bottom-8">{timestamp}</span>
    </section>
  );
}
