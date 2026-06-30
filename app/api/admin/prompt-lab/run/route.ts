import { NextRequest, NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin-auth";
import {
  buildPromptLabPreviewPayload,
  getPromptLabSection,
  recordPromptLabRun,
  type PromptLabHub,
  type PromptLabPromptSource,
} from "@/lib/prompt-lab";
import { getInternalJobAuthHeaders } from "@/lib/internal-job-auth";

function isPromptLabHub(value: unknown): value is PromptLabHub {
  return value === "home" || value === "beauty";
}

export async function POST(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const hub = body.hub;
    const sectionId = typeof body.sectionId === "string" ? body.sectionId : "";
    if (!isPromptLabHub(hub) || !sectionId) {
      return NextResponse.json(
        { error: "Missing or invalid hub/sectionId." },
        { status: 400 }
      );
    }

    const section = await getPromptLabSection(hub, sectionId);
    if (!section) {
      return NextResponse.json(
        { error: "Prompt Lab section not found." },
        { status: 404 }
      );
    }

    const candidatePrompt =
      typeof body.promptOverride === "string"
        ? body.promptOverride.trim()
        : section.currentPrompt;
    if (!candidatePrompt) {
      return NextResponse.json(
        { error: "Prompt text is required." },
        { status: 400 }
      );
    }

    const promptSource: PromptLabPromptSource =
      candidatePrompt === section.currentPrompt ? "current" : "edited";
    const requestPayload = buildPromptLabPreviewPayload(section, candidatePrompt);
    const targetUrl = new URL(section.endpoint, request.nextUrl.origin);
    const productionResponse = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...getInternalJobAuthHeaders(),
      },
      body: JSON.stringify(requestPayload),
    });

    const responseText = await productionResponse.text();
    let responseBody: unknown = responseText;
    try {
      responseBody = responseText ? JSON.parse(responseText) : null;
    } catch {
      responseBody = { raw: responseText };
    }

    const run = await recordPromptLabRun({
      section,
      prompt: candidatePrompt,
      promptSource,
      requestPayload,
      responseStatus: productionResponse.status,
      responseBody,
    });

    return NextResponse.json({
      success: true,
      run,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Prompt Lab run failed.",
      },
      { status: 500 }
    );
  }
}
