import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hashPrompt, setSectionData } from "@/lib/data";
import { invalidateHubSectionsCache } from "@/lib/hub-data";
import {
  getTrendPipelineProvider,
  resolveTrendPipelineProviderName,
} from "@/lib/trend-pipeline/provider-registry";
import { BEAUTY_SKIN_BODY_SECTION_KEYS } from "@/lib/section-registry";
import type { HomeTrendSection } from "@/types/home";
import { requireHubAdminOrInternalJob } from "@/lib/internal-route-auth";

const DASHBOARD_CATEGORY = "beauty-skin-body" as const;
const SOURCE_CATEGORY = "beauty" as const;

const VALID_SECTION_IDS = new Set<string>(BEAUTY_SKIN_BODY_SECTION_KEYS);

const RequestSchema = z.object({
  sectionId: z.string().min(1),
  customInstructions: z.string().optional(),
  executionProvider: z.string().optional(),
  dryRun: z.boolean().optional(),
});

export async function GET() {
  try {
    const { readFile } = await import("fs/promises");
    const { join } = await import("path");
    const filePath = join(
      process.cwd(),
      "data",
      "prompts",
      "beauty-agent-sdk-prompts.json"
    );
    const raw = await readFile(filePath, "utf-8");
    const config = JSON.parse(raw);
    return NextResponse.json({
      success: true,
      validSectionIds: [...VALID_SECTION_IDS],
      promptConfig: config,
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: String(error) },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const authError = requireHubAdminOrInternalJob(request);
  if (authError) return authError;

  try {
    const body = await request.json();
    const parsed = RequestSchema.parse(body);
    const { sectionId, customInstructions, executionProvider, dryRun } = parsed;

    if (!VALID_SECTION_IDS.has(sectionId)) {
      return NextResponse.json(
        {
          success: false,
          error: `Invalid sectionId: ${sectionId}. Valid: ${[...VALID_SECTION_IDS].join(", ")}`,
        },
        { status: 400 }
      );
    }

    const providerName = resolveTrendPipelineProviderName(
      executionProvider || "claude-code-sdk"
    );
    const provider = getTrendPipelineProvider(providerName);

    const result = await provider.generateHubSection({
      dashboardCategory: DASHBOARD_CATEGORY,
      sourceCategory: SOURCE_CATEGORY,
      sectionId,
      sectionDescription: `Beauty Skin & Body Science: ${sectionId}`,
      extraInstructions: "",
      defaultSourceLabel: "beauty",
      sectionVariant: "default",
      model: "claude-sonnet-4-6",
      temperature: 0.7,
      baseUserPrompt: "",
      customInstructions,
    });

    if (dryRun) {
      return NextResponse.json({
        success: true,
        dryRun: true,
        sectionId,
        trendCount: result.sectionData.trends.length,
        trends: result.sectionData.trends.map((t) => ({
          title: t.title,
          source: t.source,
          imageUrl: t.imageUrl,
          citationCount: t.citationUrls?.length ?? 0,
          alternativeImageCount: t.alternativeImages?.length ?? 0,
        })),
        validationIssues: result.validationIssues,
      });
    }

    // Save section data
    const version = await setSectionData(
      sectionId,
      result.sectionData,
      result.promptHash,
      "claude-sonnet-4-6",
      DASHBOARD_CATEGORY
    );

    // Invalidate cache
    invalidateHubSectionsCache("beauty");

    return NextResponse.json({
      success: true,
      sectionId,
      version,
      trendCount: result.sectionData.trends.length,
      trends: result.sectionData.trends.map((t) => ({
        title: t.title,
        source: t.source,
        imageUrl: t.imageUrl,
        citationCount: t.citationUrls?.length ?? 0,
        alternativeImageCount: t.alternativeImages?.length ?? 0,
      })),
      validationIssues: result.validationIssues,
    });
  } catch (error) {
    console.error("[beauty/generate-new-section] Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}
