"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

export type TrackFilter = "" | "home" | "beauty" | "non-priority";
export type ViewMode = "all" | "track";
export type ColumnsMode = "compact" | "detailed";

export interface ScrapingFilters {
  search: string;
  group: string;
  tier: string;
  priorityOnly: boolean;
  track: TrackFilter;
  validation: string;
  sort: string;
  view: ViewMode;
  cols: ColumnsMode;
}

export const DEFAULT_FILTERS: ScrapingFilters = {
  search: "",
  group: "",
  tier: "",
  priorityOnly: false,
  track: "",
  validation: "",
  sort: "default",
  view: "all",
  cols: "compact",
};

function parseFilters(params: URLSearchParams): ScrapingFilters {
  const track = params.get("track");
  const view = params.get("view");
  const cols = params.get("cols");
  return {
    search: params.get("q") ?? "",
    group: params.get("group") ?? "",
    tier: params.get("tier") ?? "",
    priorityOnly: params.get("priority") === "1",
    track: track === "home" || track === "beauty" || track === "non-priority" ? track : "",
    validation: params.get("validation") ?? "",
    sort: params.get("sort") ?? "default",
    view: view === "track" ? "track" : "all",
    cols: cols === "detailed" ? "detailed" : "compact",
  };
}

function serializeFilters(filters: ScrapingFilters): string {
  const params = new URLSearchParams();
  if (filters.search) params.set("q", filters.search);
  if (filters.group) params.set("group", filters.group);
  if (filters.tier) params.set("tier", filters.tier);
  if (filters.priorityOnly) params.set("priority", "1");
  if (filters.track) params.set("track", filters.track);
  if (filters.validation) params.set("validation", filters.validation);
  if (filters.sort !== "default") params.set("sort", filters.sort);
  if (filters.view !== "all") params.set("view", filters.view);
  if (filters.cols !== "compact") params.set("cols", filters.cols);
  return params.toString();
}

/**
 * Filter state for the scraping overview, synced to URL query params so
 * filters survive refresh and can be shared/bookmarked. Search input state
 * is local (instant) and debounced into the URL.
 */
export function useScrapingFilters() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [filters, setFilters] = useState<ScrapingFilters>(() => parseFilters(searchParams));
  // Local echo of the search box for instant typing feedback.
  const [searchInput, setSearchInput] = useState(filters.search);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Ref mirror so update/reset can compute the next state without calling
  // router.replace inside a state updater (which React forbids mid-render).
  const filtersRef = useRef(filters);

  const syncUrl = useCallback(
    (next: ScrapingFilters) => {
      const query = serializeFilters(next);
      // history.replaceState (supported by the App Router for shallow URL
      // updates) instead of router.replace: it's synchronous, so rapid
      // successive filter changes can't drop each other's URL updates.
      window.history.replaceState(null, "", query ? `${pathname}?${query}` : pathname);
    },
    [pathname]
  );

  const update = useCallback(
    (patch: Partial<ScrapingFilters>) => {
      const next = { ...filtersRef.current, ...patch };
      filtersRef.current = next;
      setFilters(next);
      syncUrl(next);
    },
    [syncUrl]
  );

  const setSearch = useCallback(
    (value: string) => {
      setSearchInput(value);
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      debounceTimer.current = setTimeout(() => {
        update({ search: value });
      }, 300);
    },
    [update]
  );

  const reset = useCallback(() => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    setSearchInput("");
    // Preserve presentation prefs (view/cols) when clearing data filters.
    const next = {
      ...DEFAULT_FILTERS,
      view: filtersRef.current.view,
      cols: filtersRef.current.cols,
    };
    filtersRef.current = next;
    setFilters(next);
    syncUrl(next);
  }, [syncUrl]);

  useEffect(() => {
    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, []);

  return { filters, searchInput, setSearch, update, reset };
}
