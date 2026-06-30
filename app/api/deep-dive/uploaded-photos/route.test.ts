// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// These are populated in beforeEach AFTER process.cwd() is mocked so that
// lib/data resolves its cache dir inside the temp directory.
let route: typeof import("./route");
let data: typeof import("@/lib/data");
let auth: typeof import("@/lib/hub-state/auth");
let dbMod: typeof import("@/lib/hub-state/db");

let tempDir = "";

const SLUG = "test-trend";
const BASE_DEEP_DIVE = {
  slug: SLUG,
  category: "home",
  title: "Test Trend",
  marketDynamics: {
    timestamp: "2025-01-01",
    metrics: [{ label: "Growth", value: "10%", citationUrls: ["https://stale.example/x"] }],
  },
};

async function seedCachedDeepDive() {
  await data.setCachedResult("home", SLUG, structuredClone(BASE_DEEP_DIVE), "seed-hash", "seed");
}

async function authCookie(email = "photos@example.com") {
  const user = await auth.createHubUser({
    email,
    password: "secret",
    role: email.includes("admin") ? "admin" : "member",
  });
  const session = auth.createHubSession(user.id);
  return `${auth.HUB_SESSION_COOKIE}=${encodeURIComponent(session.token)}`;
}

function post(cookie: string | null, body: unknown) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (cookie) headers.cookie = cookie;
  return route.POST(
    new Request("http://example.com/api/deep-dive/uploaded-photos", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    })
  );
}

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), "uploaded-photos-route-"));
  process.env.HUB_STATE_DB_PATH = path.join(tempDir, "hub-state.sqlite");

  vi.resetModules();
  vi.spyOn(process, "cwd").mockReturnValue(tempDir);
  await mkdir(path.join(tempDir, "data", "cache", "home"), { recursive: true });

  data = await import("@/lib/data");
  auth = await import("@/lib/hub-state/auth");
  dbMod = await import("@/lib/hub-state/db");
  route = await import("./route");
});

afterEach(async () => {
  dbMod.closeHubStateDb();
  vi.restoreAllMocks();
  delete process.env.HUB_STATE_DB_PATH;
  await rm(tempDir, { recursive: true, force: true });
});

describe("uploaded-photos route", () => {
  it("requires a signed-in hub user", async () => {
    const response = await post(null, {
      category: "home",
      slug: SLUG,
      action: "add",
    });
    expect(response.status).toBe(401);
  });

  it("adds a photo and leaves other sections untouched (no source-quality gate)", async () => {
    await seedCachedDeepDive();
    const cookie = await authCookie();

    const response = await post(cookie, {
      category: "home",
      slug: SLUG,
      action: "add",
      photo: {
        id: "p1",
        imageUrl: "/uploads/deep-dive-photos/u/home/test-trend/a.png",
        uploadedAt: new Date().toISOString(),
      },
    });
    const body = (await response.json()) as {
      success?: boolean;
      uploadedPhotos?: { photos: Array<{ id: string }> };
    };

    expect(response.status, JSON.stringify(body)).toBe(200);
    expect(body.uploadedPhotos?.photos).toHaveLength(1);

    // Gate-bypass proof: a stale citation in marketDynamics survives verbatim.
    const cached = await data.getCachedResult<typeof BASE_DEEP_DIVE>("home", SLUG);
    expect(cached?.data.marketDynamics).toEqual(BASE_DEEP_DIVE.marketDynamics);
    expect(cached?.data.title).toBe("Test Trend");
  });

  it("round-trips add then remove", async () => {
    await seedCachedDeepDive();
    const cookie = await authCookie();
    const photo = {
      id: "p1",
      imageUrl: "/uploads/deep-dive-photos/u/home/test-trend/a.png",
      uploadedAt: new Date().toISOString(),
    };

    await post(cookie, { category: "home", slug: SLUG, action: "add", photo });
    const removeRes = await post(cookie, {
      category: "home",
      slug: SLUG,
      action: "remove",
      photoId: "p1",
    });
    const body = (await removeRes.json()) as {
      uploadedPhotos?: { photos: unknown[] };
    };
    expect(removeRes.status).toBe(200);
    expect(body.uploadedPhotos?.photos).toHaveLength(0);
  });

  it("shares uploaded photos across signed-in team users", async () => {
    await seedCachedDeepDive();
    const userACookie = await authCookie("photos-a@example.com");
    const userBCookie = await authCookie("photos-b@example.com");
    const photo = {
      id: "team-photo",
      imageUrl: "/uploads/deep-dive-photos/u/home/test-trend/team.png",
      uploadedAt: new Date().toISOString(),
    };

    const addRes = await post(userACookie, {
      category: "home",
      slug: SLUG,
      action: "add",
      photo,
    });
    expect(addRes.status).toBe(200);

    const captionRes = await post(userBCookie, {
      category: "home",
      slug: SLUG,
      action: "update-caption",
      photoId: "team-photo",
      caption: "Shared team reference",
    });
    const captionBody = (await captionRes.json()) as {
      uploadedPhotos?: { photos: Array<{ id: string; caption?: string }> };
    };
    expect(captionRes.status, JSON.stringify(captionBody)).toBe(200);
    expect(captionBody.uploadedPhotos?.photos).toEqual([
      expect.objectContaining({
        id: "team-photo",
        caption: "Shared team reference",
      }),
    ]);

    const cachedAfterCaption = await data.getCachedResult<
      typeof BASE_DEEP_DIVE & {
        uploadedPhotos?: { photos: Array<{ id: string; caption?: string }> };
      }
    >("home", SLUG);
    expect(cachedAfterCaption?.data.uploadedPhotos?.photos).toEqual([
      expect.objectContaining({
        id: "team-photo",
        caption: "Shared team reference",
      }),
    ]);

    const removeRes = await post(userBCookie, {
      category: "home",
      slug: SLUG,
      action: "remove",
      photoId: "team-photo",
    });
    const removeBody = (await removeRes.json()) as {
      uploadedPhotos?: { photos: unknown[] };
    };
    expect(removeRes.status, JSON.stringify(removeBody)).toBe(200);
    expect(removeBody.uploadedPhotos?.photos).toHaveLength(0);
  });

  it("rejects a non-first-party imageUrl", async () => {
    await seedCachedDeepDive();
    const cookie = await authCookie();
    const response = await post(cookie, {
      category: "home",
      slug: SLUG,
      action: "add",
      photo: {
        id: "p1",
        imageUrl: "https://evil.example.com/x.jpg",
        uploadedAt: new Date().toISOString(),
      },
    });
    expect(response.status).toBe(400);
  });

  it("rejects a caption over the length limit", async () => {
    await seedCachedDeepDive();
    const cookie = await authCookie();
    const response = await post(cookie, {
      category: "home",
      slug: SLUG,
      action: "update-caption",
      photoId: "p1",
      caption: "x".repeat(281),
    });
    expect(response.status).toBe(400);
  });

  it("returns 409 on an expectedVersion mismatch", async () => {
    await seedCachedDeepDive();
    const cookie = await authCookie();
    const response = await post(cookie, {
      category: "home",
      slug: SLUG,
      action: "add",
      expectedVersion: "v999",
      photo: {
        id: "p1",
        imageUrl: "/uploads/deep-dive-photos/u/home/test-trend/a.png",
        uploadedAt: new Date().toISOString(),
      },
    });
    expect(response.status).toBe(409);
  });
});
