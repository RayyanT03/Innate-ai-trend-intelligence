"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AggregatedSource, RunSummaryStats } from "@/types/scraping";
import RunsSummary from "@/components/admin/scraping/RunsSummary";
import FilterBar from "@/components/admin/scraping/FilterBar";
import SourcesTable from "@/components/admin/scraping/SourcesTable";
import TrackCoverageView from "@/components/admin/scraping/TrackCoverageView";
import CoverageLegend from "@/components/admin/scraping/CoverageLegend";
import { useScrapingFilters } from "@/components/admin/scraping/useScrapingFilters";
import { Badge, Button, PageHeader, SegmentedControl, StatRowSkeleton, TableSkeleton } from "@/components/admin/ui";
import { coverageInfo, validationInfo, tierInfo } from "@/lib/scraping-status";

const AUTO_REFRESH_MS = 60_000;

function summarizeCoverage(list: AggregatedSource[]) {
  const counts = new Map<string, number>();
  for (const source of list) {
    counts.set(source.coverage_assessment, (counts.get(source.coverage_assessment) ?? 0) + 1);
  }
  // Stable, severity-meaningful order for the chip row.
  const order = [
    "high_confidence_full_12m",
    "high_confidence_no_recent_12m",
    "partial_confidence",
    "insufficient_evidence",
    "zero_yield",
    "not_article_source",
    "blocked",
  ];
  return order
    .filter((key) => (counts.get(key) ?? 0) > 0)
    .map((key) => ({ key, count: counts.get(key)!, info: coverageInfo(key) }));
}

function ScrapingOverviewInner() {
  const [sources, setSources] = useState<AggregatedSource[]>([]);
  const [stats, setStats] = useState<RunSummaryStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const fetchInFlight = useRef(false);

  const { filters, searchInput, setSearch, update, reset } = useScrapingFilters();

  const loadSources = useCallback(async (mode: "initial" | "refresh" = "refresh") => {
    if (fetchInFlight.current) return;
    fetchInFlight.current = true;
    if (mode === "refresh") setRefreshing(true);
    try {
      const res = await fetch("/api/admin/scraping/sources");
      const data = await res.json();
      if (data.error) {
        setError(data.error);
      } else {
        setSources(data.sources);
        setStats(data.stats);
        setError("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      fetchInFlight.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadSources("initial");
  }, [loadSources]);

  // Auto-refresh: keep the dashboard current while it's open, but never
  // while the tab is hidden or another fetch is already running.
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.hidden || fetchInFlight.current) return;
      loadSources("refresh");
    }, AUTO_REFRESH_MS);
    return () => clearInterval(interval);
  }, [loadSources]);

  // Extract unique groups and tiers for filters
  const groups = useMemo(() => {
    const allGroups = new Set<string>();
    sources.forEach((s) => {
      s.home_groups.forEach((g) => allGroups.add(g));
      s.beauty_groups.forEach((g) => allGroups.add(g));
    });
    return [...allGroups].sort();
  }, [sources]);

  const tiers = useMemo(() => {
    const allTiers = new Set<string>();
    sources.forEach((s) => allTiers.add(s.collection_tier));
    return [...allTiers].sort();
  }, [sources]);

  // Filter sources
  const filteredSources = useMemo(() => {
    const filtered = sources.filter((s) => {
      if (filters.search) {
        const q = filters.search.toLowerCase();
        if (
          !s.source_name.toLowerCase().includes(q) &&
          !s.slug.includes(q) &&
          !s.canonical_url.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      if (filters.group) {
        const allGroups = [...s.home_groups, ...s.beauty_groups];
        if (!allGroups.includes(filters.group)) return false;
      }
      if (filters.tier && s.collection_tier !== filters.tier) {
        return false;
      }
      if (filters.priorityOnly && !s.is_priority_source) {
        return false;
      }
      if (filters.validation && s.validation_status !== filters.validation) {
        return false;
      }
      if (filters.track === "home") {
        if (!s.is_priority_source) return false;
        if (!s.priority_tracks.some((t) => t.toLowerCase().includes("home"))) return false;
      } else if (filters.track === "beauty") {
        if (!s.is_priority_source) return false;
        if (!s.priority_tracks.some((t) => t.toLowerCase().includes("beauty"))) return false;
      } else if (filters.track === "non-priority") {
        if (s.is_priority_source) return false;
      }
      return true;
    });

    const validationRank = (s: AggregatedSource) => validationInfo(s.validation_status).rank;

    const sorted = [...filtered].sort((a, b) => {
      switch (filters.sort) {
        case "articles_desc":
          return b.recent_articles_12m - a.recent_articles_12m;
        case "products_desc":
          return b.total_products_collected - a.total_products_collected;
        case "validation_worst":
          return validationRank(b) - validationRank(a);
        case "tier_asc":
          return tierInfo(a.collection_tier).rank - tierInfo(b.collection_tier).rank;
        case "name_asc":
          return a.source_name.localeCompare(b.source_name);
        default: {
          const priorityDelta = Number(b.is_priority_source) - Number(a.is_priority_source);
          if (priorityDelta !== 0) return priorityDelta;
          const coverageDelta =
            coverageInfo(a.coverage_assessment).rank - coverageInfo(b.coverage_assessment).rank;
          if (coverageDelta !== 0) return coverageDelta;
          const articleDelta = b.recent_articles_12m - a.recent_articles_12m;
          if (articleDelta !== 0) return articleDelta;
          return a.source_name.localeCompare(b.source_name);
        }
      }
    });

    return sorted;
  }, [sources, filters]);

  const segmented = useMemo(() => {
    const isHomePriority = (s: AggregatedSource) =>
      s.is_priority_source &&
      s.priority_tracks.some((track) => track.toLowerCase().includes("home"));
    const isBeautyPriority = (s: AggregatedSource) =>
      s.is_priority_source &&
      s.priority_tracks.some((track) => track.toLowerCase().includes("beauty"));
    const homePriority = filteredSources.filter(isHomePriority);
    const beautyPriority = filteredSources.filter(isBeautyPriority);
    const nonPriority = filteredSources.filter((s) => !s.is_priority_source);
    return { homePriority, beautyPriority, nonPriority };
  }, [filteredSources]);

  if (loading) {
    return (
      <div>
        <PageHeader
          title="Scraping Sources"
          description="Checking what's been scraped and what's available…"
        />
        <StatRowSkeleton />
        <TableSkeleton />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-50 p-4 text-red-700 font-body text-sm">
        Error loading sources: {error}
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Scraping Sources"
        description={`Monitor ${sources.length} sources across collection, probing, and validation pipelines`}
        actions={
          <>
            <SegmentedControl
              label="View mode"
              options={[
                { value: "all", label: "All sources", icon: "table_rows" },
                { value: "track", label: "By track", icon: "category" },
              ]}
              value={filters.view}
              onChange={(view) => update({ view })}
            />
            {filters.view === "all" && (
              <SegmentedControl
                label="Column detail"
                options={[
                  { value: "compact", label: "Compact" },
                  { value: "detailed", label: "Detailed" },
                ]}
                value={filters.cols}
                onChange={(cols) => update({ cols })}
              />
            )}
            <Button icon="refresh" size="md" loading={refreshing} onClick={() => loadSources()}>
              Refresh
            </Button>
          </>
        }
      />
      <p className="text-[11px] text-gray-400 font-body -mt-4 mb-6">
        Auto-refresh: every 60s
      </p>

      {stats && <RunsSummary stats={stats} />}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
        {(
          [
            { key: "home", label: "Priority Home", list: segmented.homePriority },
            { key: "beauty", label: "Priority Beauty", list: segmented.beautyPriority },
            { key: "non-priority", label: "Non-Priority", list: segmented.nonPriority },
          ] as const
        ).map((section) => {
          const chips = summarizeCoverage(section.list);
          const isActive = filters.track === section.key;
          return (
            <button
              key={section.label}
              type="button"
              data-testid={`segment-card-${section.key}`}
              aria-pressed={isActive}
              onClick={() => {
                if (isActive) {
                  update({ track: "", priorityOnly: false });
                } else {
                  update({
                    track: section.key,
                    priorityOnly: section.key !== "non-priority",
                  });
                }
              }}
              className={`text-left bg-white border shadow-sm p-4 transition-colors cursor-pointer hover:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                isActive ? "border-primary ring-2 ring-primary/20" : "border-gray-100"
              }`}
            >
              <div className="flex items-center justify-between">
                <p className="text-xs uppercase tracking-wider text-gray-400 font-body">
                  {section.label}
                </p>
                {isActive && (
                  <Badge tone="success" size="xs" icon="filter_alt">
                    Filtering
                  </Badge>
                )}
              </div>
              <p className="text-2xl text-primary font-display mt-1">{section.list.length}</p>
              <div className="flex flex-wrap gap-1 mt-2">
                {chips.length === 0 ? (
                  <span className="text-xs text-gray-400 font-body">No sources</span>
                ) : (
                  chips.map((chip) => (
                    <Badge key={chip.key} tone={chip.info.tone} size="xs" title={chip.info.help}>
                      {chip.count} {chip.info.label.toLowerCase()}
                    </Badge>
                  ))
                )}
              </div>
            </button>
          );
        })}
      </div>

      {filters.track && (
        <button
          type="button"
          onClick={() => update({ track: "", priorityOnly: false })}
          className="inline-flex items-center gap-1 text-xs font-body text-gray-500 hover:text-primary mb-4"
          data-testid="segment-filter-clear"
        >
          <span className="material-symbols-outlined text-[14px]">close</span>
          Clear segment filter
        </button>
      )}

      <FilterBar
        groups={groups}
        tiers={tiers}
        selectedGroup={filters.group}
        selectedTier={filters.tier}
        priorityOnly={filters.priorityOnly}
        selectedValidation={filters.validation}
        searchQuery={searchInput}
        sortBy={filters.sort}
        onGroupChange={(group) => update({ group })}
        onTierChange={(tier) => update({ tier })}
        onPriorityOnlyChange={(priorityOnly) => update({ priorityOnly })}
        onValidationChange={(validation) => update({ validation })}
        onSearchChange={setSearch}
        onSortChange={(sort) => update({ sort })}
        onReset={reset}
      />

      <CoverageLegend />

      <div className="text-xs text-gray-400 font-body mb-3">
        Showing rows {filteredSources.length} of {sources.length}
        {filters.priorityOnly
          ? ` (priority: ${sources.filter((s) => s.is_priority_source).length})`
          : ""}
      </div>

      {filters.view === "track" ? (
        <TrackCoverageView sources={filteredSources} />
      ) : (
        <SourcesTable sources={filteredSources} columns={filters.cols} />
      )}
    </div>
  );
}

export default function ScrapingOverview() {
  return (
    <Suspense
      fallback={
        <div>
          <StatRowSkeleton />
          <TableSkeleton />
        </div>
      }
    >
      <ScrapingOverviewInner />
    </Suspense>
  );
}
