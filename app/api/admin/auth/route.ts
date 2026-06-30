import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/api-helpers";
import {
  ADMIN_SESSION_COOKIE,
  adminSessionCookieOptions,
  adminSessionCookieValue,
  isAdminAuthorized,
} from "@/lib/admin-auth";

export async function GET(request: NextRequest) {
  return NextResponse.json({ authenticated: isAdminAuthorized(request) });
}

export async function POST(request: NextRequest) {
  try {
    const { password } = await request.json();

    if (!password) {
      return errorResponse("Password is required", 400);
    }

    const adminPassword = process.env.ADMIN_PASSWORD;

    if (!adminPassword) {
      console.error("ADMIN_PASSWORD environment variable is not set");
      return errorResponse("Server configuration error", 500);
    }

    if (password === adminPassword) {
      const response = NextResponse.json({ success: true });
      response.cookies.set(
        ADMIN_SESSION_COOKIE,
        adminSessionCookieValue()!,
        adminSessionCookieOptions(request)
      );
      return response;
    }

    return NextResponse.json(
      { success: false, error: "Invalid password" },
      { status: 401 }
    );
  } catch (err) {
    console.error("Auth request error:", err);
    return errorResponse("Invalid request", 400);
  }
}
