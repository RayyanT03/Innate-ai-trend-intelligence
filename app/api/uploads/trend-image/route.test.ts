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

let tempDir = "";

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), "trend-upload-route-"));
  process.env.HUB_STATE_DB_PATH = path.join(tempDir, "hub-state.sqlite");
  process.env.HUB_UPLOAD_LOCAL_DIR = path.join(tempDir, "uploads");
});

afterEach(async () => {
  closeHubStateDb();
  delete process.env.HUB_STATE_DB_PATH;
  delete process.env.HUB_UPLOAD_LOCAL_DIR;
  await rm(tempDir, { recursive: true, force: true });
});

describe("trend image upload route", () => {
  it("requires a signed-in hub user", async () => {
    const response = await POST(
      new Request("http://example.com/api/uploads/trend-image", {
        method: "POST",
        body: new FormData(),
      })
    );

    expect(response.status).toBe(401);
  });

  it("stores a valid uploaded image on local disk by default", async () => {
    const user = await createHubUser({
      email: "upload@example.com",
      password: "secret",
      role: "admin",
    });
    const session = createHubSession(user.id);
    const form = new FormData();
    form.set("hub", "home");
    form.set("sectionId", "colour-aesthetics");
    form.set("cardId", "card-1");
    form.set(
      "file",
      new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0x00])], {
        type: "image/jpeg",
      }),
      "photo.jpg"
    );

    const response = await POST(
      new Request("http://example.com/api/uploads/trend-image", {
        method: "POST",
        headers: {
          cookie: `${HUB_SESSION_COOKIE}=${encodeURIComponent(session.token)}`,
        },
        body: form,
      })
    );
    const data = (await response.json()) as {
      imageUrl?: string;
      image?: { provider?: string };
    };

    expect(response.status, JSON.stringify(data)).toBe(200);
    expect(data.imageUrl).toMatch(
      /^\/uploads\/trend-images\/.+\/home\/colour-aesthetics\/card-1\/.+\.jpg$/
    );
    expect(data.image?.provider).toBe("manual-upload");
    const key = data.imageUrl!.replace(/^\/uploads\//, "");
    await expect(readFile(getLocalUploadFilePath(key))).resolves.toEqual(
      Buffer.from([0xff, 0xd8, 0xff, 0x00])
    );
  });
});
