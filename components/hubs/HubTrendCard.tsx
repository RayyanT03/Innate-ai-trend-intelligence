import Link from "next/link";
import SafeImage from "@/components/shared/SafeImage";
import MaterialIcon from "@/components/shared/MaterialIcon";
import type { HomeTrend, SectionVariant } from "@/types/home";
import {
  getCuratedFallbackImagePool,
  getCuratedFallbackImageUrl,
} from "@/lib/fallback-images";

interface HubTrendCardProps {
  trend: HomeTrend;
  variant: SectionVariant;
  deepDiveCategory: "home" | "beauty";
  themeTag?: "Sustained" | "Emerging";
}

export default function HubTrendCard({
  trend,
  variant,
  deepDiveCategory,
  themeTag,
}: HubTrendCardProps) {
  const href = `/deep-dive/${deepDiveCategory}/${trend.slug}`;
  const curatedFallback = getCuratedFallbackImageUrl(
    deepDiveCategory,
    trend.cardId || trend.slug || trend.title
  );
  const imageUrl = trend.imageUrl || curatedFallback;
  const unoptimizedImage = imageUrl.startsWith("http") || imageUrl.endsWith(".svg");
  const fallbackSources = [
    ...(trend.alternativeImages || [])
    .map((image) => image.imageUrl)
    .filter((src) => src !== imageUrl),
    curatedFallback,
    ...getCuratedFallbackImagePool(deepDiveCategory),
  ].filter((src, index, arr) => src && arr.indexOf(src) === index);
  const deepDiveBadge =
    trend.deepDiveStatus === "pending" ? (
      <div className="pointer-events-none absolute top-3 right-3 z-10 flex items-center gap-1 bg-amber-50/95 backdrop-blur px-2 py-1 border border-amber-200 shadow-sm text-[9px] font-bold tracking-widest uppercase text-amber-700">
        <MaterialIcon name="hourglass_top" className="text-xs" />
        Deep Dive Generating
      </div>
    ) : trend.hasGeneratedDeepDive ? (
      <div className="pointer-events-none absolute top-3 right-3 z-10 flex items-center gap-1 bg-white/92 backdrop-blur px-2 py-1 border border-primary/10 shadow-sm text-[9px] font-bold tracking-widest uppercase text-primary">
        <MaterialIcon name="auto_awesome" className="text-xs" />
        Deep Dive Ready
      </div>
    ) : null;

  const themeTagBadge = themeTag ? (
    <div className={`pointer-events-none absolute top-3 left-3 z-10 backdrop-blur px-2.5 py-1 border shadow-sm text-[8px] font-bold tracking-[0.2em] uppercase ${
      themeTag === "Sustained"
        ? "bg-white/92 border-primary/10 text-primary/60"
        : "bg-white/92 border-amber-200/60 text-amber-700/70"
    }`}>
      {themeTag}
    </div>
  ) : null;

  if (variant === "tinted") {
    return (
      <Link
        href={href}
        className="trend-card-hover bg-white p-4 group cursor-pointer border border-primary/5 block h-full"
      >
        <div className="standard-aspect overflow-hidden mb-5 bg-gray-50 border border-gray-100 relative">
          {deepDiveBadge}
          {themeTagBadge}
          <SafeImage
            src={imageUrl}
            fallbackSources={fallbackSources}
            alt={trend.imageAlt}
            fill
            unoptimized={unoptimizedImage}
            fallbackText={trend.title}
            className="pointer-events-none w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
          />
        </div>
        <h3 className="font-display text-xl leading-tight group-hover:text-primary transition-colors italic clamp-3 mb-2 min-h-[3.2rem]">
          {trend.title}
        </h3>
        <p className="text-sm text-gray-600 leading-relaxed font-light clamp-3">
          {trend.description}
        </p>
      </Link>
    );
  }

  if (variant === "mindset") {
    return (
      <Link
        href={href}
        className="group cursor-pointer block h-full"
      >
        <div className="standard-aspect relative mb-5 overflow-hidden bg-gray-50 border border-gray-100">
          {deepDiveBadge}
          {!trend.badge && themeTagBadge}
          <SafeImage
            src={imageUrl}
            fallbackSources={fallbackSources}
            alt={trend.imageAlt}
            fill
            unoptimized={unoptimizedImage}
            fallbackText={trend.title}
            className="pointer-events-none w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
          />
          {trend.badge && (
            <div className="pointer-events-none absolute top-4 left-4 bg-white/90 backdrop-blur px-3 py-1 text-[9px] font-bold tracking-widest text-primary uppercase">
              {trend.badge}
            </div>
          )}
        </div>
        <h3 className="font-display text-xl leading-tight group-hover:text-primary transition-colors italic clamp-3 mb-2 min-h-[3.2rem]">
          {trend.title}
        </h3>
        <p className="text-sm text-gray-600 leading-relaxed font-light clamp-3">
          {trend.description}
        </p>
      </Link>
    );
  }

  if (variant === "retailer") {
    return (
      <Link
        href={href}
        className="border border-gray-100 p-6 bg-white group hover:border-primary/20 transition-all shadow-sm block h-full"
      >
        <div className="standard-aspect overflow-hidden mb-5 bg-gray-50 border border-gray-100 relative">
          {deepDiveBadge}
          {themeTagBadge}
          <SafeImage
            src={imageUrl}
            fallbackSources={fallbackSources}
            alt={trend.imageAlt}
            fill
            unoptimized={unoptimizedImage}
            fallbackText={trend.title}
            className="pointer-events-none w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
          />
        </div>
        <h3 className="font-display text-xl leading-tight group-hover:text-primary transition-colors italic clamp-3 mb-2 min-h-[3.2rem]">
          {trend.title}
        </h3>
        {trend.quote && (
          <p className="text-sm text-gray-500 italic mb-4 clamp-3">
            &ldquo;{trend.quote}&rdquo;
          </p>
        )}
        {trend.status && (
          <p className="text-[9px] text-gray-400 uppercase tracking-[0.2em] border-t pt-4">
            Status: {trend.status}
          </p>
        )}
      </Link>
    );
  }

  return (
    <Link
      href={href}
      className="trend-card-hover group cursor-pointer block h-full"
    >
      <div className="standard-aspect overflow-hidden mb-5 bg-gray-50 border border-gray-100 relative">
        {deepDiveBadge}
        {themeTagBadge}
        <SafeImage
          src={imageUrl}
          fallbackSources={fallbackSources}
          alt={trend.imageAlt}
          fill
          unoptimized={unoptimizedImage}
          fallbackText={trend.title}
          className="pointer-events-none w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
        />
      </div>
      <h3 className="font-display text-xl leading-tight group-hover:text-primary transition-colors italic clamp-3 mb-2 min-h-[3.2rem]">
        {trend.title}
      </h3>
      <p className="text-sm text-gray-600 leading-relaxed font-light clamp-3">
        {trend.description}
      </p>
    </Link>
  );
}
