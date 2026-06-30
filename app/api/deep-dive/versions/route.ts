import { NextRequest, NextResponse } from "next/server";
import { listVersions, setActiveVersion, getActiveVersion, deleteVersion, deleteAllVersions } from "@/lib/data";
import { ADMIN_CATEGORIES } from "@/lib/constants";
import {
  validateCategory,
  validateSlug,
  validateVersion,
  errorResponse,
  successResponse,
} from "@/lib/api-helpers";
import { requireHubAdminOrInternalJob } from "@/lib/internal-route-auth";

/** GET /api/deep-dive/versions?category=home&slug=biophilic-design */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const slugResult = validateSlug(searchParams.get("slug"));
  if (slugResult instanceof NextResponse) {
    return slugResult;
  }
  const slug = slugResult;

  const result = validateCategory(searchParams.get("category"), ADMIN_CATEGORIES);
  if (result instanceof NextResponse) return result;

  const data = await listVersions(result, slug);
  return NextResponse.json(data);
}

/** POST /api/deep-dive/versions — switch active version */
export async function POST(request: NextRequest) {
  const authError = requireHubAdminOrInternalJob(request);
  if (authError) return authError;

  try {
    const { category, slug, version } = await request.json();

    if (!category || !slug || !version) {
      return errorResponse("Missing required fields: category, slug, version", 400);
    }

    const result = validateCategory(category, ADMIN_CATEGORIES);
    if (result instanceof NextResponse) return result;
    const slugResult = validateSlug(slug);
    if (slugResult instanceof NextResponse) return slugResult;
    const versionResult = validateVersion(version, { allowSeed: true });
    if (versionResult instanceof NextResponse) return versionResult;

    // Validate version is "seed" or exists in version list
    if (versionResult !== "seed") {
      const { versions } = await listVersions(result, slugResult);
      const exists = versions.some((v: { version: string }) => v.version === versionResult);
      if (!exists) {
        return errorResponse(`Version "${versionResult}" does not exist`, 404);
      }
    }

    await setActiveVersion(result, slugResult, versionResult);
    const active = await getActiveVersion(result, slugResult);

    return successResponse({ active });
  } catch (err) {
    console.error("Version switch error:", err);
    return errorResponse("Failed to switch version", 500);
  }
}

/** DELETE /api/deep-dive/versions?category=home&slug=biophilic-design&version=v1 */
export async function DELETE(request: NextRequest) {
  const authError = requireHubAdminOrInternalJob(request);
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const slugResult = validateSlug(searchParams.get("slug"));
    if (slugResult instanceof NextResponse) return slugResult;
    const slug = slugResult;
    const version = searchParams.get("version");

    const result = validateCategory(searchParams.get("category"), ADMIN_CATEGORIES);
    if (result instanceof NextResponse) return result;

    if (version === "seed") {
      return errorResponse("Cannot delete seed version", 400);
    }

    if (version) {
      const versionResult = validateVersion(version);
      if (versionResult instanceof NextResponse) return versionResult;
      await deleteVersion(result, slug, versionResult);
    } else {
      await deleteAllVersions(result, slug);
    }

    return successResponse();
  } catch (err) {
    console.error("Version delete error:", err);
    return errorResponse("Failed to delete version", 500);
  }
}
