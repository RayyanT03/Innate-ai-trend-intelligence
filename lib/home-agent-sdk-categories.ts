import prompts from "@/data/prompts/home-agent-sdk-prompts.json";

export const LEGACY_HOME_SECTION_IDS = [
  "sustained",
  "emerging",
  "point-in-time",
  "mindset",
  "retailer",
] as const;

export const HOME_AGENT_SDK_SECTION_IDS = [
  "colour-aesthetics",
  "interior-lifestyle",
  "fragrance-scent",
  "vessel-packaging",
  "consumer-mindset",
  "retail-intelligence",
  "trade-shows",
  "product-trends",
  "social-cultural",
] as const;

export const HOME_THEME_SECTION_IDS = [
  "sustained-themes",
  "emerging-themes",
] as const;

export const HOME_ALL_SECTION_IDS = [
  ...LEGACY_HOME_SECTION_IDS,
  ...HOME_AGENT_SDK_SECTION_IDS,
  ...HOME_THEME_SECTION_IDS,
] as const;

export type LegacyHomeSectionId = (typeof LEGACY_HOME_SECTION_IDS)[number];
export type HomeAgentSdkSectionId = (typeof HOME_AGENT_SDK_SECTION_IDS)[number];
export type HomeSectionId = (typeof HOME_ALL_SECTION_IDS)[number];

export interface HomeAgentSdkCategoryConfig {
  id: HomeAgentSdkSectionId;
  categoryCode: string;
  sectionTitle: string;
  sectionSubtitle: string;
  sectionVariant: "default" | "tinted" | "mindset" | "retailer";
  trendCount: string;
  prompt: string;
}

const HOME_AGENT_SDK_PROMPTS = prompts;

export const HOME_AGENT_SDK_CATEGORIES: HomeAgentSdkCategoryConfig[] =
  HOME_AGENT_SDK_SECTION_IDS.map((id) => ({
    id,
    categoryCode: HOME_AGENT_SDK_PROMPTS.subcategories[id].categoryCode,
    sectionTitle: HOME_AGENT_SDK_PROMPTS.subcategories[id].sectionTitle,
    sectionSubtitle: HOME_AGENT_SDK_PROMPTS.subcategories[id].sectionSubtitle,
    sectionVariant: HOME_AGENT_SDK_PROMPTS.subcategories[id]
      .sectionVariant as HomeAgentSdkCategoryConfig["sectionVariant"],
    trendCount: HOME_AGENT_SDK_PROMPTS.subcategories[id].trendCount,
    prompt: HOME_AGENT_SDK_PROMPTS.subcategories[id].prompt,
  }));

export function isHomeAgentSdkSectionId(
  value: string
): value is HomeAgentSdkSectionId {
  return (HOME_AGENT_SDK_SECTION_IDS as readonly string[]).includes(value);
}

export function isLegacyHomeSectionId(value: string): value is LegacyHomeSectionId {
  return (LEGACY_HOME_SECTION_IDS as readonly string[]).includes(value);
}

export function isHomeSectionId(value: string): value is HomeSectionId {
  return (HOME_ALL_SECTION_IDS as readonly string[]).includes(value);
}

export function getHomeAgentSdkCategoryConfig(
  sectionId: HomeAgentSdkSectionId
): HomeAgentSdkCategoryConfig {
  const found = HOME_AGENT_SDK_CATEGORIES.find((category) => category.id === sectionId);
  if (!found) {
    throw new Error(`Unknown Home Agent SDK section: ${sectionId}`);
  }
  return found;
}

export function parseTrendCountRange(
  value: string
): { min: number; max: number } {
  const match = value.trim().match(/^(\d+)\s*-\s*(\d+)$/);
  if (!match) {
    const exact = Number(value.trim());
    if (Number.isFinite(exact) && exact > 0) {
      return { min: exact, max: exact };
    }
    throw new Error(`Invalid trend count range: ${value}`);
  }

  const min = Number(match[1]);
  const max = Number(match[2]);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max < min) {
    throw new Error(`Invalid trend count range: ${value}`);
  }

  return { min, max };
}

// The shared master prompt and JSON output contract are read dynamically
// via lib/shared-prompts.ts so admin edits apply without a rebuild.
