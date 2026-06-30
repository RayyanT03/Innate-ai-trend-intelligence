import { NextRequest, NextResponse } from "next/server";

import { getSectionGenerationState } from "@/lib/data";

interface SectionGenerationStatusRouteOptions {
  dashboardCategory: "home-overview" | "beauty-overview";
  validSectionIds: readonly string[];
}

export async function handleSectionGenerationStatus(
  request: NextRequest,
  options: SectionGenerationStatusRouteOptions
) {
  const sectionId = request.nextUrl.searchParams.get("sectionId");
  if (!sectionId || !options.validSectionIds.includes(sectionId)) {
    return NextResponse.json(
      { error: "Invalid or missing sectionId" },
      { status: 400 }
    );
  }

  const state = await getSectionGenerationState(
    sectionId,
    options.dashboardCategory
  );

  return NextResponse.json({
    sectionId,
    generationState: state,
  });
}
