import { NextResponse } from "next/server";
import {
  getHubUserById,
  getHubUserFromRequest,
  listHubUsersForAdmin,
  purgeDisabledHubUser,
} from "@/lib/hub-state/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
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
    confirmation?: string;
  };
  const required = `PURGE ${target.email}`;
  if ((body.confirmation || "").trim() !== required) {
    return NextResponse.json(
      { error: `Type ${required} to permanently purge this disabled user` },
      { status: 400 }
    );
  }

  try {
    purgeDisabledHubUser({
      actorUserId: actor.id,
      targetUserId: target.id,
    });
    return NextResponse.json({ success: true, users: listHubUsersForAdmin() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Purge failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
