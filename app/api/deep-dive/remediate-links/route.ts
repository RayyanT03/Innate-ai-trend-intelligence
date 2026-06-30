import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getCachedResult,
  hashPrompt,
  loadSeedData,
  SEED_MAP,
  setCachedResult,
} from "@/lib/data";
import type { DeepDiveHomeData } from "@/types/deep-dive-home";
import {
  enforceDeepDiveLinkIntegrity,
  repairDeepDiveHomeData,
} from "@/lib/image-sourcing";
import { validateSlug } from "@/lib/api-helpers";
import { runDeepDiveSourceQualityGateOrThrow } from "@/lib/deep-dive-source-quality-gate";
import { requireHubAdminOrInternalJob } from "@/lib/internal-route-auth";

const RequestSchema = z.object({
  category: z.enum(["home", "beauty"]),
  slug: z.string().min(1),
  trendName: z.string().optional(),
});

export async function POST(request: NextRequest) {
  const authError = requireHubAdminOrInternalJob(request);
  if (authError) return authError;

  try {
    const body = await request.json();
    const parsed = RequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request",
          issues: parsed.error.issues.map(
            (issue) => `${issue.path.join(".")}: ${issue.message}`
          ),
        },
        { status: 400 }
      );
    }

    const { category, slug, trendName } = parsed.data;
    const slugResult = validateSlug(slug);
    if (slugResult instanceof NextResponse) {
      return slugResult;
    }
    if (category !== "home") {
      return NextResponse.json(
        { error: "Link remediation currently supports only home deep dives" },
        { status: 400 }
      );
    }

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
      return NextResponse.json(
        { error: `No deep dive data found for ${category}/${slugResult}` },
        { status: 404 }
      );
    }

    const resolvedTrendName =
      trendName || currentData.title || slugResult.replace(/-/g, " ");
    const repaired = repairDeepDiveHomeData(currentData, resolvedTrendName);
    const remediated = await enforceDeepDiveLinkIntegrity(
      repaired,
      resolvedTrendName
    );
    const sourceQuality = await runDeepDiveSourceQualityGateOrThrow({
      category,
      slug: slugResult,
      payload: remediated,
      trendTitle: resolvedTrendName,
      useLlm: true,
      fetchMissing: true,
    });

    const version = await setCachedResult(
      category,
      slugResult,
      sourceQuality.data,
      hashPrompt(
        `deep-dive-link-remediation:${slugResult}:${new Date().toISOString()}`
      ),
      "link-remediation"
    );

    return NextResponse.json({
      success: true,
      slug: slugResult,
      version,
      sourceQuality: sourceQuality.report,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json(
      { error: `Link remediation failed: ${message}` },
      { status: 500 }
    );
  }
}
