import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET } from "./route";
import { uploadTrendObject } from "@/lib/object-storage";

let tempDir = "";

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), "local-upload-route-"));
  process.env.HUB_UPLOAD_LOCAL_DIR = tempDir;
});

afterEach(async () => {
  delete process.env.HUB_UPLOAD_LOCAL_DIR;
  await rm(tempDir, { recursive: true, force: true });
});

describe("local upload route", () => {
  it("serves locally uploaded images", async () => {
    await uploadTrendObject({
      key: "trend-images/user-1/home/section/card/photo.png",
      body: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      contentType: "image/png",
    });

    const response = await GET(new Request("http://example.com/uploads/test"), {
      params: Promise.resolve({
        path: ["trend-images", "user-1", "home", "section", "card", "photo.png"],
      }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47])
    );
  });

  it("rejects path traversal", async () => {
    const response = await GET(new Request("http://example.com/uploads/test"), {
      params: Promise.resolve({ path: ["..", "secret.png"] }),
    });

    expect(response.status).toBe(400);
  });

  it("redirects missing trend-card uploads to a curated fallback image", async () => {
    const response = await GET(new Request("http://example.com/uploads/test"), {
      params: Promise.resolve({
        path: [
          "trend-images",
          "user-1",
          "beauty",
          "sustained-themes",
          "card-1",
          "missing.png",
        ],
      }),
    });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toMatch(
      /^\/images\/defaults\/innate-beauty-fallback-0\d\.jpg$/
    );
  });
});
