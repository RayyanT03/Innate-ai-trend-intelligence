import { NextRequest } from "next/server";

import { handleSectionGenerationStatus } from "@/lib/section-generation-status-route";
import { HOME_ALL_SECTION_IDS } from "@/lib/home-agent-sdk-categories";

const HOME_THEME_SECTION_IDS = ["sustained-themes", "emerging-themes"] as const;
const ALL_HOME_STATUS_SECTION_IDS = [
  ...HOME_ALL_SECTION_IDS,
  ...HOME_THEME_SECTION_IDS,
] as const;

export async function GET(request: NextRequest) {
  return handleSectionGenerationStatus(request, {
    dashboardCategory: "home-overview",
    validSectionIds: ALL_HOME_STATUS_SECTION_IDS,
  });
}
