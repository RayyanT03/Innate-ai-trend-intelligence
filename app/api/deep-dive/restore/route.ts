import { NextRequest, NextResponse } from "next/server";
import { setActiveVersion, getActiveVersion } from "@/lib/data";
import { ADMIN_CATEGORIES } from "@/lib/constants";
import {
  validateCategory,
  validateSlug,
  errorResponse,
  successResponse,
} from "@/lib/api-helpers";
import { requireHubAdminOrInternalJob } from "@/lib/internal-route-auth";

export async function POST(request: NextRequest) {
  const authError = requireHubAdminOrInternalJob(request);
  if (authError) return authError;

  try {
    const { category, slug } = await request.json();

    if (!slug) {
      return errorResponse("Missing required field: slug", 400);
    }

    const result = validateCategory(category, ADMIN_CATEGORIES);
    if (result instanceof NextResponse) return result;
    const slugResult = validateSlug(slug);
    if (slugResult instanceof NextResponse) return slugResult;

    const current = await getActiveVersion(result, slugResult);

    if (current === "seed") {
      return successResponse({ message: "Already using seed data" });
    }

    await setActiveVersion(result, slugResult, "seed");
    return successResponse({ message: "Restored to seed data" });
  } catch (err) {
    console.error("Restore error:", err);
    return errorResponse("Restore failed", 500);
  }
}
