import { NextRequest, NextResponse } from "next/server";
import { listSectionVersions, setSectionActiveVersion } from "@/lib/data";
import {
  assessHubSectionVersionActivation,
  filterSafeHubSectionVersions,
} from "@/lib/hub-section-version-safety";
import { invalidateHubSectionsCache } from "@/lib/hub-data";
import { DASHBOARD_SECTION_IDS } from "@/lib/constants";
import { BEAUTY_AGENT_SDK_SECTION_IDS } from "@/lib/beauty-agent-sdk-categories";
import { validateSectionId, validateVersion } from "@/lib/api-helpers";
import { requireHubAdminOrInternalJob } from "@/lib/internal-route-auth";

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
 * GET /api/beauty/section-versions?sectionId=X
 * Returns the version list and active version for a beauty section.
 *
 * POST /api/beauty/section-versions?sectionId=X&version=vN
 * Activates a specific version for a beauty section.
 */
export async function GET(request: NextRequest) {
  const sectionIdResult = validateSectionId(
    request.nextUrl.searchParams.get("sectionId"),
    ALL_BEAUTY_SECTION_IDS
  );
  if (sectionIdResult instanceof NextResponse) {
    return sectionIdResult;
  }
  const sectionId = sectionIdResult;

  try {
    const result = await listSectionVersions(sectionId, DASHBOARD_CATEGORY);
    const versions = await filterSafeHubSectionVersions({
      sectionId,
      dashboardCategory: DASHBOARD_CATEGORY,
      deepDiveCategory: "beauty",
      versions: result.versions,
    });
    return NextResponse.json({ ...result, versions });
  } catch (error) {
    console.error("Section versions error:", error);
    return NextResponse.json(
      { error: "Failed to list versions" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const authError = requireHubAdminOrInternalJob(request);
  if (authError) return authError;

  const sectionIdResult = validateSectionId(
    request.nextUrl.searchParams.get("sectionId"),
    ALL_BEAUTY_SECTION_IDS
  );
  if (sectionIdResult instanceof NextResponse) {
    return sectionIdResult;
  }
  const sectionId = sectionIdResult;

  const versionResult = validateVersion(
    request.nextUrl.searchParams.get("version"),
    { allowSeed: true }
  );
  if (versionResult instanceof NextResponse) {
    return versionResult;
  }
  const version = versionResult;

  try {
    const activation = await assessHubSectionVersionActivation({
      sectionId,
      version,
      dashboardCategory: DASHBOARD_CATEGORY,
      deepDiveCategory: "beauty",
    });
    if (!activation.ok) {
      return NextResponse.json(
        {
          error: activation.error,
          unsafeTargets: activation.unsafeTargets,
        },
        { status: activation.status }
      );
    }

    await setSectionActiveVersion(sectionId, version, DASHBOARD_CATEGORY);
    invalidateHubSectionsCache("beauty");
    return NextResponse.json({ success: true, sectionId, active: version });
  } catch (error) {
    console.error("Version switch error:", error);
    return NextResponse.json(
      { error: "Failed to switch version" },
      { status: 500 }
    );
  }
}
