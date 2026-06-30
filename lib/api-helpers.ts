import { NextResponse } from "next/server";

export function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export function successResponse(data?: Record<string, unknown>) {
  return NextResponse.json({ success: true, ...data });
}

export function validateCategory(
  category: string | null,
  validList: readonly string[]
): string | NextResponse {
  if (!category || !validList.includes(category)) {
    return errorResponse(
      `Invalid category. Must be one of: ${validList.join(", ")}`,
      400
    );
  }
  return category;
}

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION_PATTERN = /^v\d+$/;

export function validateSlug(slug: string | null): string | NextResponse {
  if (!slug) {
    return errorResponse("Missing required field: slug", 400);
  }
  if (!SLUG_PATTERN.test(slug)) {
    return errorResponse(
      "Invalid slug format. Use lowercase letters, numbers, and hyphens only.",
      400
    );
  }
  return slug;
}

export function validateSectionId(
  sectionId: string | null,
  validList: readonly string[]
): string | NextResponse {
  if (!sectionId) {
    return errorResponse("sectionId is required", 400);
  }
  if (!validList.includes(sectionId)) {
    return errorResponse(
      `Invalid sectionId. Must be one of: ${validList.join(", ")}`,
      400
    );
  }
  return sectionId;
}

export function validateVersion(
  version: string | null,
  options?: { allowSeed?: boolean }
): string | NextResponse {
  if (!version) {
    return errorResponse("version is required", 400);
  }
  if (options?.allowSeed && version === "seed") {
    return version;
  }
  if (!VERSION_PATTERN.test(version)) {
    return errorResponse("Invalid version format. Expected 'vN' or 'seed'.", 400);
  }
  return version;
}
