import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hashPrompt, setSectionData } from "@/lib/data";
import { invalidateHubSectionsCache } from "@/lib/hub-data";
import {
  getTrendPipelineProvider,
  resolveTrendPipelineProviderName,
} from "@/lib/trend-pipeline/provider-registry";
import { BEAUTY_SKIN_BODY_SECTION_KEYS } from "@/lib/section-registry";
import { requireHubAdminOrInternalJob } from "@/lib/internal-route-auth";

const DASHBOARD_CATEGORY = "beauty-skin-body" as const;
const SOURCE_CATEGORY = "beauty" as const;
const VALID_SECTION_IDS = new Set<string>(BEAUTY_SKIN_BODY_SECTION_KEYS);

const RequestSchema = z.object({
  sectionId: z.string().min(1),
  customInstructions: z.string().optional(),
  promptOverride: z.string().optional(),
  sourceGroups: z.array(z.string()).optional(),
  executionProvider: z.string().optional(),
});

export async function GET(request: NextRequest) {
  const sectionId = request.nextUrl.searchParams.get("sectionId");
  if (!sectionId || !VALID_SECTION_IDS.has(sectionId)) {
    return NextResponse.json(
      { error: `Invalid sectionId. Valid: ${[...VALID_SECTION_IDS].join(", ")}` },
      { status: 400 }
    );
  }

  try {
    const { readFile } = await import("fs/promises");
    const { join } = await import("path");
    const filePath = join(process.cwd(), "data", "prompts", "beauty-agent-sdk-prompts.json");
    const raw = await readFile(filePath, "utf-8");
    const config = JSON.parse(raw);
    return NextResponse.json({
      prompt: `Agent SDK prompt for ${sectionId}`,
      sectionConfig: {
        promptOverride: null,
        sourceGroups: [],
        sourceGroupsMode: "all",
      },
      promptConfig: config.subcategories[sectionId],
    });
  } catch (error) {
    return NextResponse.json(
      { error: String(error) },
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
    const { sectionId, customInstructions, executionProvider } = parsed;

    if (!VALID_SECTION_IDS.has(sectionId)) {
      return NextResponse.json(
        { error: `Invalid sectionId: ${sectionId}. Valid: ${[...VALID_SECTION_IDS].join(", ")}` },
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

    const version = await setSectionData(
      sectionId,
      result.sectionData,
      result.promptHash,
      "claude-sonnet-4-6",
      DASHBOARD_CATEGORY
    );

    invalidateHubSectionsCache("beauty");

    return NextResponse.json({
      success: true,
      data: result.sectionData,
      version,
      model: "claude-sonnet-4-6",
      executionProvider: providerName,
      promptHash: result.promptHash,
      validationIssues: result.validationIssues,
    });
  } catch (error) {
    console.error("[beauty-skin-body/generate-section] Error:", error);
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}
