import { NextResponse } from "next/server";
import {
  disableHubUser,
  getHubUserById,
  getHubUserFromRequest,
  listHubUsersForAdmin,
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

  const { userId } = await context.params;
  const target = getHubUserById(userId);
  if (!target) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    confirmEmail?: string;
  };
  if ((body.confirmEmail || "").trim().toLowerCase() !== target.email) {
    return NextResponse.json(
      { error: "Type the user's email address to confirm disable" },
      { status: 400 }
    );
  }

  try {
    const user = disableHubUser({
      actorUserId: actor.id,
      targetUserId: target.id,
    });
    return NextResponse.json({ user, users: listHubUsersForAdmin() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Disable failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
