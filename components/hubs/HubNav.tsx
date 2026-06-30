"use client";

import Link from "next/link";
import MaterialIcon from "@/components/shared/MaterialIcon";
import { useHubSearchTrigger } from "@/components/hubs/HubSearchTriggerContext";

interface SectionLink {
  readonly href: string;
  readonly label: string;
}

const DEFAULT_SECTION_LINKS: readonly SectionLink[] = [
  { href: "#sustained", label: "Sustained" },
  { href: "#emerging", label: "Emerging" },
  { href: "#point-in-time", label: "Point-in-Time" },
  { href: "#mindset", label: "Mindset" },
  { href: "#retailer", label: "Retailer" },
] as const;

interface HubNavProps {
  activeHub: "home" | "beauty";
  sectionLinks?: readonly SectionLink[];
}

function linkClass(isActive: boolean): string {
  return isActive
    ? "text-primary"
    : "text-primary/55 hover:text-primary transition-colors";
}

export default function HubNav({
  activeHub,
  sectionLinks = DEFAULT_SECTION_LINKS,
}: HubNavProps) {
  const search = useHubSearchTrigger();

  return (
    <nav className="sticky top-0 z-50 bg-cream/80 backdrop-blur-md border-y border-gray-200 px-4 sm:px-8 py-3 sm:py-4 mb-10 sm:mb-12">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:justify-between md:items-center gap-3 sm:gap-4">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-[10px] uppercase tracking-widest font-semibold">
          <Link className="text-primary/55 hover:text-primary transition-colors" href="/">
            Main
          </Link>
          <span className="text-gray-300">/</span>
          <Link className={linkClass(activeHub === "home")} href="/home">
            Consumer Trends
          </Link>
          <span className="text-gray-300">/</span>
          <Link className={linkClass(activeHub === "beauty")} href="/beauty">
            Industry &amp; Markets
          </Link>
        </div>
        <div className="flex w-full md:w-auto items-center gap-3 sm:gap-4 md:gap-6">
          <div className="flex flex-1 md:flex-none flex-wrap md:flex-nowrap gap-3 sm:gap-4 md:gap-6 text-[10px] sm:text-[11px] uppercase tracking-widest font-semibold text-primary/70 md:overflow-x-auto md:hide-scrollbar whitespace-nowrap pb-1">
            {sectionLinks.map((section) => (
              <a
                key={section.href}
                className="hover:text-primary transition-colors border-b border-transparent hover:border-primary"
                href={section.href}
              >
                {section.label}
              </a>
            ))}
          </div>
          {search && (
            <button
              type="button"
              onClick={search.open}
              className="shrink-0 flex items-center gap-2 text-[10px] sm:text-[11px] tracking-widest uppercase font-semibold text-primary/55 hover:text-primary focus-visible:outline-none focus-visible:underline focus-visible:underline-offset-4 focus-visible:decoration-primary/40 transition-colors group/searchtrig"
              aria-label="Open trend search"
              data-testid="hub-search-trigger"
            >
              <MaterialIcon name="search" className="text-base" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="ml-1 px-1.5 py-0.5 border border-primary/15 text-[9px] tracking-normal text-primary/45 group-hover/searchtrig:text-primary/70 group-hover/searchtrig:border-primary/30 font-sans not-italic transition-colors">
                ⌘K
              </kbd>
            </button>
          )}
        </div>
      </div>
    </nav>
  );
}
