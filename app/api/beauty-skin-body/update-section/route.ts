import { NextRequest } from "next/server";
import { handleSectionUpdate } from "@/lib/section-update-route";
import { BEAUTY_SKIN_BODY_SECTION_KEYS } from "@/lib/section-registry";

const DASHBOARD_CATEGORY = "beauty-skin-body";

export async function POST(request: NextRequest) {
  return handleSectionUpdate(request, {
    cacheScope: "beauty",
    dashboardCategory: DASHBOARD_CATEGORY,
    validSectionIds: BEAUTY_SKIN_BODY_SECTION_KEYS,
    expectedTrendCount: 5,
  });
}
