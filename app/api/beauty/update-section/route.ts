import { NextRequest } from "next/server";
import { handleSectionUpdate } from "@/lib/section-update-route";
import { DASHBOARD_SECTION_IDS } from "@/lib/constants";
import { BEAUTY_AGENT_SDK_SECTION_IDS } from "@/lib/beauty-agent-sdk-categories";

const DASHBOARD_CATEGORY = "beauty-overview";
const BEAUTY_THEME_SECTION_IDS = [
  "sustained-themes",
  "emerging-themes",
] as const;

const ALL_BEAUTY_SECTION_IDS = [
  ...DASHBOARD_SECTION_IDS,
  ...BEAUTY_AGENT_SDK_SECTION_IDS,
  ...BEAUTY_THEME_SECTION_IDS,
] as const;

/**
 * POST /api/beauty/update-section
 *
 * Saves edited section data to the section-level cache for beauty.
 * Body: { sectionId: string, section: HomeTrendSection }
 */
export async function POST(request: NextRequest) {
  return handleSectionUpdate(request, {
    cacheScope: "beauty",
    dashboardCategory: DASHBOARD_CATEGORY,
    validSectionIds: ALL_BEAUTY_SECTION_IDS,
    expectedTrendCount: { min: 1, max: 18 },
  });
}
