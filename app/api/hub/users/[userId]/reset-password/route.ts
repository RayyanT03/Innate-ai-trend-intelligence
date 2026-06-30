import { NextResponse } from "next/server";
import {
  getHubUserFromRequest,
  listHubUsersForAdmin,
  resetHubUserPassword,
} from "@/lib/hub-state/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const actor = getHubUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  }
  if (actor.role !== "admin") {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  }

  try {
    const { userId } = await context.params;
    const result = await resetHubUserPassword(userId);
    return NextResponse.json({
      user: result.user,
      temporaryPassword: result.temporaryPassword,
      users: listHubUsersForAdmin(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Password reset failed";
    const status = /not found/i.test(message) ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
