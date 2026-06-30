import { NextRequest, NextResponse } from "next/server";

import {
  saveSectionGenerationConfig,
  type SectionConfigCategory,
} from "@/lib/section-config";
import { requireHubAdminOrInternalJob } from "@/lib/internal-route-auth";

interface HandleSectionConfigUpdateOptions {
  category: SectionConfigCategory;
  validSectionIds: readonly string[];
}

export async function handleSectionConfigUpdate(
  request: NextRequest,
  options: HandleSectionConfigUpdateOptions
) {
  const authError = requireHubAdminOrInternalJob(request);
  if (authError) return authError;

  try {
    const body = (await request.json()) as {
      sectionId?: string;
      promptOverride?: string;
      sourceGroups?: string[];
    };
    const { sectionId, promptOverride, sourceGroups } = body;

    if (!sectionId || !options.validSectionIds.includes(sectionId)) {
      return NextResponse.json(
        { error: "Invalid or missing sectionId" },
        { status: 400 }
      );
    }

    const config = await saveSectionGenerationConfig(
      {
        surface: "hub",
        category: options.category,
        sectionKey: sectionId,
      },
      {
        promptOverride,
        sourceGroups,
      }
    );

    return NextResponse.json({
      success: true,
      sectionConfig: config,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to save section config",
      },
      { status: 500 }
    );
  }
}
