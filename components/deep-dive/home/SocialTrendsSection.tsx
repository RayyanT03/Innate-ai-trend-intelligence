import TimestampBadge from "@/components/deep-dive/shared/TimestampBadge";
import type { SocialPlatform } from "@/types/deep-dive-home";

interface SocialTrendsSectionProps {
  timestamp: string;
  platforms: SocialPlatform[];
}

export default function SocialTrendsSection({
  timestamp,
  platforms,
}: SocialTrendsSectionProps) {
  return (
    <section>
      <div className="section-header">
        <h2 className="font-display text-3xl italic">Social Trends</h2>
        <TimestampBadge text={timestamp} />
      </div>
      <div className="bg-black text-white p-12 grid grid-cols-1 md:grid-cols-4 gap-12">
        {platforms.map((platform) => (
          <div key={platform.platform}>
            <h4 className="text-[10px] uppercase tracking-widest text-white/50 mb-6">
              Keywords: {platform.platform}
            </h4>
            <div className="space-y-4">
              {platform.keywords.map((kw, ki) => (
                <div
                  key={ki}
                  className="flex justify-between items-center text-xs border-b border-white/10 pb-2"
                >
                  <span>{kw.term}</span>
                  <span
                    className={
                      kw.isPositive ? "text-green-400" : "text-white/40"
                    }
                  >
                    {kw.change}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
