import TimestampBadge from "@/components/deep-dive/shared/TimestampBadge";
import type { PaletteColor } from "@/types/deep-dive-home";

interface PaletteSectionProps {
  timestamp: string;
  colors: PaletteColor[];
}

export default function PaletteSection({
  timestamp,
  colors,
}: PaletteSectionProps) {
  return (
    <section>
      <div className="section-header">
        <h2 className="font-display text-3xl italic">The Grounded Palette</h2>
        <TimestampBadge text={timestamp} />
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
        {colors.map((color) => (
          <div key={color.code} className="bg-white p-4 shadow-sm">
            <div
              className="aspect-square mb-4"
              style={{ backgroundColor: color.hex || "#888888" }}
            />
            <p className="font-medium text-xs">{color.name}</p>
            <p className="text-[10px] text-gray-400 mt-1">{color.code}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
