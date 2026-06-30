import SafeImage from "@/components/shared/SafeImage";
import TimestampBadge from "@/components/deep-dive/shared/TimestampBadge";
import type { TradeShow } from "@/types/deep-dive-home";

interface TradeShowsSectionProps {
  timestamp: string;
  shows: TradeShow[];
}

function ShowImages({ images, name }: { images: string[]; name: string }) {
  return (
    <div className="grid grid-cols-2 gap-4">
      {images.map((img, i) => (
        <SafeImage
          key={`${name}-${i}-${img}`}
          className="w-full aspect-square object-cover"
          src={img}
          alt={`${name} photo ${i + 1}`}
          width={400}
          height={400}
        />
      ))}
    </div>
  );
}

function ShowText({ show }: { show: TradeShow }) {
  return (
    <div className="flex flex-col justify-center">
      <span className="text-[10px] uppercase tracking-[0.4em] text-gray-400 block mb-4">
        {show.location}
      </span>
      <h3 className="font-display text-4xl italic mb-8">{show.name}</h3>
      <ul className="space-y-10">
        {show.insights.map((insight, i) => (
          <li key={insight.number} className="flex gap-6">
            <span className="font-display text-4xl text-gray-200">
              {insight.number}
            </span>
            <div>
              <h4 className="text-xs font-bold tracking-widest uppercase mb-2">
                {insight.title}
              </h4>
              <p className="text-sm text-gray-500 leading-relaxed">
                {insight.description}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function TradeShowsSection({
  timestamp,
  shows,
}: TradeShowsSectionProps) {
  return (
    <section>
      <div className="section-header">
        <h2 className="font-display text-3xl italic">Trade Show Insights</h2>
        <TimestampBadge text={timestamp} />
      </div>
      <div className="space-y-24">
        {shows.map((show, i) => (
          <div key={`${show.name}-${i}`} className="grid grid-cols-1 lg:grid-cols-2 gap-20">
            {show.layoutOrder === "images-first" ? (
              <>
                <ShowImages images={show.images} name={show.name} />
                <ShowText show={show} />
              </>
            ) : (
              <>
                <div className="order-2 lg:order-1">
                  <ShowText show={show} />
                </div>
                <div className="grid grid-cols-2 gap-4 order-1 lg:order-2">
                  {show.images.map((img, ii) => (
                    <SafeImage
                      key={`${show.name}-${ii}-${img}`}
                      className="w-full aspect-square object-cover"
                      src={img}
                      alt={`${show.name} photo ${ii + 1}`}
                      width={400}
                      height={400}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
