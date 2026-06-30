"use client";

import {
  Fragment,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import HubTrendCard from "@/components/hubs/HubTrendCard";
import MaterialIcon from "@/components/shared/MaterialIcon";
import { useHubSearchTrigger } from "@/components/hubs/HubSearchTriggerContext";
import type { HubSearchResponse, HubSearchResult } from "@/types/hub-search";

/**
 * Search is intentionally cross-hub (scope="all") regardless of which hub the
 * user is currently viewing — Pinterest-style: from /home you can still find
 * beauty trends and vice versa. The `activeHub` prop is used only for the
 * trigger tooltip; do NOT use it to scope the API request.
 */
interface HubSearchClientProps {
  activeHub: "home" | "beauty";
  children: ReactNode;
}

type SearchState = "idle" | "loading" | "ready" | "error";

const SUGGESTION_TERMS = ["matcha", "linen", "gourmand", "sage", "mocha"];

function curlyQuote(query: string): string {
  return `“${query.toUpperCase()}”`;
}

export default function HubSearchClient({
  activeHub,
  children,
}: HubSearchClientProps) {
  const trigger = useHubSearchTrigger();
  const isOverlayOpen = trigger?.isOpen ?? false;
  const closeOverlay = trigger?.close ?? (() => {});
  const openOverlay = trigger?.open ?? (() => {});
  const toggleOverlay = trigger?.toggle ?? (() => {});

  const [inputValue, setInputValue] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [searchState, setSearchState] = useState<SearchState>("idle");
  const [results, setResults] = useState<HubSearchResult[]>([]);
  const [total, setTotal] = useState(0);
  const [isExactHubBrowse, setIsExactHubBrowse] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const requestIdRef = useRef(0);

  // Focus the input + Escape closes when overlay is open.
  useEffect(() => {
    if (!isOverlayOpen) return;
    inputRef.current?.focus();
    inputRef.current?.select();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeOverlay();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOverlayOpen, closeOverlay]);

  // Body scroll-lock while overlay is open.
  useEffect(() => {
    if (!isOverlayOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isOverlayOpen]);

  // Global ⌘K / Ctrl+K toggle. Suppress when typing in an unrelated input,
  // textarea, or contenteditable element so other editors keep their shortcut
  // semantics.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isMod = event.metaKey || event.ctrlKey;
      if (!isMod || event.key.toLowerCase() !== "k") return;
      const target = event.target as HTMLElement | null;
      const isEditable =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      // Allow ⌘K from anywhere except editable elements that aren't our own
      // search input (we still want ⌘K to close the modal from inside it).
      if (isEditable && target !== inputRef.current) return;
      event.preventDefault();
      toggleOverlay();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleOverlay]);

  const runSearch = useCallback(
    async (query: string) => {
      const trimmed = query.replace(/\s+/g, " ").trim();
      if (!trimmed) {
        setSearchState("idle");
        setSubmittedQuery("");
        setResults([]);
        setTotal(0);
        setIsExactHubBrowse(false);
        setError(null);
        return;
      }

      const requestId = ++requestIdRef.current;
      setSearchState("loading");
      setSubmittedQuery(trimmed);
      setError(null);
      try {
        const params = new URLSearchParams({ q: trimmed, scope: "all" });
        const response = await fetch(`/api/hub-search?${params.toString()}`);
        const data = (await response.json()) as HubSearchResponse & {
          error?: string;
        };
        if (requestId !== requestIdRef.current) return; // stale
        if (!response.ok) {
          throw new Error(data.error || `Search failed (${response.status})`);
        }
        setResults(data.results || []);
        setTotal(data.total || 0);
        setIsExactHubBrowse(Boolean(data.isExactHubBrowse));
        setSearchState("ready");
        closeOverlay();
      } catch (searchError) {
        if (requestId !== requestIdRef.current) return; // stale
        setSearchState("error");
        setResults([]);
        setTotal(0);
        setIsExactHubBrowse(false);
        setError(
          searchError instanceof Error ? searchError.message : "Search failed"
        );
        closeOverlay();
      }
    },
    [closeOverlay]
  );

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void runSearch(inputValue);
  };

  const clearSearch = () => {
    setInputValue("");
    setSubmittedQuery("");
    setResults([]);
    setTotal(0);
    setIsExactHubBrowse(false);
    setError(null);
    setSearchState("idle");
  };

  const runSuggestion = (term: string) => {
    setInputValue(term);
    void runSearch(term);
  };

  // Minimal Tab focus trap inside the modal sheet — input ↔ close button.
  const handleSheetKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const input = inputRef.current;
    const closeBtn = closeButtonRef.current;
    if (!input || !closeBtn) return;
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === input) {
        event.preventDefault();
        closeBtn.focus();
      }
    } else {
      if (active === closeBtn) {
        event.preventDefault();
        input.focus();
      }
    }
  };

  const renderHeader = () => {
    const subtitle = (() => {
      if (searchState === "loading") return "Searching…";
      if (isExactHubBrowse) {
        const hubName =
          submittedQuery.toLowerCase() === "beauty" ? "BEAUTY" : "HOME";
        return `BROWSING ALL ${hubName} TRENDS · ${total} ENTRIES`;
      }
      const noun = total === 1 ? "RESULT" : "RESULTS";
      return `${total} ${noun} — ${curlyQuote(submittedQuery)}`;
    })();

    return (
      <div className="mb-12 border-b border-primary/10 pb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display italic text-4xl text-primary leading-none">
            Search Results
          </h2>
          <p
            className="text-[10px] tracking-[0.22em] uppercase text-primary/45 mt-3"
            aria-live="polite"
            aria-atomic="true"
          >
            {subtitle}
          </p>
          {searchState === "ready" && total > 0 && !isExactHubBrowse && (
            <p className="text-[9px] tracking-[0.35em] uppercase text-primary/45 mt-1">
              Sorted by relevance
            </p>
          )}
        </div>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={openOverlay}
            className="flex items-center gap-2 text-[10px] tracking-[0.22em] uppercase text-primary/55 hover:text-primary focus-visible:outline-none focus-visible:underline focus-visible:underline-offset-4 focus-visible:decoration-primary/40 transition-colors"
          >
            <MaterialIcon name="search" className="text-base" />
            Search Again
          </button>
          <span className="block w-px h-3 bg-primary/15" aria-hidden />
          <button
            type="button"
            onClick={clearSearch}
            className="flex items-center gap-2 text-[10px] tracking-[0.22em] uppercase text-primary hover:text-primary/55 focus-visible:outline-none focus-visible:underline focus-visible:underline-offset-4 focus-visible:decoration-primary/40 transition-colors"
          >
            <MaterialIcon name="close" className="text-base" />
            Clear
          </button>
        </div>
      </div>
    );
  };

  const resultPane =
    searchState === "ready" || searchState === "loading" || searchState === "error" ? (
      <main
        className="max-w-7xl mx-auto px-6 pb-32"
        data-testid="hub-search-results"
      >
        {renderHeader()}

        {error && (
          <div className="mb-8 bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-600">
            {error}
          </div>
        )}

        {searchState === "loading" && (
          <div className="py-32 text-center">
            <span className="text-[10px] tracking-[0.4em] uppercase text-primary/40">
              Searching
              <span className="search-dots">
                <span>.</span>
                <span>.</span>
                <span>.</span>
              </span>
            </span>
            <span className="search-scan" aria-hidden />
          </div>
        )}

        {searchState === "ready" && results.length === 0 && (
          <div className="py-24 text-center">
            <span
              className="block w-8 h-px bg-primary/20 mx-auto mb-8"
              aria-hidden
            />
            <h3 className="font-display italic text-3xl text-primary/55">
              Nothing surfaced for &ldquo;{submittedQuery.toLowerCase()}&rdquo;
            </h3>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-x-3 gap-y-3">
              <span className="font-display italic text-base text-primary/55 mr-1">
                Try
              </span>
              {SUGGESTION_TERMS.map((term, i) => (
                <Fragment key={term}>
                  {i > 0 && (
                    <span aria-hidden className="text-primary/25">
                      &middot;
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => runSuggestion(term)}
                    className="text-[11px] uppercase tracking-[0.22em] text-primary/55 hover:text-primary focus-visible:outline-none focus-visible:underline focus-visible:underline-offset-4 focus-visible:decoration-primary/40 transition-colors"
                    data-testid="search-suggestion"
                  >
                    {term}
                  </button>
                </Fragment>
              ))}
            </div>
          </div>
        )}

        {searchState === "ready" && results.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-x-10 gap-y-14">
            {results.map((result) => (
              <article
                key={result.id}
                className="group/result h-full flex flex-col"
                data-testid="search-result"
                data-category={result.category}
                data-slug={result.trend.slug}
              >
                <HubTrendCard
                  trend={result.trend}
                  variant={result.variant}
                  deepDiveCategory={result.category}
                  themeTag={result.themeTag}
                />
                <Link
                  href={result.href}
                  className="mt-4 flex items-center gap-3 focus-visible:outline-none focus-visible:underline focus-visible:underline-offset-4 focus-visible:decoration-primary/40"
                  data-testid="search-result-kicker"
                >
                  <span
                    className="block w-4 h-px bg-primary/20"
                    aria-hidden
                  />
                  <span className="text-[10px] uppercase tracking-[0.22em] font-medium leading-none">
                    <span
                      className={
                        result.category === "beauty"
                          ? "text-[var(--color-clay)]/85 group-hover/result:text-[var(--color-clay)] transition-colors"
                          : "text-primary/75 group-hover/result:text-primary transition-colors"
                      }
                      data-testid="search-result-hub"
                    >
                      {result.categoryLabel}
                    </span>
                    <span className="text-primary/40">
                      {" · "}
                      {result.sectionTitle}
                    </span>
                  </span>
                </Link>
              </article>
            ))}
          </div>
        )}
      </main>
    ) : null;

  return (
    <>
      {resultPane || children}

      {isOverlayOpen && (
        <div
          className="fixed inset-0 z-[90] bg-primary/35 backdrop-blur-md search-backdrop-enter"
          onClick={closeOverlay}
          aria-hidden
          data-testid="hub-search-backdrop"
        />
      )}
      {isOverlayOpen && (
        <div
          className="fixed top-0 inset-x-0 z-[100] bg-cream-light border-b border-primary/10 search-sheet-enter"
          role="dialog"
          aria-modal="true"
          aria-label="Trend search"
          onKeyDown={handleSheetKeyDown}
          onClick={(e) => e.stopPropagation()}
        >
          <form
            onSubmit={handleSubmit}
            className="max-w-3xl mx-auto px-6 py-7 sm:py-9"
          >
            <div className="flex items-center gap-4">
              <MaterialIcon
                name="search"
                className="text-2xl text-primary/40"
              />
              <input
                ref={inputRef}
                value={inputValue}
                onChange={(event) => setInputValue(event.target.value)}
                className="min-w-0 flex-1 border-none outline-none bg-transparent font-display italic text-2xl sm:text-4xl text-primary placeholder:text-primary/25"
                placeholder="Try matcha, linen, gourmand…"
                aria-label="Search trends"
                title={`Search ${activeHub} and related hub trends`}
                autoFocus
              />
              <button
                ref={closeButtonRef}
                type="button"
                onClick={closeOverlay}
                className="text-primary/45 hover:text-primary focus-visible:outline-none focus-visible:text-primary transition-colors"
                aria-label="Close search"
              >
                <MaterialIcon name="close" className="text-2xl" />
              </button>
            </div>
            <div className="text-[9px] tracking-[0.3em] uppercase text-primary/35 mt-4 ml-10">
              Press Enter to search&nbsp;&nbsp;&middot;&nbsp;&nbsp;Esc to close
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mt-5 ml-10">
              <span className="text-[10px] tracking-[0.28em] uppercase text-primary/35 mr-1">
                Popular
              </span>
              {SUGGESTION_TERMS.map((term, i) => (
                <Fragment key={term}>
                  {i > 0 && (
                    <span aria-hidden className="text-primary/25">
                      &middot;
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => runSuggestion(term)}
                    className="text-[11px] uppercase tracking-[0.22em] text-primary/55 hover:text-primary focus-visible:outline-none focus-visible:underline focus-visible:underline-offset-4 focus-visible:decoration-primary/40 transition-colors"
                    data-testid="modal-popular-term"
                  >
                    {term}
                  </button>
                </Fragment>
              ))}
            </div>
          </form>
        </div>
      )}
    </>
  );
}
