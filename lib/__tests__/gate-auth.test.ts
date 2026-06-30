import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  SITE_SESSION_COOKIE,
  gateCookieValue,
  getSiteGatePassword,
  isSiteAuthorized,
  siteSessionCookieOptions,
  siteSessionCookieValue,
} from "../gate-auth";

const SITE_PASSWORD = "test-site-password";

function requestWithCookie(value?: string) {
  const headers = value
    ? { cookie: `${SITE_SESSION_COOKIE}=${encodeURIComponent(value)}` }
    : undefined;

  return new Request("http://localhost/", { headers });
}

describe("gate auth", () => {
  beforeEach(() => {
    vi.stubEnv("SITE_GATE_PASSWORD", SITE_PASSWORD);
    vi.stubEnv("SITE_SESSION_COOKIE_SECURE", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("derives a stable sha256 hex cookie value scoped to the cookie name", () => {
    const value = gateCookieValue(SITE_SESSION_COOKIE, SITE_PASSWORD);

    expect(value).toMatch(/^[0-9a-f]{64}$/);
    expect(value).toBe(gateCookieValue(SITE_SESSION_COOKIE, SITE_PASSWORD));
    expect(value).not.toBe(gateCookieValue("other-cookie", SITE_PASSWORD));
    expect(value).not.toContain(SITE_PASSWORD);
  });

  it("authorizes the hashed cookie from standard and Next requests", () => {
    const expected = siteSessionCookieValue()!;

    expect(isSiteAuthorized(requestWithCookie(expected))).toBe(true);

    const nextRequest = new NextRequest("http://localhost/", {
      headers: { cookie: `${SITE_SESSION_COOKIE}=${expected}` },
    });
    expect(isSiteAuthorized(nextRequest)).toBe(true);
  });

  it("rejects missing, mismatched, and raw-password cookies", () => {
    expect(isSiteAuthorized(requestWithCookie())).toBe(false);
    expect(isSiteAuthorized(requestWithCookie("wrong"))).toBe(false);
    expect(isSiteAuthorized(requestWithCookie(SITE_PASSWORD))).toBe(false);
  });

  it("falls back to the dev default outside production when unset", () => {
    vi.stubEnv("SITE_GATE_PASSWORD", "");
    vi.stubEnv("NODE_ENV", "development");

    expect(getSiteGatePassword()).toBe("password");
  });

  it("fails closed in production when unset", () => {
    vi.stubEnv("SITE_GATE_PASSWORD", "");
    vi.stubEnv("NODE_ENV", "production");

    expect(getSiteGatePassword()).toBeUndefined();
    expect(siteSessionCookieValue()).toBeUndefined();
    expect(isSiteAuthorized(requestWithCookie("anything"))).toBe(false);
  });

  it("does not mark site cookies secure for plain HTTP static-IP deployments", () => {
    expect(
      siteSessionCookieOptions(new Request("http://203.0.113.10:8082/api/site-auth"))
    ).toMatchObject({
      httpOnly: true,
      secure: false,
      sameSite: "strict",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
  });

  it("marks site cookies secure for HTTPS and forwarded HTTPS deployments", () => {
    expect(
      siteSessionCookieOptions(new Request("https://client.example.com/api/site-auth"))
        .secure
    ).toBe(true);

    expect(
      siteSessionCookieOptions(
        new Request("http://127.0.0.1:8082/api/site-auth", {
          headers: { "x-forwarded-proto": "https" },
        })
      ).secure
    ).toBe(true);
  });

  it("lets SITE_SESSION_COOKIE_SECURE explicitly override request scheme", () => {
    vi.stubEnv("SITE_SESSION_COOKIE_SECURE", "1");
    expect(
      siteSessionCookieOptions(new Request("http://203.0.113.10:8082/api/site-auth"))
        .secure
    ).toBe(true);

    vi.stubEnv("SITE_SESSION_COOKIE_SECURE", "0");
    expect(
      siteSessionCookieOptions(new Request("https://client.example.com/api/site-auth"))
        .secure
    ).toBe(false);
  });
});
