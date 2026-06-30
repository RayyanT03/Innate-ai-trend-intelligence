// @vitest-environment node

import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST } from "./route";
import { closeHubStateDb } from "@/lib/hub-state/db";
import {
  createHubSession,
  createHubUser,
  HUB_SESSION_COOKIE,
} from "@/lib/hub-state/auth";
import { getLocalUploadFilePath } from "@/lib/object-storage";

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

let tempDir = "";

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), "dd-photo-route-"));
  process.env.HUB_STATE_DB_PATH = path.join(tempDir, "hub-state.sqlite");
  process.env.HUB_UPLOAD_LOCAL_DIR = path.join(tempDir, "uploads");
});

afterEach(async () => {
  closeHubStateDb();
  delete process.env.HUB_STATE_DB_PATH;
  delete process.env.HUB_UPLOAD_LOCAL_DIR;
  await rm(tempDir, { recursive: true, force: true });
});

async function authedHeaders() {
  const user = await createHubUser({
    email: "photo@example.com",
    password: "secret",
    role: "admin",
  });
  const session = createHubSession(user.id);
  return {
    cookie: `${HUB_SESSION_COOKIE}=${encodeURIComponent(session.token)}`,
  };
}

function post(headers: Record<string, string>, body: FormData) {
  return POST(
    new Request("http://example.com/api/uploads/deep-dive-photo", {
      method: "POST",
      headers,
      body,
    })
  );
}

describe("deep-dive photo upload route", () => {
  it("requires a signed-in hub user", async () => {
    const response = await POST(
      new Request("http://example.com/api/uploads/deep-dive-photo", {
        method: "POST",
        body: new FormData(),
      })
    );
    expect(response.status).toBe(401);
  });

  it("stores a valid PNG on local disk and returns a first-party URL", async () => {
    const headers = await authedHeaders();
    const form = new FormData();
    form.set("category", "home");
    form.set("slug", "biophilic-design");
    form.set("file", new Blob([PNG_BYTES], { type: "image/png" }), "shot.png");

    const response = await post(headers, form);
    const data = (await response.json()) as {
      photo?: { id?: string; imageUrl?: string; uploadedAt?: string };
    };

    expect(response.status, JSON.stringify(data)).toBe(200);
    expect(data.photo?.imageUrl).toMatch(
      /^\/uploads\/deep-dive-photos\/.+\/home\/biophilic-design\/.+\.png$/
    );
    expect(data.photo?.id).toBeTruthy();
    const key = data.photo!.imageUrl!.replace(/^\/uploads\//, "");
    await expect(readFile(getLocalUploadFilePath(key))).resolves.toEqual(
      Buffer.from(PNG_BYTES)
    );
  });

  it("rejects an invalid category", async () => {
    const headers = await authedHeaders();
    const form = new FormData();
    form.set("category", "fashion");
    form.set("slug", "biophilic-design");
    form.set("file", new Blob([PNG_BYTES], { type: "image/png" }), "shot.png");
    const response = await post(headers, form);
    expect(response.status).toBe(400);
  });

  it("rejects bytes that do not match the declared type", async () => {
    const headers = await authedHeaders();
    const form = new FormData();
    form.set("category", "home");
    form.set("slug", "biophilic-design");
    // Declared PNG but bytes are not a PNG signature.
    form.set(
      "file",
      new Blob([new Uint8Array([0x00, 0x01, 0x02, 0x03])], {
        type: "image/png",
      }),
      "fake.png"
    );
    const response = await post(headers, form);
    expect(response.status).toBe(400);
  });

  it("rejects a missing file", async () => {
    const headers = await authedHeaders();
    const form = new FormData();
    form.set("category", "home");
    form.set("slug", "biophilic-design");
    const response = await post(headers, form);
    expect(response.status).toBe(400);
  });
});
