import { NextRequest } from "next/server";
import { handleSectionUpdate } from "@/lib/section-update-route";
import { HOME_ALL_SECTION_IDS } from "@/lib/home-agent-sdk-categories";

/**
 * POST /api/home/update-section
 *
 * Saves edited section data to the section-level cache.
 * Body: { sectionId: string, section: HomeTrendSection }
 */
export async function POST(request: NextRequest) {
  return handleSectionUpdate(request, {
    cacheScope: "home",
    dashboardCategory: "home-overview",
    validSectionIds: HOME_ALL_SECTION_IDS,
    expectedTrendCount: { min: 1, max: 18 },
  });
}
