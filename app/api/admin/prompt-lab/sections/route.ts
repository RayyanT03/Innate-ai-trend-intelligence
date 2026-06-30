import { NextRequest, NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin-auth";
import {
  listPromptLabHistory,
  listPromptLabRuns,
  listPromptLabSections,
} from "@/lib/prompt-lab";

export async function GET(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const sections = await listPromptLabSections();
    const sectionsWithState = await Promise.all(
      sections.map(async (section) => ({
        ...section,
        recentRuns: await listPromptLabRuns({
          hub: section.hub,
          sectionId: section.sectionId,
          limit: 5,
        }),
        history: await listPromptLabHistory(section.hub, section.sectionId),
      }))
    );

    return NextResponse.json({
      success: true,
      sections: sectionsWithState,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to load Prompt Lab sections.",
      },
      { status: 500 }
    );
  }
}
