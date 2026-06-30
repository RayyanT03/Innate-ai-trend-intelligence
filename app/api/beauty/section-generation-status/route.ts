import { NextRequest } from "next/server";

import { BEAUTY_AGENT_SDK_SECTION_IDS } from "@/lib/beauty-agent-sdk-categories";
import { DASHBOARD_SECTION_IDS } from "@/lib/constants";
import { handleSectionGenerationStatus } from "@/lib/section-generation-status-route";

const BEAUTY_THEME_SECTION_IDS = ["sustained-themes", "emerging-themes"] as const;
const ALL_BEAUTY_STATUS_SECTION_IDS = [
  ...DASHBOARD_SECTION_IDS,
  ...BEAUTY_AGENT_SDK_SECTION_IDS,
  ...BEAUTY_THEME_SECTION_IDS,
] as const;

export async function GET(request: NextRequest) {
  return handleSectionGenerationStatus(request, {
    dashboardCategory: "beauty-overview",
    validSectionIds: ALL_BEAUTY_STATUS_SECTION_IDS,
  });
}
