import { NextRequest, NextResponse } from "next/server";
import {
  getCachedResult,
  setCachedResult,
  hashPrompt,
  loadSeedData,
  SEED_MAP,
} from "@/lib/data";
import type { DeepDiveHomeData } from "@/types/deep-dive-home";
import { DEEP_DIVE_CATEGORIES, type DeepDiveCategory } from "@/lib/constants";
import { errorResponse, validateSlug } from "@/lib/api-helpers";
import { runDeepDiveSourceQualityGateOrThrow } from "@/lib/deep-dive-source-quality-gate";
import { requireHubAdminOrInternalJob } from "@/lib/internal-route-auth";
import { z } from "zod";

const RequestSchema = z.object({
  category: z.string(),
  slug: z.string(),
  sectionKey: z.string(),
  sectionData: z.unknown(),
});

function isValidCategory(category: string): category is DeepDiveCategory {
  return DEEP_DIVE_CATEGORIES.includes(category as DeepDiveCategory);
}

/**
 * POST /api/deep-dive/update-section
 *
 * Saves manual edits to a single section within a deep dive.
 * Loads the full deep dive, replaces the specified section, and saves a new version.
 */
export async function POST(request: NextRequest) {
  const authError = requireHubAdminOrInternalJob(request);
  if (authError) return authError;

  try {
    const body = await request.json();
    const parsed = RequestSchema.safeParse(body);

    if (!parsed.success) {
      return errorResponse(
        `Invalid request: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", ")}`,
        400
      );
    }

    const { category, slug, sectionKey, sectionData } = parsed.data;

    if (!isValidCategory(category)) {
      return errorResponse(
        `Invalid category: ${category}. Must be one of: ${DEEP_DIVE_CATEGORIES.join(", ")}`,
        400
      );
    }
    const slugResult = validateSlug(slug);
    if (slugResult instanceof NextResponse) {
      return slugResult;
    }

    // Load current deep dive data
    let currentData: DeepDiveHomeData | null = null;

    const cached = await getCachedResult<DeepDiveHomeData>(category, slugResult);
    if (cached) {
      currentData = cached.data;
    } else {
      const seedFile = SEED_MAP[category]?.[slugResult];
      if (seedFile) {
        currentData = await loadSeedData<DeepDiveHomeData>(seedFile);
      }
    }

    if (!currentData) {
      return errorResponse(
        `No existing deep dive found for ${category}/${slug}`,
        404
      );
    }

    // Validate that sectionKey exists on the data
    if (!(sectionKey in currentData)) {
      return errorResponse(
        `Invalid section key: ${sectionKey}`,
        400
      );
    }

    // Merge: replace the section with the edited data
    const mergedData: DeepDiveHomeData = {
      ...currentData,
      [sectionKey]: sectionData,
    };

    const promptHash = hashPrompt(`manual-edit-${sectionKey}-${Date.now()}`);

    const sourceQuality = await runDeepDiveSourceQualityGateOrThrow({
      category,
      slug: slugResult,
      payload: mergedData,
      trendTitle: mergedData.title,
      useLlm: true,
      fetchMissing: true,
    });

    const version = await setCachedResult(
      category,
      slugResult,
      sourceQuality.data,
      promptHash,
      "manual-edit"
    );

    return NextResponse.json({
      success: true,
      version,
      sectionKey,
      sourceQuality: sourceQuality.report,
    });
  } catch (error) {
    console.error("Section update error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return errorResponse(`Section update failed: ${message}`, 500);
  }
}
