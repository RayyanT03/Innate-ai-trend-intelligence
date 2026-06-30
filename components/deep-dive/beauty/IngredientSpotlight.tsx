import EditButton from "@/components/deep-dive/shared/EditButton";
import type { IngredientData } from "@/types/deep-dive-beauty";

interface IngredientSpotlightProps {
  data: IngredientData;
  timestamp: string;
}

export default function IngredientSpotlight({
  data,
  timestamp,
}: IngredientSpotlightProps) {
  return (
    <section className="lg:col-span-8 module-container p-12 bg-white">
      <EditButton label="Edit Ingredients" className="text-black" />
      <div className="nutrition-label text-black w-full">
        <h2>{data.title}</h2>
        <div className="font-bold text-sm mb-1 uppercase">
          {data.metricLabel}
        </div>
        <div className="font-bold text-sm mb-2">{data.category}</div>
        <div className="medium-border" />
        <div className="flex justify-between font-black text-xl py-2">
          <span>Key Popularity Factors</span>
          <span>Growth*</span>
        </div>
        <div className="thick-border" />
        <ul className="space-y-0 text-base font-bold">
          {data.rows.map((row, i) => (
            <li
              key={row.label}
              className={`flex justify-between thin-border py-4${
                row.indented ? " pl-6 italic font-normal" : ""
              }`}
            >
              {row.indented ? (
                <span>{row.label}</span>
              ) : (
                <span className="flex gap-2">
                  <span>&bull;</span> {row.label}
                </span>
              )}
              <span>{row.value}</span>
            </li>
          ))}
        </ul>
        <div className="medium-border py-1" />
        <div className="text-[11px] mt-4 leading-relaxed font-medium">
          {data.footerNote}
        </div>
        <div className="thick-border mt-2" />
        <div className="mt-4 text-[10px] uppercase tracking-tighter font-black">
          {data.footerLabel}
        </div>
      </div>
      <span className="timestamp">{timestamp}</span>
    </section>
  );
}
