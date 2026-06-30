import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";

/**
 * Shared machinery for the two static-password gates:
 * - the site entry gate (`/`, SimplePasswordGate, SITE_GATE_PASSWORD)
 * - the admin panel gate (`/admin`, PasswordGate, ADMIN_PASSWORD)
 *
 * Session cookies store sha256("<cookie-name>:<password>") rather than the
 * raw password, so rotating a password in .env.local (followed by a service
 * restart) invalidates every existing session. Rotation tooling:
 * `npm run gate-passwords` (scripts/set-gate-passwords.sh).
 */

export const SITE_SESSION_COOKIE = "innate-site-session";
const SITE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export const SITE_GATE_DEV_FALLBACK_PASSWORD = "password";

type CookieLookupRequest = Request & {
  cookies?: {
    get(name: string): { value?: string } | undefined;
  };
};

export function gateCookieValue(cookieName: string, password: string): string {
  return createHash("sha256")
    .update(`${cookieName}:${password}`)
    .digest("hex");
}

export function parseSecureCookieOverride(
  value: string | undefined
): boolean | null {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) return null;
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return null;
}

export function getRequestProtocol(request: Request | NextRequest): string {
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto) return forwardedProto;

  try {
    return new URL(request.url).protocol.replace(/:$/, "").toLowerCase();
  } catch {
    return "";
  }
}

function getCookieValueFromHeader(
  cookieHeader: string | null,
  cookieName: string
): string | undefined {
  if (!cookieHeader) return undefined;

  const cookie = cookieHeader
    .split(";")
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${cookieName}=`));

  if (!cookie) return undefined;

  const value = cookie.slice(cookieName.length + 1);
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function getRequestCookieValue(
  request: Request | NextRequest,
  cookieName: string
): string | undefined {
  const cookieLookup = (request as CookieLookupRequest).cookies;
  const nextCookieValue = cookieLookup?.get(cookieName)?.value;
  if (nextCookieValue) return nextCookieValue;

  return getCookieValueFromHeader(request.headers.get("cookie"), cookieName);
}

let warnedSiteGateFallback = false;

/**
 * In production the site gate fails closed when SITE_GATE_PASSWORD is unset;
 * outside production it falls back to "password" so `npm run dev` and the
 * Playwright dev webServer keep working without extra env setup.
 */
export function getSiteGatePassword(): string | undefined {
  const configured = process.env.SITE_GATE_PASSWORD;
  if (configured) return configured;

  if (process.env.NODE_ENV === "production") return undefined;

  if (!warnedSiteGateFallback) {
    warnedSiteGateFallback = true;
    console.warn(
      "SITE_GATE_PASSWORD is not set; falling back to the dev default. Set it in .env.local (npm run gate-passwords) before production."
    );
  }
  return SITE_GATE_DEV_FALLBACK_PASSWORD;
}

export function siteSessionCookieValue(): string | undefined {
  const password = getSiteGatePassword();
  if (!password) return undefined;
  return gateCookieValue(SITE_SESSION_COOKIE, password);
}

export function isSiteAuthorized(request: Request | NextRequest): boolean {
  const expected = siteSessionCookieValue();
  if (!expected) return false;
  return getRequestCookieValue(request, SITE_SESSION_COOKIE) === expected;
}

export function shouldUseSecureSiteSessionCookie(
  request: Request | NextRequest
): boolean {
  const override = parseSecureCookieOverride(
    process.env.SITE_SESSION_COOKIE_SECURE
  );
  if (override !== null) return override;
  return getRequestProtocol(request) === "https";
}

export function siteSessionCookieOptions(request: Request | NextRequest) {
  return {
    httpOnly: true,
    secure: shouldUseSecureSiteSessionCookie(request),
    sameSite: "strict" as const,
    path: "/",
    maxAge: SITE_COOKIE_MAX_AGE_SECONDS,
  };
}
