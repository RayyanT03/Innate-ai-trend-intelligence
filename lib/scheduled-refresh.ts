import path from "node:path";
import { fileURLToPath } from "node:url";

import type { SectionJobApiPath } from "@/lib/section-generation-background";

export type ScheduledRefreshHub = "home" | "beauty";
export type ScheduledRefreshSectionType = "theme" | "category";
export type ScheduledRefreshCategoryEngine = "streaming" | "sdk";

export interface ScheduledRefreshSection {
  hub: ScheduledRefreshHub;
  sectionId: string;
  type: ScheduledRefreshSectionType;
}

export const SCHEDULED_REFRESH_SECTIONS: ScheduledRefreshSection[] = [
  // Home themes
  { hub: "home", sectionId: "sustained-themes", type: "theme" },
  { hub: "home", sectionId: "emerging-themes", type: "theme" },
  // Home categories (C1-C9)
  { hub: "home", sectionId: "colour-aesthetics", type: "category" },
  { hub: "home", sectionId: "interior-lifestyle", type: "category" },
  { hub: "home", sectionId: "fragrance-scent", type: "category" },
  { hub: "home", sectionId: "vessel-packaging", type: "category" },
  { hub: "home", sectionId: "consumer-mindset", type: "category" },
  { hub: "home", sectionId: "retail-intelligence", type: "category" },
  { hub: "home", sectionId: "trade-shows", type: "category" },
  { hub: "home", sectionId: "product-trends", type: "category" },
  { hub: "home", sectionId: "social-cultural", type: "category" },
  // Beauty themes
  { hub: "beauty", sectionId: "sustained-themes", type: "theme" },
  { hub: "beauty", sectionId: "emerging-themes", type: "theme" },
  // Beauty categories (C1-C7)
  { hub: "beauty", sectionId: "fragrance", type: "category" },
  { hub: "beauty", sectionId: "ingredients-formulation", type: "category" },
  { hub: "beauty", sectionId: "packaging-vessel", type: "category" },
  { hub: "beauty", sectionId: "consumer-mindset", type: "category" },
  { hub: "beauty", sectionId: "retail-intelligence", type: "category" },
  { hub: "beauty", sectionId: "product-trends", type: "category" },
  { hub: "beauty", sectionId: "social-cultural", type: "category" },
];

export function getScheduledRefreshRepoRoot(scriptUrl: string): string {
  const scriptPath = fileURLToPath(scriptUrl);
  return path.resolve(path.dirname(scriptPath), "..");
}

export function getScheduledRefreshLogPath(repoRoot: string): string {
  return path.join(repoRoot, "data", "refresh-log.json");
}

export function getSectionGenerationStatusPath(
  repoRoot: string,
  dashboardCategory: "home-overview" | "beauty-overview",
  sectionId: string
): string {
  return path.join(
    repoRoot,
    "data",
    "cache",
    dashboardCategory,
    "sections",
    sectionId,
    "generation-status.json"
  );
}

export function getScheduledRefreshApiPath(
  section: ScheduledRefreshSection
): SectionJobApiPath {
  return section.type === "theme"
    ? `/api/${section.hub}/generate-themes`
    : `/api/${section.hub}/generate-section`;
}

export function getScheduledRefreshStatusEndpoint(
  origin: string,
  section: Pick<ScheduledRefreshSection, "hub" | "sectionId">
): string {
  return `${origin}/api/${section.hub}/section-generation-status?sectionId=${encodeURIComponent(section.sectionId)}`;
}

export function getScheduledRefreshCategoryEngine(
  env: Record<string, string | undefined> = process.env
): ScheduledRefreshCategoryEngine {
  return env.SCHEDULED_INCREMENTAL_CATEGORY_ENGINE === "sdk"
    ? "sdk"
    : "streaming";
}

export function buildScheduledRefreshPayload(
  section: Pick<ScheduledRefreshSection, "sectionId"> &
    Partial<Pick<ScheduledRefreshSection, "type">>
): {
  sectionId: string;
  mode: "incremental";
  engine?: ScheduledRefreshCategoryEngine;
  background: true;
  refreshTrigger: "scheduled";
} {
  return {
    sectionId: section.sectionId,
    mode: "incremental",
    ...(section.type === "category"
      ? { engine: getScheduledRefreshCategoryEngine() }
      : {}),
    background: true,
    refreshTrigger: "scheduled",
  };
}

export function getNextSundayAt2300London(now: Date = new Date()): string {
  const londonNow = new Date(
    now.toLocaleString("en-US", { timeZone: "Europe/London" })
  );
  const daysUntilSunday = (7 - londonNow.getDay()) % 7 || 7;
  const nextSunday = new Date(londonNow);
  nextSunday.setDate(nextSunday.getDate() + daysUntilSunday);
  nextSunday.setHours(23, 0, 0, 0);

  const offsetMs = londonNow.getTime() - now.getTime();
  return new Date(nextSunday.getTime() - offsetMs).toISOString();
}
