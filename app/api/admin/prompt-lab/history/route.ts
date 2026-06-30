import { NextRequest, NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin-auth";
import {
  listPromptLabHistory,
  restorePromptLabHistoryEntry,
  type PromptLabHub,
} from "@/lib/prompt-lab";

function isPromptLabHub(value: unknown): value is PromptLabHub {
  return value === "home" || value === "beauty";
}

export async function GET(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const hub = request.nextUrl.searchParams.get("hub");
    const sectionId = request.nextUrl.searchParams.get("sectionId") || "";
    if (!isPromptLabHub(hub) || !sectionId) {
      return NextResponse.json(
        { error: "Missing or invalid hub/sectionId." },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      history: await listPromptLabHistory(hub, sectionId),
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to load prompt history.",
      },
      { status: 500 }
    );
  }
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
    const historyId =
      typeof body.historyId === "string" ? body.historyId : "";
    if (!isPromptLabHub(hub) || !sectionId || !historyId) {
      return NextResponse.json(
        { error: "Missing or invalid hub/sectionId/historyId." },
        { status: 400 }
      );
    }

    const historyEntry = await restorePromptLabHistoryEntry({
      hub,
      sectionId,
      historyId,
      note: typeof body.note === "string" ? body.note : undefined,
    });

    return NextResponse.json({
      success: true,
      historyEntry,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to restore prompt history.",
      },
      { status: 400 }
    );
  }
}
