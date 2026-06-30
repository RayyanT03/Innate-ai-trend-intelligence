import SafeImage from "@/components/shared/SafeImage";
import TimestampBadge from "@/components/deep-dive/shared/TimestampBadge";
import type { FragranceColumn } from "@/types/deep-dive-home";

interface FragranceTrendsSectionProps {
  timestamp: string;
  columns: FragranceColumn[];
}

export default function FragranceTrendsSection({
  timestamp,
  columns,
}: FragranceTrendsSectionProps) {
  return (
    <section>
      <div className="section-header">
        <h2 className="font-display text-3xl italic">Fragrance Trends</h2>
        <TimestampBadge text={timestamp} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-24">
        {columns.map((column) => (
          <div key={column.category}>
            <h3 className="text-[11px] uppercase tracking-[0.4em] text-gray-400 mb-10 border-l-2 border-black pl-4">
              {column.category}
            </h3>
            <div className="space-y-12">
              {column.items.map((item) => (
                <div key={item.name} className="flex items-center gap-8">
                  {item.imageUrl ? (
                    <SafeImage
                      className="w-24 h-24 rounded-full object-cover"
                      src={item.imageUrl}
                      alt={item.name}
                      width={96}
                      height={96}
                    />
                  ) : (
                    <div className="w-24 h-24 rounded-full bg-gray-200 flex items-center justify-center italic text-xs text-gray-500 shrink-0">
                      {item.imagePlaceholder}
                    </div>
                  )}
                  <div>
                    <h4 className="font-display text-xl">{item.name}</h4>
                    <p className="text-sm text-gray-500 mt-1">
                      {item.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
