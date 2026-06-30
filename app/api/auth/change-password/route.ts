import { NextResponse } from "next/server";

import {
  changeHubUserPassword,
  getHubUserFromRequest,
} from "@/lib/hub-state/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/auth/change-password
 *
 * Self-service password change for the signed-in hub user. Requires the
 * current password, so any signed-in member (not just admins) can use it.
 */
export async function POST(request: Request) {
  const user = getHubUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  }

  let body: { currentPassword?: unknown; newPassword?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const currentPassword =
    typeof body.currentPassword === "string" ? body.currentPassword : "";
  const newPassword =
    typeof body.newPassword === "string" ? body.newPassword : "";

  if (!currentPassword || !newPassword) {
    return NextResponse.json(
      { error: "currentPassword and newPassword are required" },
      { status: 400 }
    );
  }

  try {
    await changeHubUserPassword({
      userId: user.id,
      currentPassword,
      newPassword,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Password change failed";
    const status = /incorrect/i.test(message) ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
