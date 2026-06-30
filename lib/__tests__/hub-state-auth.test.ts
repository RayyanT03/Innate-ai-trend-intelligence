import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeHubStateDb, getHubStateDb } from "@/lib/hub-state/db";
import {
  authenticateHubUser,
  changeHubUserPassword,
  createHubSession,
  createHubUser,
  createHubUserWithTemporaryPassword,
  disableHubUser,
  destroyHubSession,
  getHubUserById,
  getHubUserBySessionToken,
  hubSessionCookieOptions,
  listHubUsersForAdmin,
  purgeDisabledHubUser,
  resetHubUserPassword,
} from "@/lib/hub-state/auth";
import { recordHubOpen } from "@/lib/hub-state/usage";

let tempDir = "";

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), "hub-state-auth-"));
  process.env.HUB_STATE_DB_PATH = path.join(tempDir, "hub-state.sqlite");
});

afterEach(async () => {
  closeHubStateDb();
  delete process.env.HUB_STATE_DB_PATH;
  delete process.env.HUB_SESSION_COOKIE_SECURE;
  await rm(tempDir, { recursive: true, force: true });
});

describe("hub user auth", () => {
  it("authenticates with a hashed password and session token", async () => {
    const user = await createHubUser({
      email: "Team@Example.com",
      password: "correct horse",
      name: "Team",
      role: "admin",
    });

    expect(await authenticateHubUser("team@example.com", "wrong")).toBeNull();
    const authed = await authenticateHubUser("team@example.com", "correct horse");
    expect(authed).toMatchObject({ id: user.id, role: "admin" });

    const session = createHubSession(user.id);
    expect(getHubUserBySessionToken(session.token)).toMatchObject({
      id: user.id,
      email: "team@example.com",
    });

    destroyHubSession(session.token);
    expect(getHubUserBySessionToken(session.token)).toBeNull();
  });

  it("rejects disabled users", async () => {
    await createHubUser({
      email: "disabled@example.com",
      password: "secret",
      disabled: true,
    });

    expect(await authenticateHubUser("disabled@example.com", "secret")).toBeNull();
  });

  it("supports the admin-managed user lifecycle without exposing stored passwords", async () => {
    const admin = await createHubUser({
      email: "admin@example.com",
      password: "admin-secret",
      role: "admin",
    });
    const { user: member, temporaryPassword } =
      await createHubUserWithTemporaryPassword({
        email: "Member@Example.com",
        name: "Member User",
      });

    expect(member).toMatchObject({
      email: "member@example.com",
      role: "member",
      branchSource: "main",
      disabled: false,
    });
    expect(temporaryPassword).toMatch(/^Ia-.+-temp$/);
    expect(await authenticateHubUser(member.email, temporaryPassword)).toMatchObject({
      id: member.id,
    });

    const session = createHubSession(member.id);
    expect(
      listHubUsersForAdmin().find((candidate) => candidate.id === member.id)
    ).toMatchObject({
      activeSessionCount: 1,
      overlayCount: 0,
    });

    const reset = await resetHubUserPassword(member.id);
    expect(reset.temporaryPassword).toMatch(/^Ia-.+-temp$/);
    expect(await authenticateHubUser(member.email, temporaryPassword)).toBeNull();
    expect(await authenticateHubUser(member.email, reset.temporaryPassword))
      .toMatchObject({ id: member.id });
    expect(getHubUserBySessionToken(session.token)).toBeNull();

    const postResetSession = createHubSession(member.id);
    const disabled = disableHubUser({
      actorUserId: admin.id,
      targetUserId: member.id,
    });
    expect(disabled.disabled).toBe(true);
    expect(await authenticateHubUser(member.email, reset.temporaryPassword)).toBeNull();
    expect(getHubUserBySessionToken(postResetSession.token)).toBeNull();
    expect(getHubUserById(member.id)).toMatchObject({ disabled: true });

    purgeDisabledHubUser({
      actorUserId: admin.id,
      targetUserId: member.id,
    });
    expect(getHubUserById(member.id)).toBeNull();
  });

  it("counts cumulative sessions, active sessions, opens, and personal overlays for the admin user table", async () => {
    const member = await createHubUser({
      email: "stats@example.com",
      password: "member-secret",
    });
    const session = createHubSession(member.id);
    const endedSession = createHubSession(member.id);
    destroyHubSession(endedSession.token);
    recordHubOpen({
      userId: member.id,
      hub: "home",
      path: "/home",
      openedAt: "2026-06-27T18:00:00.000Z",
    });

    const now = new Date().toISOString();
    const expiredAt = new Date(Date.now() - 60_000).toISOString();
    getHubStateDb()
      .prepare(
        `INSERT INTO hub_sessions (id, user_id, token_hash, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run("expired-session", member.id, "expired-token-hash", expiredAt, now);
    getHubStateDb()
      .prepare(
        `INSERT INTO user_card_overlays (
          user_id, hub, section_id, card_id, status_override, edited_fields_json,
          base_card_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        member.id,
        "home",
        "emerging-themes",
        "card-1",
        "promoted",
        JSON.stringify({ title: "Personal edit" }),
        JSON.stringify({ cardId: "card-1", title: "Base card" }),
        now,
        now
      );

    expect(
      listHubUsersForAdmin().find((candidate) => candidate.id === member.id)
    ).toMatchObject({
      activeSessionCount: 1,
      totalSessionCount: 3,
      overlayCount: 1,
      hubOpenCount: 1,
      lastSeenAt: expect.any(String),
    });
    destroyHubSession(session.token);
    expect(
      listHubUsersForAdmin().find((candidate) => candidate.id === member.id)
    ).toMatchObject({
      activeSessionCount: 0,
      totalSessionCount: 3,
    });
  });

  it("lets a member change their own password with the correct current one, and keeps their session", async () => {
    const { user, temporaryPassword } =
      await createHubUserWithTemporaryPassword({ email: "self@example.com" });
    const session = createHubSession(user.id);

    // Wrong current password is rejected.
    await expect(
      changeHubUserPassword({
        userId: user.id,
        currentPassword: "not-the-password",
        newPassword: "brand-new-pass",
      })
    ).rejects.toThrow(/incorrect/i);

    // Too-short and unchanged passwords are rejected.
    await expect(
      changeHubUserPassword({
        userId: user.id,
        currentPassword: temporaryPassword,
        newPassword: "short",
      })
    ).rejects.toThrow(/at least/i);
    await expect(
      changeHubUserPassword({
        userId: user.id,
        currentPassword: temporaryPassword,
        newPassword: temporaryPassword,
      })
    ).rejects.toThrow(/different/i);

    // Correct current password updates it.
    await changeHubUserPassword({
      userId: user.id,
      currentPassword: temporaryPassword,
      newPassword: "brand-new-pass",
    });

    expect(await authenticateHubUser(user.email, temporaryPassword)).toBeNull();
    expect(await authenticateHubUser(user.email, "brand-new-pass")).toMatchObject(
      { id: user.id }
    );
    // Session survives a self-service change (unlike an admin reset).
    expect(getHubUserBySessionToken(session.token)).toMatchObject({ id: user.id });
  });

  it("refuses a password change for a disabled user", async () => {
    const admin = await createHubUser({
      email: "admin@example.com",
      password: "admin-secret",
      role: "admin",
    });
    const member = await createHubUser({
      email: "soon-disabled@example.com",
      password: "member-secret",
    });
    disableHubUser({ actorUserId: admin.id, targetUserId: member.id });

    await expect(
      changeHubUserPassword({
        userId: member.id,
        currentPassword: "member-secret",
        newPassword: "brand-new-pass",
      })
    ).rejects.toThrow(/not found/i);
  });

  it("protects the current account and last active admin from destructive actions", async () => {
    const admin = await createHubUser({
      email: "admin@example.com",
      password: "admin-secret",
      role: "admin",
    });
    const member = await createHubUser({
      email: "member@example.com",
      password: "member-secret",
    });

    expect(() =>
      disableHubUser({ actorUserId: admin.id, targetUserId: admin.id })
    ).toThrow(/own account/i);
    expect(() =>
      disableHubUser({ actorUserId: member.id, targetUserId: admin.id })
    ).toThrow(/last active admin/i);

    const secondAdmin = await createHubUser({
      email: "second-admin@example.com",
      password: "admin-secret",
      role: "admin",
    });
    expect(
      disableHubUser({ actorUserId: admin.id, targetUserId: secondAdmin.id })
    ).toMatchObject({ disabled: true });
    expect(() =>
      purgeDisabledHubUser({
        actorUserId: secondAdmin.id,
        targetUserId: secondAdmin.id,
      })
    ).toThrow(/own account/i);
  });

  it("does not mark staging HTTP session cookies secure unless explicitly enabled", () => {
    const httpRequest = new Request("http://203.0.113.10:8082/api/auth/login");

    expect(hubSessionCookieOptions(httpRequest).secure).toBe(false);

    process.env.HUB_SESSION_COOKIE_SECURE = "1";
    expect(hubSessionCookieOptions(httpRequest).secure).toBe(true);
  });

  it("marks session cookies secure for HTTPS and forwarded-HTTPS requests", () => {
    delete process.env.HUB_SESSION_COOKIE_SECURE;

    expect(
      hubSessionCookieOptions(
        new Request("https://client.example.com/api/auth/login")
      ).secure
    ).toBe(true);

    expect(
      hubSessionCookieOptions(
        new Request("http://127.0.0.1:8082/api/auth/login", {
          headers: { "x-forwarded-proto": "https" },
        })
      ).secure
    ).toBe(true);

    process.env.HUB_SESSION_COOKIE_SECURE = "0";
    expect(
      hubSessionCookieOptions(
        new Request("https://client.example.com/api/auth/login")
      ).secure
    ).toBe(false);
  });
});
