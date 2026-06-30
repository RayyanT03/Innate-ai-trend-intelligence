import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildTrendUploadKey,
  getLocalUploadFilePath,
  uploadTrendObject,
} from "@/lib/object-storage";

afterEach(() => {
  delete process.env.HUB_UPLOAD_STORAGE;
  delete process.env.HUB_UPLOAD_LOCAL_DIR;
  delete process.env.HUB_UPLOAD_LOCAL_PUBLIC_BASE_PATH;
  delete process.env.HUB_UPLOAD_ENDPOINT;
  delete process.env.HUB_UPLOAD_BUCKET;
  delete process.env.HUB_UPLOAD_ACCESS_KEY_ID;
  delete process.env.HUB_UPLOAD_SECRET_ACCESS_KEY;
  delete process.env.HUB_UPLOAD_PUBLIC_BASE_URL;
});

describe("trend upload storage", () => {
  it("builds scoped upload keys for user/card images", () => {
    const key = buildTrendUploadKey({
      userId: "user 1",
      hub: "home",
      sectionId: "colour-aesthetics",
      cardId: "card/1",
      filename: "photo.webp",
    });

    expect(key).toMatch(
      /^trend-images\/user-1\/home\/colour-aesthetics\/card-1\/.+\.webp$/
    );
  });

  it("writes uploads to local disk by default", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "trend-upload-"));
    try {
      process.env.HUB_UPLOAD_LOCAL_DIR = tempDir;
      const uploaded = await uploadTrendObject({
        key: "trend-images/user-1/home/section/card/photo.jpg",
        body: Buffer.from([0xff, 0xd8, 0xff]),
        contentType: "image/jpeg",
      });

      expect(uploaded).toMatchObject({
        key: "trend-images/user-1/home/section/card/photo.jpg",
        publicUrl: "/uploads/trend-images/user-1/home/section/card/photo.jpg",
        storage: "local",
      });
      await expect(readFile(getLocalUploadFilePath(uploaded.key))).resolves.toEqual(
        Buffer.from([0xff, 0xd8, 0xff])
      );
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("prevents local upload keys from escaping the upload directory", () => {
    expect(() => getLocalUploadFilePath("../secret.jpg")).toThrow("Invalid upload key");
  });

  it("fails clearly when object storage mode is selected without config", async () => {
    process.env.HUB_UPLOAD_STORAGE = "object";
    await expect(
      uploadTrendObject({
        key: "trend-images/test.jpg",
        body: Buffer.from([0xff, 0xd8, 0xff]),
        contentType: "image/jpeg",
      })
    ).rejects.toThrow("Hub upload storage is not configured");
  });
});
