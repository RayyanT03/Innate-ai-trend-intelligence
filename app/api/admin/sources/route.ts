import { NextRequest, NextResponse } from "next/server";
import { getSources, saveSources } from "@/lib/sources";
import { ADMIN_CATEGORIES } from "@/lib/constants";
import { validateCategory, errorResponse, successResponse } from "@/lib/api-helpers";
import { requireAdmin } from "@/lib/admin-auth";

export async function GET(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  const result = validateCategory(
    request.nextUrl.searchParams.get("category"),
    ADMIN_CATEGORIES
  );
  if (result instanceof NextResponse) return result;
  const category = result;

  try {
    const sources = await getSources(category);
    return NextResponse.json(sources);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return errorResponse(message, 500);
  }
}

export async function PUT(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const { category, sources } = await request.json();

    const result = validateCategory(category, ADMIN_CATEGORIES);
    if (result instanceof NextResponse) return result;

    if (
      !sources ||
      typeof sources !== "object" ||
      Array.isArray(sources) ||
      Object.keys(sources).length === 0
    ) {
      return errorResponse("Sources must be a non-empty object with string arrays", 400);
    }

    for (const [key, value] of Object.entries(sources)) {
      if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) {
        return errorResponse(
          `Invalid source list for key "${key}": must be an array of strings`,
          400
        );
      }
    }

    // home-overview saves to home sources
    const saveCategory = result === "home-overview" ? "home" : result;
    await saveSources(saveCategory, sources);

    return successResponse();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return errorResponse(message, 500);
  }
}
