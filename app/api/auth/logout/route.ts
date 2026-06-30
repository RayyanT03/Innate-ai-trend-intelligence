import { NextResponse } from "next/server";
import {
  destroyHubSession,
  getHubSessionTokenFromRequest,
  hubSessionCookieOptions,
  HUB_SESSION_COOKIE,
} from "@/lib/hub-state/auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  destroyHubSession(getHubSessionTokenFromRequest(request));
  const response = NextResponse.json({ success: true });
  response.cookies.set(HUB_SESSION_COOKIE, "", {
    ...hubSessionCookieOptions(request, new Date(0)),
    maxAge: 0,
  });
  return response;
}
