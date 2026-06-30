import { NextRequest } from "next/server";

import { BEAUTY_AGENT_SDK_SECTION_IDS } from "@/lib/beauty-agent-sdk-categories";
import { DASHBOARD_SECTION_IDS } from "@/lib/constants";
import { handleSectionConfigUpdate } from "@/lib/section-config-route";

const BEAUTY_THEME_SECTION_IDS = ["sustained-themes", "emerging-themes"] as const;
const ALL_BEAUTY_CONFIG_SECTION_IDS = [
  ...DASHBOARD_SECTION_IDS,
  ...BEAUTY_AGENT_SDK_SECTION_IDS,
  ...BEAUTY_THEME_SECTION_IDS,
] as const;

export async function POST(request: NextRequest) {
  return handleSectionConfigUpdate(request, {
    category: "beauty-overview",
    validSectionIds: ALL_BEAUTY_CONFIG_SECTION_IDS,
  });
}
