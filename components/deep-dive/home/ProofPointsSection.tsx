import MaterialIcon from "@/components/shared/MaterialIcon";
import TimestampBadge from "@/components/deep-dive/shared/TimestampBadge";
import type { ProofPoint } from "@/types/deep-dive-home";

interface ProofPointsSectionProps {
  proofPoints: ProofPoint[];
}

export default function ProofPointsSection({
  proofPoints,
}: ProofPointsSectionProps) {
  return (
    <section>
      <div className="section-header">
        <h2 className="font-display text-3xl italic">Key Sources</h2>
        <TimestampBadge text="Updated: 2026" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-12">
        {proofPoints.map((point) => (
          <div key={point.citation} className="p-8 bg-white border border-gray-100">
            <div className="h-8 mb-6 flex items-center grayscale opacity-60">
              {point.sourceType === "text" ? (
                <span className="font-bold tracking-tighter text-xl uppercase">
                  {point.source}
                </span>
              ) : (
                <MaterialIcon
                  name={point.sourceIcon || "analytics"}
                  className="text-3xl"
                />
              )}
            </div>
            <p className="text-sm leading-relaxed text-gray-600 italic">
              &ldquo;{point.quote}&rdquo;
            </p>
            <span className="text-[10px] text-gray-400 mt-4 block">
              {point.citation}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
