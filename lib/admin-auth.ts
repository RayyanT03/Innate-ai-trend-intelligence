import { NextResponse, type NextRequest } from "next/server";
import { errorResponse } from "./api-helpers";
import {
  gateCookieValue,
  getRequestCookieValue,
  getRequestProtocol,
  parseSecureCookieOverride,
} from "./gate-auth";

export const ADMIN_SESSION_COOKIE = "innate-admin-session";
const ADMIN_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24;

/**
 * The admin session cookie stores sha256("innate-admin-session:<ADMIN_PASSWORD>"),
 * never the raw password — rotating ADMIN_PASSWORD invalidates all sessions.
 */
export function adminSessionCookieValue(): string | undefined {
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminPassword) return undefined;
  return gateCookieValue(ADMIN_SESSION_COOKIE, adminPassword);
}

export function isAdminSessionValue(value: string | null | undefined): boolean {
  const expected = adminSessionCookieValue();
  return Boolean(expected && value === expected);
}

export function isAdminAuthorized(request: Request | NextRequest): boolean {
  return isAdminSessionValue(
    getRequestCookieValue(request, ADMIN_SESSION_COOKIE)
  );
}

export function shouldUseSecureAdminSessionCookie(
  request: Request | NextRequest
): boolean {
  const override = parseSecureCookieOverride(
    process.env.ADMIN_SESSION_COOKIE_SECURE
  );
  if (override !== null) return override;
  return getRequestProtocol(request) === "https";
}

export function adminSessionCookieOptions(request: Request | NextRequest) {
  return {
    httpOnly: true,
    secure: shouldUseSecureAdminSessionCookie(request),
    sameSite: "strict" as const,
    path: "/",
    maxAge: ADMIN_COOKIE_MAX_AGE_SECONDS,
  };
}

/**
 * Returns an error response if the request is not authorized.
 * Returns null if authorized.
 */
export function requireAdmin(
  request: Request | NextRequest
): NextResponse | null {
  if (!isAdminAuthorized(request)) {
    return errorResponse("Unauthorized", 401);
  }
  return null;
}
