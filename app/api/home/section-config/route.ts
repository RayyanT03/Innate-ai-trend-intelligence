import { NextRequest } from "next/server";

import { handleSectionConfigUpdate } from "@/lib/section-config-route";
import { HOME_ALL_SECTION_IDS } from "@/lib/home-agent-sdk-categories";

const HOME_THEME_SECTION_IDS = ["sustained-themes", "emerging-themes"] as const;
const ALL_HOME_CONFIG_SECTION_IDS = [
  ...HOME_ALL_SECTION_IDS,
  ...HOME_THEME_SECTION_IDS,
] as const;

export async function POST(request: NextRequest) {
  return handleSectionConfigUpdate(request, {
    category: "home-overview",
    validSectionIds: ALL_HOME_CONFIG_SECTION_IDS,
  });
}
