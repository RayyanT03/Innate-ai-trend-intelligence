import prompts from "@/data/prompts/beauty-agent-sdk-prompts.json";
import { parseTrendCountRange } from "@/lib/home-agent-sdk-categories";

export { parseTrendCountRange };

export const LEGACY_BEAUTY_SECTION_IDS = [
  "sustained",
  "emerging",
  "point-in-time",
  "mindset",
  "retailer",
] as const;

export const BEAUTY_AGENT_SDK_SECTION_IDS = [
  "fragrance",
  "ingredients-formulation",
  "packaging-vessel",
  "consumer-mindset",
  "retail-intelligence",
  "product-trends",
  "social-cultural",
] as const;

export const BEAUTY_ALL_SECTION_IDS = [
  ...LEGACY_BEAUTY_SECTION_IDS,
  ...BEAUTY_AGENT_SDK_SECTION_IDS,
] as const;

export type LegacyBeautySectionId = (typeof LEGACY_BEAUTY_SECTION_IDS)[number];
export type BeautyAgentSdkSectionId = (typeof BEAUTY_AGENT_SDK_SECTION_IDS)[number];
export type BeautySectionId = (typeof BEAUTY_ALL_SECTION_IDS)[number];

export interface BeautyAgentSdkCategoryConfig {
  id: BeautyAgentSdkSectionId;
  categoryCode: string;
  sectionTitle: string;
  sectionSubtitle: string;
  sectionVariant: "default" | "tinted" | "mindset" | "retailer";
  trendCount: string;
  prompt: string;
}

const BEAUTY_AGENT_SDK_PROMPTS = prompts;

export const BEAUTY_AGENT_SDK_CATEGORIES: BeautyAgentSdkCategoryConfig[] =
  BEAUTY_AGENT_SDK_SECTION_IDS.map((id) => {
    const sub = BEAUTY_AGENT_SDK_PROMPTS.subcategories[id] as {
      categoryCode: string;
      sectionTitle: string;
      sectionSubtitle: string;
      sectionVariant: string;
      trendCount: string | number;
      prompt: string;
    };
    return {
      id,
      categoryCode: sub.categoryCode,
      sectionTitle: sub.sectionTitle,
      sectionSubtitle: sub.sectionSubtitle,
      sectionVariant: sub.sectionVariant as BeautyAgentSdkCategoryConfig["sectionVariant"],
      trendCount: String(sub.trendCount),
      prompt: sub.prompt,
    };
  });

export function isBeautyAgentSdkSectionId(
  value: string
): value is BeautyAgentSdkSectionId {
  return (BEAUTY_AGENT_SDK_SECTION_IDS as readonly string[]).includes(value);
}

export function isLegacyBeautySectionId(
  value: string
): value is LegacyBeautySectionId {
  return (LEGACY_BEAUTY_SECTION_IDS as readonly string[]).includes(value);
}

export function isBeautySectionId(value: string): value is BeautySectionId {
  return (BEAUTY_ALL_SECTION_IDS as readonly string[]).includes(value);
}

export function getBeautyAgentSdkCategoryConfig(
  sectionId: BeautyAgentSdkSectionId
): BeautyAgentSdkCategoryConfig {
  const found = BEAUTY_AGENT_SDK_CATEGORIES.find(
    (category) => category.id === sectionId
  );
  if (!found) {
    throw new Error(`Unknown Beauty Agent SDK section: ${sectionId}`);
  }
  return found;
}

// The shared master prompt and JSON output contract are read dynamically
// via lib/shared-prompts.ts so admin edits apply without a rebuild.
