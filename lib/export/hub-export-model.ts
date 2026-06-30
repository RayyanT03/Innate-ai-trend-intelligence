import type { HomeData, HomeTrend, HomeTrendSection } from "@/types/home";
import { getCuratedFallbackImageUrl } from "@/lib/fallback-images";

/**
 * Shared, pure data-mapping layer for hub exports. Both the PDF print route
 * (`app/export/[hub]/page.tsx`) and the PPTX route (`app/api/export/hub/pptx`)
 * consume these helpers so the two outputs stay visually and structurally
 * consistent. No React, no Node-only APIs here — keep it pure and testable.
 */

export type ExportHub = "home" | "beauty";

export function isExportHub(value: unknown): value is ExportHub {
  return value === "home" || value === "beauty";
}

export function hubLabelFor(hub: ExportHub): string {
  return hub === "home" ? "Home & Fragrance" : "Beauty";
}

export interface ExportThemeColors {
  /** Deep brand color for covers/dividers (hex with leading #). */
  primary: string;
  /** Same color without the leading # (pptxgenjs wants bare hex). */
  primaryHex: string;
  cream: string;
  creamHex: string;
  clay: string;
  clayHex: string;
  ochre: string;
  ochreHex: string;
  ink: string;
  inkHex: string;
}

const strip = (hex: string) => hex.replace(/^#/, "").toUpperCase();

/**
 * Brand palette per hub. Mirrors the tokens in `app/globals.css` — Home uses
 * the default forest `--color-primary`, Beauty overrides it to `#2D4B37`.
 */
export function themeColorsFor(hub: ExportHub): ExportThemeColors {
  const primary = hub === "beauty" ? "#2D4B37" : "#0A2E1F";
  const cream = "#FDFBF7";
  const clay = "#B87352";
  const ochre = "#D4A373";
  const ink = "#1A1A1A";
  return {
    primary,
    primaryHex: strip(primary),
    cream,
    creamHex: strip(cream),
    clay,
    clayHex: strip(clay),
    ochre,
    ochreHex: strip(ochre),
    ink,
    inkHex: strip(ink),
  };
}

/** Synthetic sidebar ids that do not correspond to a real data section. */
const SYNTHETIC_SECTION_IDS = new Set(["coming-soon"]);
const THEME_SECTION_IDS = new Set(["sustained-themes", "emerging-themes"]);

function sectionHasContent(section: HomeTrendSection): boolean {
  return Array.isArray(section.trends) && section.trends.length > 0;
}

/**
 * Choose which sections to include in an export.
 *
 * - No `sectionId` → every non-empty section, in hub order.
 * - `sectionId === "intelligent-themes"` → the sustained + emerging theme
 *   sections (the sidebar groups these under one synthetic entry).
 * - A real section id → just that section.
 * - A synthetic/unknown id ("coming-soon", etc.) → empty (nothing to export).
 *
 * Empty sections are always dropped defensively, even though
 * `getHomeHubSections` already sanitizes empties.
 */
export function selectSectionsForExport(
  sections: HomeData,
  sectionId?: string | null
): HomeTrendSection[] {
  const populated = sections.filter(sectionHasContent);

  if (!sectionId) {
    return populated;
  }

  if (sectionId === "intelligent-themes") {
    return populated.filter((section) => THEME_SECTION_IDS.has(section.id));
  }

  if (SYNTHETIC_SECTION_IDS.has(sectionId)) {
    return [];
  }

  return populated.filter((section) => section.id === sectionId);
}

/**
 * The single source of truth for which image a trend renders with, mirroring
 * `HubTrendCard`: prefer the trend's own image, else a curated fallback so
 * every card/slide is guaranteed to have an image.
 */
export function resolveExportImageUrl(
  trend: HomeTrend,
  hub: ExportHub
): string {
  const seed = trend.cardId || trend.slug || trend.title;
  return trend.imageUrl || getCuratedFallbackImageUrl(hub, seed);
}

export interface HubSummary {
  sectionCount: number;
  trendCount: number;
}

export function summarizeHub(sections: HomeTrendSection[]): HubSummary {
  return {
    sectionCount: sections.length,
    trendCount: sections.reduce(
      (total, section) => total + section.trends.length,
      0
    ),
  };
}

/** Long-form date for cover/title slide, e.g. "26 May 2026". */
export function formatExportDate(date: Date = new Date()): string {
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** Compact date for filenames, e.g. "2026-05-26". */
export function exportDateStamp(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/** Extract a clean display domain from a URL, or null if unparseable. */
export function domainOf(url?: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
