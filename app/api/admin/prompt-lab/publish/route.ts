import { NextRequest, NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin-auth";
import { publishPromptLabRun } from "@/lib/prompt-lab";

export async function POST(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const runId = typeof body.runId === "string" ? body.runId : "";
    if (!runId) {
      return NextResponse.json({ error: "runId is required." }, { status: 400 });
    }

    const result = await publishPromptLabRun({
      runId,
      note: typeof body.note === "string" ? body.note : undefined,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to publish prompt.",
      },
      { status: 400 }
    );
  }
}
