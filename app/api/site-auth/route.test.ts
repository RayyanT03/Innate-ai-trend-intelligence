import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET, POST } from "./route";
import { SITE_SESSION_COOKIE, gateCookieValue } from "@/lib/gate-auth";

const SITE_PASSWORD = "test-site-password";

function postRequest(body: unknown) {
  return new NextRequest("http://localhost/api/site-auth", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function getRequest(cookieValue?: string) {
  return new NextRequest("http://localhost/api/site-auth", {
    headers: cookieValue
      ? { cookie: `${SITE_SESSION_COOKIE}=${cookieValue}` }
      : undefined,
  });
}

describe("site-auth route", () => {
  beforeEach(() => {
    vi.stubEnv("SITE_GATE_PASSWORD", SITE_PASSWORD);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("accepts the correct password and sets a hashed httpOnly cookie", async () => {
    const response = await POST(postRequest({ password: SITE_PASSWORD }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true });

    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(
      `${SITE_SESSION_COOKIE}=${gateCookieValue(SITE_SESSION_COOKIE, SITE_PASSWORD)}`
    );
    expect(setCookie.toLowerCase()).toContain("httponly");
    expect(setCookie).not.toContain(SITE_PASSWORD);
  });

  it("rejects a wrong password with 401", async () => {
    const response = await POST(postRequest({ password: "wrong" }));

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      success: false,
      error: "Invalid password",
    });
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("rejects a missing password with 400", async () => {
    const response = await POST(postRequest({}));
    expect(response.status).toBe(400);
  });

  it("fails closed with 500 when unconfigured in production", async () => {
    vi.stubEnv("SITE_GATE_PASSWORD", "");
    vi.stubEnv("NODE_ENV", "production");

    const response = await POST(postRequest({ password: "password" }));
    expect(response.status).toBe(500);
  });

  it("reports authentication state from the hashed cookie", async () => {
    const valid = await GET(
      getRequest(gateCookieValue(SITE_SESSION_COOKIE, SITE_PASSWORD))
    );
    await expect(valid.json()).resolves.toEqual({ authenticated: true });

    const missing = await GET(getRequest());
    await expect(missing.json()).resolves.toEqual({ authenticated: false });

    const rawPassword = await GET(getRequest(SITE_PASSWORD));
    await expect(rawPassword.json()).resolves.toEqual({ authenticated: false });
  });
});
