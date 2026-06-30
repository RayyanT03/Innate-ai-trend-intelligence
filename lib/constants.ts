export const ADMIN_CATEGORIES = ["home", "beauty", "home-overview", "beauty-overview"] as const;
export const DEEP_DIVE_CATEGORIES = ["home", "beauty"] as const;
export const DASHBOARD_SECTION_IDS = [
  "sustained",
  "emerging",
  "point-in-time",
  "mindset",
  "retailer",
] as const;

export type AdminCategory = (typeof ADMIN_CATEGORIES)[number];
export type DeepDiveCategory = (typeof DEEP_DIVE_CATEGORIES)[number];
export type DashboardSectionId = (typeof DASHBOARD_SECTION_IDS)[number];

export const CATEGORY_TAB_LABELS: { key: string; label: string }[] = [
  { key: "home", label: "Home" },
  { key: "beauty", label: "Beauty" },
  { key: "home-overview", label: "Home Overview" },
  { key: "beauty-overview", label: "Beauty Overview" },
];

export const SOURCE_CATEGORY_LABELS: Record<string, string> = {
  agencies: "Agencies & Fragrance Reports",
  online: "Online / Digital",
  magazines: "Magazines & Editorial",
  homeBrands: "Home Brands",
  beautyBrands: "Beauty Brands",
  tradeShows: "Trade Shows",
  social: "Social Platforms",
};
