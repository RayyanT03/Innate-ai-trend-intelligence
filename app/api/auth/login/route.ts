import { NextResponse } from "next/server";
import {
  authenticateHubUser,
  createHubSession,
  hubSessionCookieOptions,
  HUB_SESSION_COOKIE,
} from "@/lib/hub-state/auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      email?: string;
      password?: string;
    };

    const email = body.email?.trim();
    const password = body.password || "";
    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required" },
        { status: 400 }
      );
    }

    const user = await authenticateHubUser(email, password);
    if (!user) {
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    const session = createHubSession(user.id);
    const response = NextResponse.json({ success: true, user });
    response.cookies.set(
      HUB_SESSION_COOKIE,
      session.token,
      hubSessionCookieOptions(request, session.expiresAt)
    );
    return response;
  } catch (error) {
    console.error("hub login error:", error);
    return NextResponse.json(
      { error: "Login failed" },
      { status: 500 }
    );
  }
}
