import type {
  SectionConfigCategory,
  SectionConfigSurface,
} from "@/lib/section-config";
import {
  HOME_AGENT_SDK_CATEGORIES,
  HOME_AGENT_SDK_SECTION_IDS,
  LEGACY_HOME_SECTION_IDS,
} from "@/lib/home-agent-sdk-categories";
import {
  BEAUTY_AGENT_SDK_CATEGORIES,
  BEAUTY_AGENT_SDK_SECTION_IDS,
} from "@/lib/beauty-agent-sdk-categories";

export const HOME_HUB_SECTION_KEYS = LEGACY_HOME_SECTION_IDS;
export const HOME_NEW_CATEGORY_SECTION_KEYS = HOME_AGENT_SDK_SECTION_IDS;

export const BEAUTY_HUB_SECTION_KEYS = [
  "sustained",
  "emerging",
  "point-in-time",
  "mindset",
  "retailer",
] as const;

export const BEAUTY_AGENT_SDK_SECTION_KEYS = BEAUTY_AGENT_SDK_SECTION_IDS;

export const HOME_DEEP_DIVE_SECTION_KEYS = [
  "proofPoints",
  "marketDynamics",
  "palette",
  "fragranceTrends",
  "designSignals",
  "lifestyle",
  "newsMedia",
  "retailerObservations",
  "tradeShows",
  "socialTrends",
  "socialGallery",
  "strategicSoWhat",
] as const;

export const BEAUTY_SKIN_BODY_SECTION_KEYS = [] as const;

export const BEAUTY_DEEP_DIVE_SECTION_KEYS = [
  "keyProofPoints",
  "marketDynamics",
  "industryIntelligence",
  "academicReports",
  "pressNews",
  "productImpacts",
  "ingredientTrends",
  "strategicSoWhat",
] as const;

export interface RegenerableSectionDefinition {
  surface: SectionConfigSurface;
  category: SectionConfigCategory;
  sourceCategory: "home" | "beauty";
  sectionKey: string;
  label: string;
}

const HOME_DEEP_DIVE_LABELS: Record<
  (typeof HOME_DEEP_DIVE_SECTION_KEYS)[number],
  string
> = {
  proofPoints: "Proof Points",
  marketDynamics: "Market Dynamics",
  palette: "Colour Palette",
  fragranceTrends: "Fragrance Trends",
  designSignals: "Design Signals",
  lifestyle: "Lifestyle & Culture",
  newsMedia: "News & Media",
  retailerObservations: "Retailer Observations",
  tradeShows: "Trade Shows & Events",
  socialTrends: "Social Trends",
  socialGallery: "Social Gallery",
  strategicSoWhat: "Strategic So What",
};

const BEAUTY_DEEP_DIVE_LABELS: Record<
  (typeof BEAUTY_DEEP_DIVE_SECTION_KEYS)[number],
  string
> = {
  keyProofPoints: "Key Sources",
  marketDynamics: "Market Dynamics",
  industryIntelligence: "Industry Intelligence",
  academicReports: "Academic Reports",
  pressNews: "Press & News",
  productImpacts: "Product Impacts",
  ingredientTrends: "Ingredient Trends",
  strategicSoWhat: "Strategic So What",
};

function titleCase(key: string): string {
  return key
    .replace(/([A-Z])/g, " $1")
    .replace(/[-_]/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export const SECTION_CONFIG_REGISTRY: RegenerableSectionDefinition[] = [
  ...HOME_HUB_SECTION_KEYS.map((sectionKey) => ({
    surface: "hub" as const,
    category: "home-overview" as const,
    sourceCategory: "home" as const,
    sectionKey,
    label: titleCase(sectionKey),
  })),
  ...HOME_AGENT_SDK_CATEGORIES.map((category) => ({
    surface: "hub" as const,
    category: "home-overview" as const,
    sourceCategory: "home" as const,
    sectionKey: category.id,
    label: category.sectionTitle,
  })),
  ...BEAUTY_HUB_SECTION_KEYS.map((sectionKey) => ({
    surface: "hub" as const,
    category: "beauty-overview" as const,
    sourceCategory: "beauty" as const,
    sectionKey,
    label: titleCase(sectionKey),
  })),
  ...BEAUTY_AGENT_SDK_CATEGORIES.map((category) => ({
    surface: "hub" as const,
    category: "beauty-overview" as const,
    sourceCategory: "beauty" as const,
    sectionKey: category.id,
    label: category.sectionTitle,
  })),
  ...BEAUTY_SKIN_BODY_SECTION_KEYS.map((sectionKey) => ({
    surface: "hub" as const,
    category: "beauty-skin-body" as const,
    sourceCategory: "beauty" as const,
    sectionKey,
    label: titleCase(sectionKey),
  })),
  ...HOME_DEEP_DIVE_SECTION_KEYS.map((sectionKey) => ({
    surface: "deep-dive" as const,
    category: "home" as const,
    sourceCategory: "home" as const,
    sectionKey,
    label: HOME_DEEP_DIVE_LABELS[sectionKey],
  })),
  ...BEAUTY_DEEP_DIVE_SECTION_KEYS.map((sectionKey) => ({
    surface: "deep-dive" as const,
    category: "beauty" as const,
    sourceCategory: "beauty" as const,
    sectionKey,
    label: BEAUTY_DEEP_DIVE_LABELS[sectionKey],
  })),
];

export function getSectionDefinitionsForScope(
  surface: SectionConfigSurface,
  category: SectionConfigCategory
): RegenerableSectionDefinition[] {
  return SECTION_CONFIG_REGISTRY.filter(
    (entry) => entry.surface === surface && entry.category === category
  );
}

export function getSectionDefinition(
  scope: {
    surface: SectionConfigSurface;
    category: SectionConfigCategory;
    sectionKey: string;
  }
): RegenerableSectionDefinition | null {
  return (
    SECTION_CONFIG_REGISTRY.find(
      (entry) =>
        entry.surface === scope.surface &&
        entry.category === scope.category &&
        entry.sectionKey === scope.sectionKey
    ) || null
  );
}
