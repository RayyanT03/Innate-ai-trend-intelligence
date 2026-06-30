// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

let route: typeof import("./route");
let auth: typeof import("@/lib/hub-state/auth");
let dbMod: typeof import("@/lib/hub-state/db");

let tempDir = "";

function post(cookie: string | null, body: unknown) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (cookie) headers.cookie = cookie;
  return route.POST(
    new Request("http://example.com/api/auth/change-password", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    })
  );
}

async function signedInMember(email = "member@example.com", password = "old-password") {
  const user = await auth.createHubUser({ email, password });
  const session = auth.createHubSession(user.id);
  return {
    user,
    password,
    cookie: `${auth.HUB_SESSION_COOKIE}=${encodeURIComponent(session.token)}`,
  };
}

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), "change-password-route-"));
  process.env.HUB_STATE_DB_PATH = path.join(tempDir, "hub-state.sqlite");
  vi.resetModules();
  auth = await import("@/lib/hub-state/auth");
  dbMod = await import("@/lib/hub-state/db");
  route = await import("./route");
});

afterEach(async () => {
  dbMod.closeHubStateDb();
  delete process.env.HUB_STATE_DB_PATH;
  await rm(tempDir, { recursive: true, force: true });
});

describe("POST /api/auth/change-password", () => {
  it("requires a signed-in user", async () => {
    const response = await post(null, {
      currentPassword: "x",
      newPassword: "new-password",
    });
    expect(response.status).toBe(401);
  });

  it("rejects an incorrect current password with 403", async () => {
    const { cookie } = await signedInMember();
    const response = await post(cookie, {
      currentPassword: "wrong",
      newPassword: "a-new-password",
    });
    expect(response.status).toBe(403);
  });

  it("rejects a too-short new password with 400", async () => {
    const { cookie } = await signedInMember();
    const response = await post(cookie, {
      currentPassword: "old-password",
      newPassword: "short",
    });
    expect(response.status).toBe(400);
  });

  it("changes the password with the correct current password", async () => {
    const { cookie, user } = await signedInMember();
    const response = await post(cookie, {
      currentPassword: "old-password",
      newPassword: "a-fresh-password",
    });
    expect(response.status).toBe(200);

    expect(await auth.authenticateHubUser(user.email, "old-password")).toBeNull();
    expect(
      await auth.authenticateHubUser(user.email, "a-fresh-password")
    ).toMatchObject({ id: user.id });
  });
});
