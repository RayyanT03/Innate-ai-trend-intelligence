"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import SafeImage from "@/components/shared/SafeImage";
import MaterialIcon from "@/components/shared/MaterialIcon";
import Footer from "@/components/shared/Footer";
import ScrollToTop from "@/components/shared/ScrollToTop";
import HeaderSection from "./HeaderSection";
import HeroModule from "./HeroModule";
import RegenerateButton from "@/components/deep-dive/shared/RegenerateButton";
import DeepDiveSectionEditor from "@/components/deep-dive/shared/DeepDiveSectionEditor";
import CitationPreviewPanel from "@/components/deep-dive/shared/CitationPreviewPanel";
import TimestampBadge from "@/components/deep-dive/shared/TimestampBadge";
import UploadedPhotosSection from "@/components/deep-dive/shared/UploadedPhotosSection";
import {
  getPrimaryCitationDateLabel,
  toCitationSources,
} from "@/components/deep-dive/shared/citation-preview-utils";
import { decodeHtmlEntities } from "@/lib/html-entities";
import type {
  BeautyDeepDiveCardSection,
  BeautyDeepDiveData,
  BeautyDeepDiveIngredientSection,
  ThemeCategorySection,
} from "@/types/deep-dive-beauty";
import type { SectionRegenerationOptions } from "@/types/regeneration";
import type {
  CitationPreviewMetadata,
  CitationPreviewPayload,
} from "@/types/citation-preview";

interface DeepDiveBeautyLayoutProps {
  data: BeautyDeepDiveData;
  slug: string;
  category?: "home" | "beauty";
  enableRegeneration?: boolean;
  isManager?: boolean;
  activeVersion?: string;
}

function dedupeByKey<T>(items: T[], toKey: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = toKey(item);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function SectionShell({
  title,
  subtitle,
  timestamp,
  children,
}: {
  title: string;
  subtitle?: string;
  timestamp?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-8">
      <div className="section-header">
        <div>
          <h2 className="font-display text-3xl italic">
            {title}
          </h2>
          {subtitle ? (
            <p className="mt-3 max-w-3xl text-sm leading-6 text-gray-600">{subtitle}</p>
          ) : null}
        </div>
        {timestamp ? (
          <TimestampBadge text={timestamp} />
        ) : null}
      </div>
      {children}
    </section>
  );
}

type ArticleVariant = "default" | "text-focus" | "horizontal" | "compact";

function ArticleCards({
  section,
  variant = "default",
  citationCatalog,
  onOpenCitations,
}: {
  section: BeautyDeepDiveCardSection;
  variant?: ArticleVariant;
  citationCatalog?: Record<string, CitationPreviewMetadata>;
  onOpenCitations: (payload: CitationPreviewPayload) => void;
}) {
  const itemCount = section.items.length;
  const gridClass =
    variant === "horizontal"
      ? itemCount <= 2
        ? "grid gap-8 md:grid-cols-2"
        : "grid gap-8 md:grid-cols-2 lg:grid-cols-3"
      : variant === "compact"
        ? "grid gap-5 md:grid-cols-2"
        : itemCount <= 2
          ? "grid gap-8 md:grid-cols-2"
          : itemCount === 4
            ? "grid gap-8 md:grid-cols-2"
            : "grid gap-8 md:grid-cols-2 xl:grid-cols-3";

  const citationPayload = (item: BeautyDeepDiveCardSection["items"][number]) => ({
    title: item.title,
    subtitle: item.sourceLabel,
    sources: toCitationSources(item.citationUrls, {
      fallbackTitle: item.title,
      thumbnailUrl: item.imageUrl,
      metadataByUrl: citationCatalog,
    }),
  });

  // Only open the citations panel when the card actually has sources; otherwise the
  // click produced a confusing empty "No citation links available" panel.
  const openCitations = (item: BeautyDeepDiveCardSection["items"][number]) => {
    const payload = citationPayload(item);
    if (payload.sources.length > 0) onOpenCitations(payload);
  };

  // Scraped titles/excerpts carry HTML entities (e.g. "&amp;", "&rsquo;", "&eacute;")
  // from source og:title/meta; decode for display so cards don't render gibberish.
  const decodedItems = section.items.map((item) => ({
    ...item,
    title: decodeHtmlEntities(item.title),
    summary: decodeHtmlEntities(item.summary),
    sourceLabel: decodeHtmlEntities(item.sourceLabel),
  }));

  return (
    <SectionShell
      title={section.title}
      subtitle={section.subtitle}
      timestamp={section.timestamp}
    >
      <div className={gridClass}>
        {decodedItems.map((item) => {
          const citationDateLabel = getPrimaryCitationDateLabel(
            item.citationUrls,
            citationCatalog
          );
          if (variant === "text-focus") {
            return (
              <article
                key={`${item.sourceLabel}:${item.title}`}
                className="border border-gray-100 bg-white p-8 border-t-4 border-t-primary transition-shadow hover:shadow-md"
              >
                <div className={item.imageUrl ? "flex gap-4 items-start h-full" : "flex flex-col gap-3 h-full"}>
                  {item.imageUrl ? (
                    <button
                      type="button"
                      className="group/img relative w-16 h-16 shrink-0 overflow-hidden"
                      onClick={() => openCitations(item)}
                    >
                      <SafeImage
                        src={item.imageUrl}
                        alt={item.imageAlt || item.title}
                        fill
                        sizes="64px"
                        className="object-cover transition-transform duration-700 group-hover/img:scale-105"
                      />
                    </button>
                  ) : null}
                  <div className="flex flex-col gap-3 h-full min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-primary/60">
                      {item.sourceLabel}
                    </p>
                    {citationDateLabel ? (
                      <p className="mt-2 text-[9px] uppercase tracking-[0.18em] text-primary/45">
                        {citationDateLabel}
                      </p>
                    ) : null}
                    <h4 className="mt-2 text-[1.35rem] font-semibold leading-tight text-gray-900">
                      {item.title}
                    </h4>
                    <p className="text-sm italic leading-relaxed text-gray-600">
                      &ldquo;{item.summary}&rdquo;
                    </p>
                    <button
                      type="button"
                      className="mt-auto pt-3 border-t border-gray-100 w-full text-left text-xs font-semibold uppercase tracking-[0.18em] text-primary hover:text-primary/70 border-b border-primary/30 pb-0.5 hover:border-primary transition-colors"
                      onClick={() => openCitations(item)}
                    >
                      View sources
                    </button>
                  </div>
                </div>
              </article>
            );
          }

          if (variant === "horizontal") {
            return (
              <article
                key={`${item.sourceLabel}:${item.title}`}
                className="flex flex-col sm:flex-row overflow-hidden border border-gray-100 bg-white transition-shadow hover:shadow-md"
              >
                {item.imageUrl ? (
                  <button
                    type="button"
                    className="group/img relative block h-48 sm:h-auto w-full sm:w-36 sm:shrink-0 text-left overflow-hidden"
                    onClick={() => openCitations(item)}
                  >
                    <SafeImage
                      src={item.imageUrl}
                      alt={item.imageAlt || item.title}
                      fill
                      sizes="(max-width: 640px) 100vw, 192px"
                      className="object-cover transition-transform duration-700 group-hover/img:scale-105"
                    />
                  </button>
                ) : null}
                <div className="space-y-3 p-6">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-primary/60">
                      {item.sourceLabel}
                    </p>
                    {citationDateLabel ? (
                      <p className="mt-2 text-[9px] uppercase tracking-[0.18em] text-primary/45">
                        {citationDateLabel}
                      </p>
                    ) : null}
                    <h4 className="mt-2 text-base font-semibold leading-tight text-gray-900 line-clamp-2">
                      {item.title}
                    </h4>
                  </div>
                  <p className="text-sm leading-6 text-gray-700 line-clamp-2">{item.summary}</p>
                  <button
                    type="button"
                    className="text-xs font-semibold uppercase tracking-[0.18em] text-primary hover:text-primary/70 border-b border-primary/30 pb-0.5 hover:border-primary transition-colors"
                    onClick={() => openCitations(item)}
                  >
                    View sources
                  </button>
                </div>
              </article>
            );
          }

          if (variant === "compact") {
            return (
              <article
                key={`${item.sourceLabel}:${item.title}`}
                className="border border-gray-100 bg-white p-5 transition-shadow hover:shadow-md"
              >
                <div className={item.imageUrl ? "flex gap-4 items-start" : "space-y-3"}>
                  {item.imageUrl ? (
                    <button
                      type="button"
                      className="group/img relative w-14 h-14 shrink-0 overflow-hidden"
                      onClick={() => openCitations(item)}
                    >
                      <SafeImage
                        src={item.imageUrl}
                        alt={item.imageAlt || item.title}
                        fill
                        sizes="56px"
                        className="object-cover transition-transform duration-700 group-hover/img:scale-105"
                      />
                    </button>
                  ) : null}
                  <div className="space-y-3 min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-primary/60">
                      {item.sourceLabel}
                    </p>
                    {citationDateLabel ? (
                      <p className="mt-2 text-[9px] uppercase tracking-[0.18em] text-primary/45">
                        {citationDateLabel}
                      </p>
                    ) : null}
                    <h4 className="mt-2 text-base font-semibold leading-tight text-gray-900">
                      {item.title}
                    </h4>
                    <p className="text-sm leading-6 text-gray-700 line-clamp-4">{item.summary}</p>
                    <button
                      type="button"
                      className="text-xs font-semibold uppercase tracking-[0.18em] text-primary hover:text-primary/70 border-b border-primary/30 pb-0.5 hover:border-primary transition-colors"
                      onClick={() => openCitations(item)}
                    >
                      View sources
                    </button>
                  </div>
                </div>
              </article>
            );
          }

          // default variant
          return (
            <article
              key={`${item.sourceLabel}:${item.title}`}
              className="overflow-hidden border border-gray-100 bg-white transition-shadow hover:shadow-md"
            >
              {item.imageUrl ? (
                <button
                  type="button"
                  className="group/img relative block h-40 w-full text-left overflow-hidden"
                  onClick={() => openCitations(item)}
                >
                  <SafeImage
                    src={item.imageUrl}
                    alt={item.imageAlt || item.title}
                    fill
                    sizes="(max-width: 768px) 100vw, 33vw"
                    className="object-cover transition-transform duration-700 group-hover/img:scale-105"
                  />
                </button>
              ) : null}
              <div className="space-y-3 p-6">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-primary/60">
                    {item.sourceLabel}
                  </p>
                  {citationDateLabel ? (
                    <p className="mt-2 text-[9px] uppercase tracking-[0.18em] text-primary/45">
                      {citationDateLabel}
                    </p>
                  ) : null}
                  <h4 className="mt-2 text-[1.35rem] font-semibold leading-tight text-gray-900">
                    {item.title}
                  </h4>
                </div>
                <p className="text-sm leading-6 text-gray-700 line-clamp-4">{item.summary}</p>
                <button
                  type="button"
                  className="text-xs font-semibold uppercase tracking-[0.18em] text-primary hover:text-primary/70 border-b border-primary/30 pb-0.5 hover:border-primary transition-colors"
                  onClick={() => openCitations(item)}
                >
                  View sources
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </SectionShell>
  );
}

function IngredientCards({
  section,
  citationCatalog,
  onOpenCitations,
}: {
  section: BeautyDeepDiveIngredientSection;
  citationCatalog?: Record<string, CitationPreviewMetadata>;
  onOpenCitations: (payload: CitationPreviewPayload) => void;
}) {
  return (
    <SectionShell
      title={section.title}
      subtitle={section.subtitle}
      timestamp={section.timestamp}
    >
      <div className="grid gap-6 md:grid-cols-2">
        {section.items.map((item) => {
          const citationDateLabel = getPrimaryCitationDateLabel(
            item.citationUrls,
            citationCatalog
          );
          return (
          <article
            key={`${item.ingredient}:${item.sourceLabel}`}
            className="flex flex-col sm:flex-row gap-5 border border-gray-100 bg-white p-6 border-l-4 border-l-primary transition-shadow hover:shadow-md"
          >
            {item.imageUrl ? (
              <button
                type="button"
                className="group/img relative h-48 w-full sm:h-28 sm:w-28 sm:shrink-0 overflow-hidden"
                onClick={() =>
                  onOpenCitations({
                    title: item.ingredient,
                    subtitle: item.sourceLabel,
                    sources: toCitationSources(item.citationUrls, {
                      fallbackTitle: item.ingredient,
                      thumbnailUrl: item.imageUrl,
                      metadataByUrl: citationCatalog,
                    }),
                  })
                }
              >
                <SafeImage
                  src={item.imageUrl}
                  alt={item.imageAlt || item.ingredient}
                  fill
                  sizes="112px"
                  className="object-cover transition-transform duration-700 group-hover/img:scale-105"
                />
              </button>
            ) : null}
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-primary/60">
                {item.sourceLabel}
              </p>
              {citationDateLabel ? (
                <p className="mt-2 text-[9px] uppercase tracking-[0.18em] text-primary/45">
                  {citationDateLabel}
                </p>
              ) : null}
              <h4 className="mt-2 text-xl font-semibold text-gray-900">
                {item.ingredient}
              </h4>
              <p className="mt-2 text-sm leading-6 text-gray-700">{item.summary}</p>
              <button
                type="button"
                className="mt-3 text-xs font-semibold uppercase tracking-[0.18em] text-primary hover:text-primary/70 border-b border-primary/30 pb-0.5 hover:border-primary transition-colors"
                onClick={() =>
                  onOpenCitations({
                    title: item.ingredient,
                    subtitle: item.sourceLabel,
                    sources: toCitationSources(item.citationUrls, {
                      fallbackTitle: item.ingredient,
                      thumbnailUrl: item.imageUrl,
                      metadataByUrl: citationCatalog,
                    }),
                  })
                }
              >
                View sources
              </button>
            </div>
          </article>
          );
        })}
      </div>
    </SectionShell>
  );
}

function MarketMetrics({
  title,
  subtitle,
  timestamp,
  metrics,
  citationCatalog,
  onOpenCitations,
}: BeautyDeepDiveData["marketDynamics"] & {
  citationCatalog?: Record<string, CitationPreviewMetadata>;
  onOpenCitations: (payload: CitationPreviewPayload) => void;
}) {
  const uniqueMetrics = dedupeByKey(
    metrics,
    (metric) => `${metric.label}:${metric.value}`
  );

  return (
    <SectionShell title={title} subtitle={subtitle} timestamp={timestamp}>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {uniqueMetrics.map((metric, index) => {
          const citationDateLabel = getPrimaryCitationDateLabel(
            metric.citationUrls,
            citationCatalog
          );
          return (
          <button
            key={`${metric.label}:${metric.value}:${metric.sourceLabel || ""}:${index}`}
            type="button"
            className="text-left rounded-md border border-gray-200 bg-white p-5 min-h-[170px] flex flex-col gap-3 transition-colors hover:border-primary/40"
            onClick={() =>
              onOpenCitations({
                title: metric.label,
                subtitle: metric.sourceLabel || metric.asOf,
                sources: toCitationSources(metric.citationUrls || [], {
                  fallbackTitle: metric.label,
                  metadataByUrl: citationCatalog,
                }),
              })
            }
          >
            <p className="text-[10px] tracking-widest uppercase text-gray-500">
              {metric.label}
            </p>
            <p className={`font-display font-light leading-tight text-gray-900 ${
              metric.value.length > 6 ? "text-xl lg:text-2xl" : "text-3xl lg:text-4xl"
            }`}>
              {metric.value}
            </p>
            <p className="text-xs leading-relaxed flex-1 text-gray-600">
              {metric.description}
            </p>
            <div className="text-[10px] uppercase tracking-widest text-primary/70">
              {metric.sourceLabel || "Citation-backed metric"}
              {metric.asOf ? ` • ${metric.asOf}` : ""}
              {citationDateLabel ? (
                <span className="block mt-1 text-primary/50">
                  {citationDateLabel}
                </span>
              ) : null}
            </div>
          </button>
          );
        })}
      </div>
    </SectionShell>
  );
}

function SocialSignalSection({
  section,
  onOpenCitations,
}: {
  section: NonNullable<BeautyDeepDiveData["socialPulse"]>;
  onOpenCitations: (payload: CitationPreviewPayload) => void;
}) {
  const instagramImages = section.instagram.images.slice(0, 3);
  const redditThreads = section.reddit.threads.slice(0, 3);

  return (
    <SectionShell
      title={section.title}
      subtitle={section.subtitle}
      timestamp={section.timestamp}
    >
      <div className="grid gap-6 xl:grid-cols-[1.15fr_0.95fr_0.9fr]">
        <article className="border border-gray-100 bg-white p-6 transition-shadow hover:shadow-md">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-primary/60">
                Instagram
              </p>
              <h4 className="mt-2 text-xl font-semibold text-gray-900">
                Visual trend alignment
              </h4>
            </div>
            <span className="text-[10px] uppercase tracking-[0.2em] text-gray-400">
              {section.instagram.hashtagPlaceholder}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {instagramImages.map((image, index) => (
              <button
                key={`${image.url}:${index}`}
                type="button"
                className="relative aspect-square overflow-hidden text-left"
                onClick={() =>
                  onOpenCitations({
                    title: `Instagram signal ${index + 1}`,
                    subtitle: section.subtitle,
                    sources: toCitationSources(image.citationUrls || [image.url], {
                      fallbackTitle: section.title,
                      thumbnailUrl: image.url,
                    }),
                  })
                }
              >
                <SafeImage
                  src={image.url}
                  alt={image.alt}
                  fill
                  sizes="(max-width: 1280px) 50vw, 18vw"
                  className="object-cover"
                />
              </button>
            ))}
            <div className="flex items-center justify-center bg-gray-50 p-4 text-center text-[10px] uppercase tracking-[0.2em] text-gray-400">
              {section.instagram.hashtagPlaceholder}
            </div>
          </div>
          <p className="mt-4 text-sm leading-6 text-gray-600">
            {section.instagram.caption}
          </p>
        </article>

        <article className="overflow-hidden border border-gray-100 bg-white transition-shadow hover:shadow-md">
          <button
            type="button"
            className="group/tik relative block h-[220px] w-full text-left overflow-hidden"
            onClick={() =>
              onOpenCitations({
                title: "TikTok trend signal",
                subtitle: section.tiktok.username,
                sources: toCitationSources(
                  section.tiktok.citationUrls || [section.tiktok.imageUrl],
                  {
                    fallbackTitle: section.title,
                    thumbnailUrl: section.tiktok.imageUrl,
                  }
                ),
              })
            }
          >
            <SafeImage
              src={section.tiktok.imageUrl}
              alt={section.tiktok.imageAlt}
              fill
              sizes="(max-width: 1280px) 100vw, 28vw"
              className="object-cover transition-transform duration-700 group-hover/tik:scale-105"
            />
            <div className="absolute inset-0 bg-black/10 group-hover/tik:bg-black/40 transition-colors flex items-center justify-center">
              <span className="material-symbols-outlined text-white text-6xl opacity-80">play_arrow</span>
            </div>
          </button>
          <div className="space-y-3 p-6">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-primary/60">
              TikTok
            </p>
            <h4 className="text-xl font-semibold text-gray-900">
              Viral routine translation
            </h4>
            <p className="text-sm leading-6 text-gray-600">
              {section.tiktok.username}
            </p>
            <p className="text-sm font-medium text-gray-900">{section.tiktok.stats}</p>
          </div>
        </article>

        <article className="border border-gray-100 bg-white p-6 transition-shadow hover:shadow-md">
          <div className="mb-5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-primary/60">
              Community
            </p>
            <h4 className="mt-2 text-xl font-semibold text-gray-900">
              Reddit conversation
            </h4>
          </div>
          <div className="space-y-4">
            {redditThreads.map((thread) => (
              <button
                key={thread.title}
                type="button"
                className="w-full border border-gray-100 bg-cream/40 p-4 text-left transition-colors hover:border-primary/30 shadow-sm"
                onClick={() =>
                  onOpenCitations({
                    title: thread.title,
                    subtitle: thread.subreddit,
                    sources: toCitationSources(
                      thread.threadUrl ? [thread.threadUrl] : [],
                      {
                        fallbackTitle: thread.title,
                      }
                    ),
                  })
                }
              >
                <p className="text-[10px] uppercase tracking-[0.18em] text-primary/60">
                  {thread.subreddit} • {thread.timeAgo}
                </p>
                <p className="mt-2 text-sm font-medium leading-6 text-gray-900">
                  {thread.title}
                </p>
                <p className="mt-3 text-[10px] uppercase tracking-[0.18em] text-gray-400">
                  {thread.upvotes} • {thread.comments}
                </p>
              </button>
            ))}
          </div>
        </article>
      </div>
    </SectionShell>
  );
}

function ThemeCategorySectionBlock({
  section,
}: {
  section: ThemeCategorySection;
}) {
  const uniqueTrends = dedupeByKey(section.trends, (trend) => trend.slug);

  return (
    <SectionShell
      title={section.categoryTitle}
      subtitle={`Supporting trends from ${section.categoryTitle}`}
    >
      <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
        {uniqueTrends.map((trend, index) => {
          const fallbackSources = (trend.alternativeImages || [])
            .map((img) => img.imageUrl)
            .filter((src) => src !== trend.imageUrl);

          return (
            <Link
              key={`${trend.slug}:${index}`}
              href={trend.deepDiveHref}
              className="group cursor-pointer block h-full"
            >
              <div className="standard-aspect overflow-hidden mb-5 bg-gray-50 border border-gray-100 relative">
                <SafeImage
                  src={trend.imageUrl}
                  fallbackSources={fallbackSources}
                  alt={trend.imageAlt}
                  fill
                  unoptimized={trend.imageUrl.startsWith("http")}
                  fallbackText={trend.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                />
              </div>
              <h3 className="font-display text-xl leading-tight group-hover:text-primary transition-colors italic clamp-3 mb-2">
                {trend.title}
              </h3>
              {trend.confidence ? (
                <p className="text-[9px] uppercase tracking-[0.2em] text-primary/40 font-bold mb-2">
                  {trend.confidence} confidence
                </p>
              ) : null}
              <p className="text-sm text-gray-600 leading-relaxed font-light clamp-3">
                {trend.description}
              </p>
            </Link>
          );
        })}
      </div>
    </SectionShell>
  );
}

export default function DeepDiveBeautyLayout({
  data: initialData,
  slug,
  category = "beauty",
  enableRegeneration = true,
  isManager = false,
  activeVersion,
}: DeepDiveBeautyLayoutProps) {
  const [data, setData] = useState(initialData);
  const [citationPreview, setCitationPreview] =
    useState<CitationPreviewPayload | null>(null);
  const [regeneratingSection, setRegeneratingSection] = useState<string | null>(
    null
  );
  const router = useRouter();
  const marketMetrics = dedupeByKey(
    data.marketDynamics?.metrics || [],
    (metric) => `${metric.label}:${metric.value}`
  );
  const citationCatalog = data.citationCatalog;

  const handleRegenerate = useCallback(
    async (sectionKey: string, options: SectionRegenerationOptions) => {
      setRegeneratingSection(sectionKey);

      try {
        const res = await fetch("/api/deep-dive/generate-section", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            category,
            slug,
            sectionKey,
            ...(options.promptOverride
              ? { promptOverride: options.promptOverride }
              : {}),
            ...(options.sourceGroups !== undefined
              ? { sourceGroups: options.sourceGroups }
              : {}),
          }),
        });

        if (!res.ok) {
          const err = await res.json();
          console.error("Regeneration failed:", err);
          return;
        }

        const result = await res.json();
        setData(result.data as BeautyDeepDiveData);
        router.refresh();
      } catch (error) {
        console.error("Regeneration error:", error);
      } finally {
        setRegeneratingSection(null);
      }
    },
    [category, slug, router]
  );

  function sectionProps(sectionKey: string, sectionLabel: string) {
    return {
      sectionKey,
      sectionLabel,
      promptEndpoint: `/api/deep-dive/generate-section?category=${encodeURIComponent(category)}&slug=${encodeURIComponent(
        slug
      )}&sectionKey=${encodeURIComponent(sectionKey)}`,
      sectionData: (data[sectionKey as keyof BeautyDeepDiveData] ?? {}) as Record<
        string,
        unknown
      >,
      isEditing: false,
      isRegenerating: regeneratingSection === sectionKey,
      onStartEdit: () => {},
      onCancelEdit: () => {},
      onSave: () => {},
      onRegenerate: (options: SectionRegenerationOptions) =>
        handleRegenerate(sectionKey, options),
    };
  }

  function renderSection(
    sectionKey: string,
    sectionLabel: string,
    content: React.ReactNode
  ) {
    if (!enableRegeneration) {
      return content;
    }
    return (
      <DeepDiveSectionEditor {...sectionProps(sectionKey, sectionLabel)}>
        {content}
      </DeepDiveSectionEditor>
    );
  }

  return (
    <div
      data-theme="beauty"
      className="bg-cream text-gray-900 font-body selection:bg-primary selection:text-white"
    >
      <HeaderSection title={data.title} />
      <HeroModule
        trendLabel={data.trendLabel}
        title={data.title}
        description={data.heroDescription}
        imageUrl={data.heroImageUrl}
        imageAlt={data.heroImageAlt}
        quote={data.heroQuote}
        timestamp={data.heroTimestamp}
        heroCitationUrls={data.heroCitationUrls}
        citationCatalog={citationCatalog}
        onOpenCitations={(payload) => setCitationPreview(payload)}
      />
      <main className="relative mx-auto max-w-[1400px] px-8 py-24 space-y-32">
        <div className="absolute top-6 right-8 z-[70]">
          {enableRegeneration ? (
            <RegenerateButton category={category} slug={slug} trendName={data.title} />
          ) : null}
        </div>

        {data.keyProofPoints ? (
          renderSection(
            "keyProofPoints",
            "Key Sources",
            <ArticleCards
              section={data.keyProofPoints}
              variant="default"
              citationCatalog={citationCatalog}
              onOpenCitations={setCitationPreview}
            />
          )
        ) : null}

        {marketMetrics.length
          ? renderSection(
              "marketDynamics",
              "Market Dynamics",
              <MarketMetrics
                {...data.marketDynamics}
                metrics={marketMetrics}
                citationCatalog={citationCatalog}
                onOpenCitations={setCitationPreview}
              />
            )
          : null}

        {data.industryIntelligence?.items?.length ? (
          renderSection(
            "industryIntelligence",
            "Industry Intelligence",
            <ArticleCards
              section={data.industryIntelligence}
              variant="text-focus"
              citationCatalog={citationCatalog}
              onOpenCitations={setCitationPreview}
            />
          )
        ) : null}

        {data.academicReports?.items?.length ? (
          renderSection(
            "academicReports",
            "Academic Reports",
            <ArticleCards
              section={data.academicReports}
              variant="horizontal"
              citationCatalog={citationCatalog}
              onOpenCitations={setCitationPreview}
            />
          )
        ) : null}

        {data.pressNews?.items?.length ? (
          renderSection(
            "pressNews",
            "Press & News",
            <ArticleCards
              section={data.pressNews}
              variant="horizontal"
              citationCatalog={citationCatalog}
              onOpenCitations={setCitationPreview}
            />
          )
        ) : null}

        {data.productImpacts?.items?.length ? (
          renderSection(
            "productImpacts",
            "Product Impacts",
            <ArticleCards
              section={data.productImpacts}
              variant="compact"
              citationCatalog={citationCatalog}
              onOpenCitations={setCitationPreview}
            />
          )
        ) : null}

        {data.ingredientTrends?.items?.length ? (
          renderSection(
            "ingredientTrends",
            "Ingredient Trends",
            <IngredientCards
              section={data.ingredientTrends}
              citationCatalog={citationCatalog}
              onOpenCitations={setCitationPreview}
            />
          )
        ) : null}

        {data.categorySections?.map((catSection) => (
          <ThemeCategorySectionBlock
            key={catSection.categoryId}
            section={catSection}
          />
        ))}

        {data.socialPulse &&
        (data.socialPulse.instagram.images.length > 0 ||
          data.socialPulse.tiktok.imageUrl ||
          data.socialPulse.reddit.threads.length > 0) ? (
          <SocialSignalSection
            section={data.socialPulse}
            onOpenCitations={setCitationPreview}
          />
        ) : null}

        {(data.uploadedPhotos?.photos?.length || isManager) ? (
          <UploadedPhotosSection
            category={category}
            slug={slug}
            section={data.uploadedPhotos}
            isManager={isManager}
            activeVersion={activeVersion}
          />
        ) : null}
      </main>

      {data.strategicSoWhat ? (
        renderSection(
          "strategicSoWhat",
          "Strategic So What",
          <section className="bg-primary text-white py-32 group">
            <div className="max-w-[1400px] mx-auto px-8">
              <div className="flex flex-col md:flex-row justify-between items-start gap-20">
                <div className="max-w-xl">
                  <div className="flex items-center gap-4 mb-8">
                    <h2 className="font-display text-5xl italic">
                      {data.strategicSoWhat.title}
                    </h2>
                  </div>
                  <p className="text-xl font-light leading-relaxed text-white/80 mb-12">
                    {data.strategicSoWhat.description}
                  </p>
                  {data.strategicSoWhat.timestamp ? (
                    <div className="mt-12">
                      <span className="text-[9px] uppercase tracking-[0.2em] text-white/40 flex items-center gap-2">
                        {data.strategicSoWhat.timestamp}
                      </span>
                    </div>
                  ) : null}
                </div>
                <div className="bg-black/20 p-12 w-full md:w-96 border border-white/10">
                  <h4 className="text-xs font-bold tracking-widest uppercase mb-6">
                    Report Metadata
                  </h4>
                  <div className="space-y-4 text-[11px] font-medium tracking-widest text-white/60">
                    <div className="flex justify-between">
                      <span>CATEGORY</span>
                      <span>{category === "home" ? "Home" : "Beauty"}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>TREND</span>
                      <span>{data.title}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )
      ) : null}

      <Footer variant="deep-dive" />
      <ScrollToTop />
      <CitationPreviewPanel
        payload={citationPreview}
        onClose={() => setCitationPreview(null)}
      />
    </div>
  );
}
