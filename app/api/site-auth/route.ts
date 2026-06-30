import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/api-helpers";
import {
  SITE_SESSION_COOKIE,
  getSiteGatePassword,
  isSiteAuthorized,
  siteSessionCookieOptions,
  siteSessionCookieValue,
} from "@/lib/gate-auth";

export async function GET(request: NextRequest) {
  return NextResponse.json({ authenticated: isSiteAuthorized(request) });
}

export async function POST(request: NextRequest) {
  try {
    const { password } = await request.json();

    if (!password) {
      return errorResponse("Password is required", 400);
    }

    const sitePassword = getSiteGatePassword();

    if (!sitePassword) {
      console.error("SITE_GATE_PASSWORD environment variable is not set");
      return errorResponse("Server configuration error", 500);
    }

    if (password === sitePassword) {
      const response = NextResponse.json({ success: true });
      response.cookies.set(
        SITE_SESSION_COOKIE,
        siteSessionCookieValue()!,
        siteSessionCookieOptions(request)
      );
      return response;
    }

    return NextResponse.json(
      { success: false, error: "Invalid password" },
      { status: 401 }
    );
  } catch (err) {
    console.error("Site auth request error:", err);
    return errorResponse("Invalid request", 400);
  }
}
