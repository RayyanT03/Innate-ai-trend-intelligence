import { NextRequest, NextResponse } from "next/server";
import { getPromptConfig, savePromptConfig } from "@/lib/prompts";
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
    const config = await getPromptConfig(category);
    return NextResponse.json(config);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return errorResponse(message, 500);
  }
}

export async function PUT(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const { category, config } = await request.json();

    const result = validateCategory(category, ADMIN_CATEGORIES);
    if (result instanceof NextResponse) return result;

    if (!config || !config.systemPrompt || !config.userPromptTemplate || !config.model) {
      return errorResponse("Missing required config fields", 400);
    }

    await savePromptConfig(result, {
      systemPrompt: config.systemPrompt,
      userPromptTemplate: config.userPromptTemplate,
      model: config.model,
      temperature: config.temperature ?? 0.7,
    });

    return successResponse();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return errorResponse(message, 500);
  }
}
