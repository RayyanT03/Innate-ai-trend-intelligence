import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  ADMIN_SESSION_COOKIE,
  adminSessionCookieOptions,
  adminSessionCookieValue,
  isAdminAuthorized,
  isAdminSessionValue,
  requireAdmin,
} from "../admin-auth";

const ORIGINAL_ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const ORIGINAL_ADMIN_SESSION_COOKIE_SECURE =
  process.env.ADMIN_SESSION_COOKIE_SECURE;
const ADMIN_PASSWORD = "test-admin-password";

function restoreAdminPassword() {
  if (ORIGINAL_ADMIN_PASSWORD === undefined) {
    delete process.env.ADMIN_PASSWORD;
    return;
  }

  process.env.ADMIN_PASSWORD = ORIGINAL_ADMIN_PASSWORD;
}

function restoreAdminCookieSecure() {
  if (ORIGINAL_ADMIN_SESSION_COOKIE_SECURE === undefined) {
    delete process.env.ADMIN_SESSION_COOKIE_SECURE;
    return;
  }

  process.env.ADMIN_SESSION_COOKIE_SECURE =
    ORIGINAL_ADMIN_SESSION_COOKIE_SECURE;
}

function requestWithCookie(value?: string) {
  const headers = value
    ? { cookie: `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(value)}` }
    : undefined;

  return new Request("http://localhost/internal", { headers });
}

describe("admin auth", () => {
  beforeEach(() => {
    process.env.ADMIN_PASSWORD = ADMIN_PASSWORD;
    delete process.env.ADMIN_SESSION_COOKIE_SECURE;
  });

  afterEach(() => {
    restoreAdminPassword();
    restoreAdminCookieSecure();
  });

  it("does not authorize an empty session when ADMIN_PASSWORD is unset", () => {
    delete process.env.ADMIN_PASSWORD;

    expect(isAdminSessionValue(undefined)).toBe(false);
    expect(isAdminAuthorized(new Request("http://localhost/internal"))).toBe(
      false
    );
  });

  it("authorizes a matching hashed cookie from a standard Request", () => {
    expect(isAdminAuthorized(requestWithCookie(adminSessionCookieValue()))).toBe(
      true
    );
  });

  it("authorizes a matching hashed cookie from a NextRequest", () => {
    const request = new NextRequest("http://localhost/internal", {
      headers: {
        cookie: `${ADMIN_SESSION_COOKIE}=${adminSessionCookieValue()}`,
      },
    });

    expect(isAdminAuthorized(request)).toBe(true);
  });

  it("rejects missing, mismatched, and raw-password sessions", async () => {
    expect(isAdminAuthorized(requestWithCookie())).toBe(false);
    expect(isAdminAuthorized(requestWithCookie("wrong-password"))).toBe(false);
    expect(isAdminAuthorized(requestWithCookie(ADMIN_PASSWORD))).toBe(false);

    const response = requireAdmin(requestWithCookie("wrong-password"));
    expect(response?.status).toBe(401);
    expect(response).not.toBeNull();
    await expect(response!.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("does not mark admin cookies secure for plain HTTP static-IP deployments", () => {
    const request = new Request("http://203.0.113.10:8082/api/admin/auth");

    expect(adminSessionCookieOptions(request)).toMatchObject({
      httpOnly: true,
      secure: false,
      sameSite: "strict",
      path: "/",
      maxAge: 60 * 60 * 24,
    });
  });

  it("marks admin cookies secure for HTTPS and forwarded HTTPS deployments", () => {
    expect(
      adminSessionCookieOptions(
        new Request("https://client.example.com/api/admin/auth")
      ).secure
    ).toBe(true);

    expect(
      adminSessionCookieOptions(
        new Request("http://127.0.0.1:8082/api/admin/auth", {
          headers: { "x-forwarded-proto": "https" },
        })
      ).secure
    ).toBe(true);
  });

  it("lets ADMIN_SESSION_COOKIE_SECURE explicitly override request scheme", () => {
    process.env.ADMIN_SESSION_COOKIE_SECURE = "1";
    expect(
      adminSessionCookieOptions(
        new Request("http://203.0.113.10:8082/api/admin/auth")
      ).secure
    ).toBe(true);

    process.env.ADMIN_SESSION_COOKIE_SECURE = "0";
    expect(
      adminSessionCookieOptions(
        new Request("https://client.example.com/api/admin/auth")
      ).secure
    ).toBe(false);
  });
});
