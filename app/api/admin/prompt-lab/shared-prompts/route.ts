import { NextRequest, NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin-auth";
import {
  getSharedPrompts,
  listSharedPromptHistory,
  publishSharedPrompts,
  restoreSharedPrompts,
  validateSharedPrompts,
} from "@/lib/shared-prompts";

export const dynamic = "force-dynamic";

/** Current shared prompt texts plus their edit history. */
export async function GET(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    return NextResponse.json({
      success: true,
      prompts: getSharedPrompts(),
      history: listSharedPromptHistory(),
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to load shared prompts.",
      },
      { status: 500 }
    );
  }
}

/**
 * Publish edited shared prompts, or restore a historical snapshot.
 * Body: { action: "publish", homeMasterPrompt, beautyMasterPrompt, homeOutputFormat, beautyOutputFormat, note? }
 *     | { action: "restore", historyId, note? }
 */
export async function POST(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    if (body.action === "restore") {
      const historyId = typeof body.historyId === "string" ? body.historyId : "";
      if (!historyId) {
        return NextResponse.json({ error: "Missing historyId." }, { status: 400 });
      }
      const entry = await restoreSharedPrompts({
        historyId,
        note: typeof body.note === "string" ? body.note : undefined,
      });
      return NextResponse.json({
        success: true,
        historyEntry: entry,
        prompts: getSharedPrompts(),
      });
    }

    if (body.action === "publish") {
      const legacyMasterPrompt =
        typeof body.masterPrompt === "string" ? body.masterPrompt : "";
      const homeMasterPrompt =
        typeof body.homeMasterPrompt === "string"
          ? body.homeMasterPrompt
          : legacyMasterPrompt;
      const beautyMasterPrompt =
        typeof body.beautyMasterPrompt === "string"
          ? body.beautyMasterPrompt
          : legacyMasterPrompt;
      const homeOutputFormat =
        typeof body.homeOutputFormat === "string" ? body.homeOutputFormat : "";
      const beautyOutputFormat =
        typeof body.beautyOutputFormat === "string" ? body.beautyOutputFormat : "";

      const validationErrors = validateSharedPrompts({
        homeMasterPrompt,
        beautyMasterPrompt,
        homeOutputFormat,
        beautyOutputFormat,
      });
      if (validationErrors.length > 0) {
        return NextResponse.json(
          { error: validationErrors.join(" "), validationErrors },
          { status: 400 }
        );
      }

      const entry = await publishSharedPrompts({
        homeMasterPrompt,
        beautyMasterPrompt,
        homeOutputFormat,
        beautyOutputFormat,
        note: typeof body.note === "string" ? body.note : undefined,
      });
      return NextResponse.json({
        success: true,
        historyEntry: entry,
        prompts: getSharedPrompts(),
      });
    }

    return NextResponse.json(
      { error: 'Invalid action — expected "publish" or "restore".' },
      { status: 400 }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Shared prompt update failed.";
    // Validation-style failures from the lib read as 400s, not 500s.
    const status = /must|No changes to publish|not found|Refusing/.test(message) ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
