import type { HomeTrend, SectionVariant } from "@/types/home";

export type HubSearchCategory = "home" | "beauty";
export type HubSearchScope = "all" | HubSearchCategory;

export interface HubSearchResult {
  id: string;
  category: HubSearchCategory;
  categoryLabel: string;
  sectionId: string;
  sectionTitle: string;
  sectionSubtitle?: string;
  variant: SectionVariant;
  themeTag?: "Sustained" | "Emerging";
  href: string;
  trend: HomeTrend;
  score: number;
  matchedFields: string[];
  snippet: string;
  order: number;
}

export interface HubSearchResponse {
  query: string;
  scope: HubSearchScope;
  total: number;
  results: HubSearchResult[];
  /**
   * True when the query exactly matches a hub name (e.g. "home" or "beauty")
   * and the response is a "browse all" listing in document order rather than
   * a relevance-scored search.
   */
  isExactHubBrowse?: boolean;
}
