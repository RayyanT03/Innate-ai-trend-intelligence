"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import MaterialIcon from "@/components/shared/MaterialIcon";
import { decodeHtmlEntities } from "@/lib/html-entities";
import type {
  DeepDiveRefreshNotificationLedger,
  DeepDiveRefreshNotificationRun,
  DeepDiveRefreshNotificationSource,
} from "@/lib/deep-dive-refresh-notifications";

interface NotificationsClientProps {
  ledger: DeepDiveRefreshNotificationLedger;
}

const LOCAL_LAST_SEEN_KEY = "innate-notifications-last-seen";

// Outcomes worth surfacing as "also considered" — these matched a trend but
// weren't added (held back by a cap, a near-duplicate, or a freshness check).
// Plainly off-topic scrapes ("not_matched") are intentionally excluded so the
// reviewed list stays relevant rather than overwhelming.
const CONSIDERED_OUTCOMES = new Set([
  "skipped_by_cap",
  "duplicate",
  "quality_rejected",
]);

// How many reviewed articles to show before summarising the rest.
const CONSIDERED_PREVIEW_LIMIT = 8;

/** A single article, flattened from the technical source/match shape. */
interface FeedArticle {
  key: string;
  title: string;
  url: string;
  sourceName: string;
  effectiveDate: string;
}

/** All new sources added to one trend deep-dive within an update. */
interface FeedTrendGroup {
  category: string;
  slug: string;
  trendTitle: string;
  deepDiveHref: string;
  articles: FeedArticle[];
}

/** One scraping update, reframed for a non-technical reader. */
interface FeedUpdate {
  runId: string;
  completedAtUtc: string;
  reviewedCount: number;
  addedCount: number;
  trendGroups: FeedTrendGroup[];
  considered: FeedArticle[];
}

const CATEGORY_META: Record<
  string,
  { label: string; chip: string; avatar: string }
> = {
  home: {
    label: "Consumer Trends",
    chip: "bg-[#eef3ec] text-forest border-forest/15",
    avatar: "bg-[#e7efe6] text-forest ring-forest/10",
  },
  beauty: {
    label: "Industry & Markets",
    chip: "bg-[#f6ece3] text-clay border-clay/20",
    avatar: "bg-[#f4e7dc] text-clay ring-clay/15",
  },
};

function categoryMeta(category: string) {
  return (
    CATEGORY_META[category] ?? {
      label: category ? category[0].toUpperCase() + category.slice(1) : "Trend",
      chip: "bg-primary/[0.06] text-primary/70 border-primary/15",
      avatar: "bg-primary/[0.06] text-primary/70 ring-primary/10",
    }
  );
}

export default function NotificationsClient({ ledger }: NotificationsClientProps) {
  const updates = useMemo(() => buildFeed(ledger), [ledger]);
  const latestUpdateAtUtc = updates[0]?.completedAtUtc ?? null;

  // The last-seen marker captured once on mount, so "New" accents stay stable
  // for this visit even after we silently mark everything read.
  const [lastSeenAtUtc, setLastSeenAtUtc] = useState<string | null>(null);
  const [resolved, setResolved] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function resolveAndMarkRead() {
      let tracked = false;
      let serverLastSeen: string | null = null;
      try {
        const res = await fetch("/api/notifications/read-state", {
          cache: "no-store",
        });
        if (res.ok) {
          const data = await res.json();
          tracked = Boolean(data?.tracked);
          serverLastSeen = tracked ? data?.lastSeenAtUtc ?? null : null;
        }
      } catch {
        // Best-effort: fall through to the local marker.
      }

      const localLastSeen =
        typeof window !== "undefined"
          ? window.localStorage.getItem(LOCAL_LAST_SEEN_KEY)
          : null;

      if (!cancelled) {
        setLastSeenAtUtc(tracked ? serverLastSeen : localLastSeen);
        setResolved(true);
      }

      // Give the reader a beat to notice the "New" accents, then mark read.
      window.setTimeout(() => {
        if (cancelled) return;
        if (latestUpdateAtUtc) {
          try {
            window.localStorage.setItem(LOCAL_LAST_SEEN_KEY, latestUpdateAtUtc);
          } catch {
            // Ignore storage failures (private mode, etc.).
          }
        }
        void fetch("/api/notifications/read-state", { method: "POST" }).catch(
          () => {}
        );
      }, 1800);
    }

    void resolveAndMarkRead();
    return () => {
      cancelled = true;
    };
  }, [latestUpdateAtUtc]);

  const isNew = (completedAtUtc: string): boolean => {
    if (!resolved) return false;
    if (!lastSeenAtUtc) return true;
    return completedAtUtc > lastSeenAtUtc;
  };

  return (
    <div className="min-h-screen bg-cream text-primary">
      <FeedHeader latestUpdateAtUtc={latestUpdateAtUtc} />

      <main className="mx-auto w-full max-w-3xl px-5 pb-24 pt-8 sm:px-8 md:pt-12">
        {updates.length === 0 ? (
          <EmptyState />
        ) : (
          <ol className="relative">
            {/* The timeline rail threading every update together. */}
            <span
              aria-hidden
              className="pointer-events-none absolute bottom-6 left-[7px] top-3 w-px bg-gradient-to-b from-primary/15 via-primary/10 to-transparent sm:left-[9px]"
            />
            {updates.map((update, index) => (
              <UpdateBlock
                key={update.runId}
                update={update}
                isNew={isNew(update.completedAtUtc)}
                index={index}
              />
            ))}
          </ol>
        )}
      </main>
    </div>
  );
}

function FeedHeader({
  latestUpdateAtUtc,
}: {
  latestUpdateAtUtc: string | null;
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-primary/10 bg-cream/85 backdrop-blur-md">
      <div className="mx-auto w-full max-w-3xl px-5 py-3.5 sm:px-8">
        <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-widest">
          <Link className="text-primary/50 transition-colors hover:text-primary" href="/">
            Main
          </Link>
          <span className="text-primary/20">/</span>
          <Link className="text-primary/50 transition-colors hover:text-primary" href="/home">
            Home Hub
          </Link>
          <span className="text-primary/20">/</span>
          <Link className="text-primary/50 transition-colors hover:text-primary" href="/beauty">
            Beauty Hub
          </Link>
        </div>
        <div className="mt-3 flex items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl italic leading-none text-primary sm:text-4xl">
              What&rsquo;s New
            </h1>
            <p className="mt-2 max-w-md text-sm font-light leading-relaxed text-primary/55">
              Fresh sources our research has woven into your trend deep-dives.
            </p>
          </div>
          {latestUpdateAtUtc && (
            <p className="hidden shrink-0 text-right text-[10px] uppercase tracking-[0.2em] text-primary/40 sm:block">
              Updated
              <br />
              <span className="text-primary/60">{formatRelative(latestUpdateAtUtc)}</span>
            </p>
          )}
        </div>
      </div>
    </header>
  );
}

function UpdateBlock({
  update,
  isNew,
  index,
}: {
  update: FeedUpdate;
  isNew: boolean;
  index: number;
}) {
  return (
    <li
      className="notif-rise relative pl-8 pb-10 sm:pl-12"
      style={{ animationDelay: `${Math.min(index, 6) * 70}ms` }}
    >
      {/* Timeline node */}
      <span
        aria-hidden
        className={`absolute left-0 top-2.5 flex h-3.5 w-3.5 items-center justify-center rounded-full ring-4 ring-cream ${
          isNew ? "bg-clay" : "bg-primary/25"
        }`}
      >
        {isNew && (
          <span className="absolute h-3.5 w-3.5 animate-ping rounded-full bg-clay/40" />
        )}
      </span>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-primary/45">
          {formatRelative(update.completedAtUtc)}
        </p>
        <span className="text-primary/20">·</span>
        <p className="text-[11px] tracking-wide text-primary/35">
          {formatDateOnly(update.completedAtUtc)}
        </p>
        {isNew && (
          <span className="inline-flex items-center gap-1 rounded-full bg-clay/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.18em] text-clay">
            New
          </span>
        )}
      </div>

      <p className="mt-2 font-display text-lg italic leading-snug text-primary/80">
        {summaryLine(update)}
      </p>

      {update.trendGroups.length > 0 && (
        <div className="mt-5 space-y-3">
          {update.trendGroups.map((group) => (
            <TrendGroupCard key={`${group.category}/${group.slug}`} group={group} />
          ))}
        </div>
      )}

      {update.considered.length > 0 && (
        <ConsideredSection articles={update.considered} />
      )}
    </li>
  );
}

function TrendGroupCard({ group }: { group: FeedTrendGroup }) {
  const meta = categoryMeta(group.category);
  return (
    <article className="trend-card-hover overflow-hidden rounded-2xl border border-primary/10 bg-white shadow-sm">
      <div className="flex items-start gap-4 px-5 pt-5">
        <span
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full font-display text-xl italic ring-1 ${meta.avatar}`}
          aria-hidden
        >
          {trendMonogram(group.trendTitle)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.18em] ${meta.chip}`}
            >
              {meta.label}
            </span>
            <span className="text-[11px] uppercase tracking-[0.16em] text-primary/40">
              {group.articles.length} new {group.articles.length === 1 ? "source" : "sources"}
            </span>
          </div>
          <Link
            href={group.deepDiveHref}
            className="group/trend mt-1 flex items-center gap-1.5"
          >
            <h2 className="font-display text-xl italic leading-tight text-primary transition-colors group-hover/trend:text-clay">
              {group.trendTitle}
            </h2>
            <MaterialIcon
              name="north_east"
              className="text-[15px] text-primary/30 transition-colors group-hover/trend:text-clay"
            />
          </Link>
        </div>
      </div>

      <ul className="mt-4 divide-y divide-primary/[0.06] border-t border-primary/[0.06]">
        {group.articles.map((article) => (
          <ArticleRow key={article.key} article={article} />
        ))}
      </ul>
    </article>
  );
}

function ArticleRow({ article }: { article: FeedArticle }) {
  return (
    <li>
      <a
        href={article.url}
        target="_blank"
        rel="noreferrer"
        className="group/row flex items-start gap-3 px-5 py-3.5 transition-colors hover:bg-primary/[0.02]"
      >
        <MaterialIcon
          name="article"
          className="mt-0.5 text-[18px] text-primary/25 transition-colors group-hover/row:text-primary/50"
        />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium leading-snug text-primary/90 transition-colors group-hover/row:text-primary">
            {article.title}
          </span>
          <span className="mt-0.5 block text-[11px] uppercase tracking-[0.12em] text-primary/40">
            {article.sourceName}
            {article.effectiveDate ? ` · ${formatDateOnly(article.effectiveDate)}` : ""}
          </span>
        </span>
        <MaterialIcon
          name="open_in_new"
          className="mt-0.5 text-[15px] text-primary/0 transition-colors group-hover/row:text-primary/40"
        />
      </a>
    </li>
  );
}

function ConsideredSection({ articles }: { articles: FeedArticle[] }) {
  const [open, setOpen] = useState(false);
  const preview = articles.slice(0, CONSIDERED_PREVIEW_LIMIT);
  const remainder = articles.length - preview.length;
  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="group/considered inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-primary/45 transition-colors hover:text-primary/70"
      >
        <MaterialIcon
          name="expand_more"
          className={`text-[18px] transition-transform duration-300 ${open ? "rotate-180" : ""}`}
        />
        {open
          ? "Hide reviewed articles"
          : `Also reviewed ${articles.length} more ${articles.length === 1 ? "article" : "articles"}`}
      </button>

      {open && (
        <ul className="mt-3 space-y-2 border-l border-primary/10 pl-4">
          {preview.map((article) => (
            <li key={article.key} className="leading-snug">
              <a
                href={article.url}
                target="_blank"
                rel="noreferrer"
                className="text-[13px] text-primary/55 transition-colors hover:text-primary hover:underline"
              >
                {article.title}
              </a>
              <span className="ml-1 text-[11px] uppercase tracking-[0.1em] text-primary/30">
                · {article.sourceName}
              </span>
            </li>
          ))}
          {remainder > 0 && (
            <li className="text-[11px] uppercase tracking-[0.12em] text-primary/35">
              + {remainder} more reviewed for your trends
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="notif-rise mt-10 flex flex-col items-center rounded-3xl border border-primary/10 bg-white px-8 py-16 text-center shadow-sm">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#e7efe6] text-forest ring-1 ring-forest/10">
        <MaterialIcon name="auto_awesome" className="text-[30px]" />
      </span>
      <h2 className="mt-6 font-display text-2xl italic text-primary">
        You&rsquo;re all caught up
      </h2>
      <p className="mt-2 max-w-sm text-sm font-light leading-relaxed text-primary/55">
        There are no new trend updates yet. When our research adds fresh sources to your
        deep-dives, you&rsquo;ll see them here.
      </p>
    </div>
  );
}

/* ----------------------------- data shaping ----------------------------- */

function buildFeed(ledger: DeepDiveRefreshNotificationLedger): FeedUpdate[] {
  return [...ledger.runs]
    .filter((run) => run.applied)
    .sort((a, b) => (b.completedAtUtc > a.completedAtUtc ? 1 : -1))
    .map(toFeedUpdate)
    .filter((update) => update.trendGroups.length > 0 || update.considered.length > 0);
}

function toFeedUpdate(run: DeepDiveRefreshNotificationRun): FeedUpdate {
  const trendMap = new Map<string, FeedTrendGroup>();
  const considered: FeedArticle[] = [];

  // The "fresh feed" should only surface genuinely new content: articles published
  // within FRESH_FEED_WINDOW_DAYS of this run. The underlying refresh accepts a much
  // broader publish window (~7 months) so trend cards keep building on older evidence,
  // but here we want what the client logs in expecting — recent posts only.
  const anchorMs = Date.parse(run.completedAtUtc) || Date.now();
  const freshCutoffMs = anchorMs - FRESH_FEED_WINDOW_DAYS * 24 * 60 * 60 * 1000;

  for (const source of run.sources) {
    if (!isFreshlyPublished(source.effectiveDate, freshCutoffMs, anchorMs)) continue;
    if (source.outcome === "added" && source.matches.length > 0) {
      for (const match of source.matches) {
        if (!match.appliedVersion) continue;
        const key = `${match.category}/${match.slug}`;
        let group = trendMap.get(key);
        if (!group) {
          group = {
            category: match.category,
            slug: match.slug,
            trendTitle: match.trendTitle,
            deepDiveHref: deepDiveHref(match.category, match.slug, match.appliedVersion),
            articles: [],
          };
          trendMap.set(key, group);
        }
        if (!group.articles.some((article) => article.key === source.normalizedUrl)) {
          group.articles.push(toFeedArticle(source));
        }
      }
    } else if (CONSIDERED_OUTCOMES.has(source.outcome)) {
      const article = toFeedArticle(source);
      if (!considered.some((existing) => existing.key === article.key)) {
        considered.push(article);
      }
    }
  }

  const trendGroups = Array.from(trendMap.values());
  // Count what the reader actually sees (placements across trend cards) so the
  // headline number always reconciles with the per-trend counts below it.
  const addedCount = trendGroups.reduce(
    (total, group) => total + group.articles.length,
    0
  );

  return {
    runId: run.runId,
    completedAtUtc: run.completedAtUtc,
    reviewedCount: run.stats?.newSourceCount ?? run.sources.length,
    addedCount,
    trendGroups,
    considered,
  };
}

function toFeedArticle(source: DeepDiveRefreshNotificationSource): FeedArticle {
  return {
    key: source.normalizedUrl || source.articleUrl || String(source.id),
    // Scraped titles/sources can carry HTML entities (e.g. "&#x20;", "&amp;")
    // from a source's og:title metadata; decode for display.
    title: decodeHtmlEntities(source.title),
    url: source.articleUrl,
    sourceName: decodeHtmlEntities(source.sourceName),
    effectiveDate: source.effectiveDate,
  };
}

function deepDiveHref(category: string, slug: string, version: string): string {
  return `/deep-dive/${category}/${slug}?version=${encodeURIComponent(version)}`;
}

const FRESH_FEED_WINDOW_DAYS = 7;

// Only treat a source as part of the fresh feed when its article publish date is both
// valid and within the freshness window ending at the run. Undated / unparseable dates
// are excluded: we can't prove freshness, so they don't belong in the "new" feed.
function isFreshlyPublished(
  effectiveDate: string | undefined | null,
  cutoffMs: number,
  anchorMs: number
): boolean {
  if (!effectiveDate) return false;
  const publishedMs = Date.parse(effectiveDate);
  if (Number.isNaN(publishedMs)) return false;
  // Allow a small future skew (timezone-only dates) but not far-future dates.
  if (publishedMs > anchorMs + 2 * 24 * 60 * 60 * 1000) return false;
  return publishedMs >= cutoffMs;
}

/* ------------------------------- helpers -------------------------------- */

function summaryLine(update: FeedUpdate): string {
  const reviewed = update.reviewedCount;
  const added = update.addedCount;
  if (added === 0) {
    return `We reviewed ${formatCount(reviewed, "new article", "new articles")} and found nothing new to add this time.`;
  }
  const target =
    update.trendGroups.length === 1
      ? update.trendGroups[0].trendTitle
      : `${update.trendGroups.length} trends`;
  const addedPhrase = formatCount(added, "new source", "new sources");
  if (reviewed > added) {
    return `We reviewed ${formatCount(reviewed, "new article", "new articles")} and added ${addedPhrase} to ${target}.`;
  }
  return `Added ${addedPhrase} to ${target}.`;
}

function formatCount(value: number, singular: string, plural: string): string {
  return `${value} ${value === 1 ? singular : plural}`;
}

function trendMonogram(title: string): string {
  const trimmed = title.trim();
  return trimmed ? trimmed[0].toUpperCase() : "·";
}

function formatRelative(iso: string): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  const now = Date.now();
  const diffMs = now - parsed.getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const daysAgo = Math.floor((startOfToday.getTime() - parsed.getTime()) / dayMs);

  if (diffMs < 60 * 60 * 1000 && diffMs >= 0) return "Just now";
  if (daysAgo <= 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  if (daysAgo < 7) return `${daysAgo} days ago`;
  if (daysAgo < 14) return "Last week";
  if (daysAgo < 31) return `${Math.floor(daysAgo / 7)} weeks ago`;
  return formatDateOnly(iso);
}

function formatDateOnly(iso: string): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
