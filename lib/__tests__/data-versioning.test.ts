import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "fs/promises";
import { existsSync } from "fs";
import path from "path";
import os from "os";

// We need to mock process.cwd() to point to a temp directory
// so versioned files go to a temp location instead of the real data dir
let tempDir: string;
let mockInvalidateHubSectionsCache: ReturnType<typeof import("vitest")["vi"]["fn"]>;

// Import after mock is set up
let data: typeof import("../data");

describe("data versioning", () => {
  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "innate-versioning-"));

    // Reset module registry and mock cwd
    const { vi } = await import("vitest");
    vi.resetModules();
    vi.spyOn(process, "cwd").mockReturnValue(tempDir);
    mockInvalidateHubSectionsCache = vi.fn();
    vi.doMock("../hub-data", () => ({
      invalidateHubSectionsCache: mockInvalidateHubSectionsCache,
    }));

    // Create the directory structure
    const { mkdir, writeFile } = await import("fs/promises");
    await mkdir(path.join(tempDir, "data", "cache", "home"), { recursive: true });
    await mkdir(path.join(tempDir, "data", "seed"), { recursive: true });

    // Write a fake seed file
    await writeFile(
      path.join(tempDir, "data", "seed", "test-seed.json"),
      JSON.stringify({ title: "Seed Data" }),
      "utf-8"
    );

    // Import fresh module
    data = await import("../data");
  });

  afterEach(async () => {
    const { vi } = await import("vitest");
    vi.restoreAllMocks();
    await rm(tempDir, { recursive: true, force: true });
  });

  describe("getActiveVersion", () => {
    it("returns 'seed' when no active.txt exists", async () => {
      const version = await data.getActiveVersion("home", "test-slug");
      expect(version).toBe("seed");
    });

    it("recovers the latest deep-dive version when active.txt is missing", async () => {
      const dir = data.getVersionDir("home", "recovered-slug");
      const { mkdir } = await import("fs/promises");
      await mkdir(dir, { recursive: true });
      await writeFile(
        path.join(dir, "v1.json"),
        JSON.stringify({
          data: { title: "V1" },
          generatedAt: "2026-06-01T00:00:00.000Z",
          promptHash: "h1",
          model: "test",
        }),
        "utf-8"
      );
      await writeFile(
        path.join(dir, "v3.json"),
        JSON.stringify({
          data: { title: "V3" },
          generatedAt: "2026-06-03T00:00:00.000Z",
          promptHash: "h3",
          model: "test",
        }),
        "utf-8"
      );

      const version = await data.getActiveVersion("home", "recovered-slug");
      expect(version).toBe("v3");
    });

    it("returns the stored version after setActiveVersion", async () => {
      await data.setActiveVersion("home", "test-slug", "v1");
      const version = await data.getActiveVersion("home", "test-slug");
      expect(version).toBe("v1");
    });
  });

  describe("setActiveVersion", () => {
    it("creates version directory if it does not exist", async () => {
      const dir = data.getVersionDir("home", "new-slug");
      expect(existsSync(dir)).toBe(false);

      await data.setActiveVersion("home", "new-slug", "seed");

      expect(existsSync(dir)).toBe(true);
    });

    it("writes version string to active.txt", async () => {
      await data.setActiveVersion("home", "test-slug", "v3");
      const activePath = path.join(data.getVersionDir("home", "test-slug"), "active.txt");
      const content = await readFile(activePath, "utf-8");
      expect(content).toBe("v3");
    });

    it("invalidates the related hub cache for home deep dives", async () => {
      await data.setActiveVersion("home", "test-slug", "v3");
      expect(mockInvalidateHubSectionsCache).toHaveBeenCalledWith("home");
    });

    it("invalidates the related hub cache for beauty deep dives", async () => {
      await data.setActiveVersion("beauty", "test-slug", "v2");
      expect(mockInvalidateHubSectionsCache).toHaveBeenCalledWith("beauty");
    });
  });

  describe("setCachedResult", () => {
    it("saves v1 on first generation", async () => {
      const version = await data.setCachedResult(
        "home", "test-slug", { title: "Generated V1" }, "abc123", "gpt-4o"
      );
      expect(version).toBe("v1");
    });

    it("increments version number on subsequent generations", async () => {
      await data.setCachedResult("home", "test-slug", { title: "V1" }, "abc", "gpt-4o");
      const v2 = await data.setCachedResult("home", "test-slug", { title: "V2" }, "def", "gpt-4o");
      expect(v2).toBe("v2");

      const v3 = await data.setCachedResult("home", "test-slug", { title: "V3" }, "ghi", "gpt-4o");
      expect(v3).toBe("v3");
    });

    it("sets the new version as active", async () => {
      await data.setCachedResult("home", "test-slug", { title: "V1" }, "abc", "gpt-4o");
      const active = await data.getActiveVersion("home", "test-slug");
      expect(active).toBe("v1");
    });

    it("writes version file with CachedResult structure", async () => {
      await data.setCachedResult("home", "test-slug", { title: "Test" }, "hash123", "gpt-4o");
      const filePath = path.join(data.getVersionDir("home", "test-slug"), "v1.json");
      const content = JSON.parse(await readFile(filePath, "utf-8"));
      expect(content.data).toEqual({ title: "Test" });
      expect(content.promptHash).toBe("hash123");
      expect(content.model).toBe("gpt-4o");
      expect(content.generatedAt).toBeDefined();
    });
  });

  describe("getCachedResult", () => {
    it("returns null when active is seed", async () => {
      const result = await data.getCachedResult("home", "test-slug");
      expect(result).toBeNull();
    });

    it("returns cached data for active version", async () => {
      await data.setCachedResult("home", "test-slug", { title: "Cached" }, "abc", "gpt-4o");
      const result = await data.getCachedResult<{ title: string }>("home", "test-slug");
      expect(result).not.toBeNull();
      expect(result!.data.title).toBe("Cached");
    });

    it("returns cached data from the latest deep-dive version when active.txt is missing", async () => {
      const dir = data.getVersionDir("home", "restored-slug");
      const { mkdir } = await import("fs/promises");
      await mkdir(dir, { recursive: true });
      await writeFile(
        path.join(dir, "v2.json"),
        JSON.stringify({
          data: { title: "Restored" },
          generatedAt: "2026-06-02T00:00:00.000Z",
          promptHash: "h2",
          model: "test",
        }),
        "utf-8"
      );

      const result = await data.getCachedResult<{ title: string }>(
        "home",
        "restored-slug"
      );
      expect(result).not.toBeNull();
      expect(result!.data.title).toBe("Restored");
    });

    it("falls back to the latest deep-dive version when active.txt is stale", async () => {
      await data.setActiveVersion("home", "stale-slug", "v99");
      const dir = data.getVersionDir("home", "stale-slug");
      await writeFile(
        path.join(dir, "v4.json"),
        JSON.stringify({
          data: { title: "Recovered latest" },
          generatedAt: "2026-06-04T00:00:00.000Z",
          promptHash: "h4",
          model: "test",
        }),
        "utf-8"
      );

      const result = await data.getCachedResult<{ title: string }>(
        "home",
        "stale-slug"
      );
      expect(result).not.toBeNull();
      expect(result!.data.title).toBe("Recovered latest");
    });

    it("returns null when active version file is missing", async () => {
      await data.setActiveVersion("home", "test-slug", "v99");
      const result = await data.getCachedResult("home", "test-slug");
      expect(result).toBeNull();
    });
  });

  describe("listVersions", () => {
    it("returns empty list when no versions exist", async () => {
      const result = await data.listVersions("home", "test-slug");
      expect(result.versions).toEqual([]);
      expect(result.active).toBe("seed");
    });

    it("lists all generated versions in order", async () => {
      await data.setCachedResult("home", "test-slug", { a: 1 }, "h1", "gpt-4o");
      await data.setCachedResult("home", "test-slug", { a: 2 }, "h2", "gpt-4o");
      await data.setCachedResult("home", "test-slug", { a: 3 }, "h3", "gpt-4o");

      const result = await data.listVersions("home", "test-slug");
      expect(result.versions).toHaveLength(3);
      expect(result.versions[0].version).toBe("v1");
      expect(result.versions[1].version).toBe("v2");
      expect(result.versions[2].version).toBe("v3");
      expect(result.active).toBe("v3");
    });

    it("includes metadata for each version", async () => {
      await data.setCachedResult("home", "test-slug", { a: 1 }, "prompthash1", "gpt-4o");

      const result = await data.listVersions("home", "test-slug");
      expect(result.versions[0].promptHash).toBe("prompthash1");
      expect(result.versions[0].model).toBe("gpt-4o");
      expect(result.versions[0].generatedAt).toBeDefined();
    });
  });

  describe("getDeepDiveData", () => {
    it("returns seed data when active is seed", async () => {
      const result = await data.getDeepDiveData<{ title: string }>(
        "home", "test-slug", "test-seed.json"
      );
      expect(result).not.toBeNull();
      expect(result!.source).toBe("seed");
      expect(result!.version).toBe("seed");
      expect(result!.data.title).toBe("Seed Data");
    });

    it("returns cached data when a version is active", async () => {
      await data.setCachedResult("home", "test-slug", { title: "Generated" }, "abc", "gpt-4o");

      const result = await data.getDeepDiveData<{ title: string }>(
        "home", "test-slug", "test-seed.json"
      );
      expect(result).not.toBeNull();
      expect(result!.source).toBe("cache");
      expect(result!.version).toBe("v1");
      expect(result!.data.title).toBe("Generated");
    });

    it("falls back to seed when active version file is missing", async () => {
      await data.setActiveVersion("home", "test-slug", "v99");

      const result = await data.getDeepDiveData<{ title: string }>(
        "home", "test-slug", "test-seed.json"
      );
      expect(result).not.toBeNull();
      expect(result!.source).toBe("seed");
      expect(result!.version).toBe("seed");
    });

    it("can switch between seed and generated versions", async () => {
      // Generate v1
      await data.setCachedResult("home", "test-slug", { title: "V1" }, "abc", "gpt-4o");
      let result = await data.getDeepDiveData<{ title: string }>("home", "test-slug", "test-seed.json");
      expect(result!.data.title).toBe("V1");

      // Restore to seed
      await data.setActiveVersion("home", "test-slug", "seed");
      result = await data.getDeepDiveData<{ title: string }>("home", "test-slug", "test-seed.json");
      expect(result!.data.title).toBe("Seed Data");
      expect(result!.source).toBe("seed");

      // Switch back to v1
      await data.setActiveVersion("home", "test-slug", "v1");
      result = await data.getDeepDiveData<{ title: string }>("home", "test-slug", "test-seed.json");
      expect(result!.data.title).toBe("V1");
      expect(result!.source).toBe("cache");
    });
  });

  describe("replaceImageUrls", () => {
    it("performs structural replacement on same-length arrays", () => {
      const generated = {
        items: [
          { name: "A", image: "https://placeholder.co/300x200" },
          { name: "B", image: "https://placeholder.co/400x300" },
        ],
      };
      const seed = {
        items: [
          { name: "A", image: "https://real-cdn.com/photo1.jpg" },
          { name: "B", image: "https://real-cdn.com/photo2.jpg" },
        ],
      };

      const result = data.replaceImageUrls(generated, seed) as typeof generated;
      expect(result.items[0].image).toBe("https://real-cdn.com/photo1.jpg");
      expect(result.items[1].image).toBe("https://real-cdn.com/photo2.jpg");
    });

    it("sweep catches leftovers when generated array is longer than seed", () => {
      const generated = {
        items: [
          { image: "https://placeholder.co/1" },
          { image: "https://placeholder.co/2" },
          { image: "https://placeholder.co/3" },
        ],
      };
      const seed = {
        items: [
          { image: "https://real-cdn.com/a.jpg" },
        ],
      };

      const result = data.replaceImageUrls(generated, seed) as typeof generated;
      // First item replaced structurally
      expect(result.items[0].image).toBe("https://real-cdn.com/a.jpg");
      // Remaining items replaced by sweep using the seed pool (only one URL, round-robin)
      expect(result.items[1].image).toBe("https://real-cdn.com/a.jpg");
      expect(result.items[2].image).toBe("https://real-cdn.com/a.jpg");
    });

    it("round-robin wraps correctly when more placeholders than seed URLs", () => {
      const generated = {
        a: "https://placeholder.co/1",
        b: "https://placeholder.co/2",
        c: "https://placeholder.co/3",
        d: "https://placeholder.co/4",
        e: "https://placeholder.co/5",
      };
      const seed = {
        a: "https://cdn.com/x.jpg",
        b: "https://cdn.com/y.jpg",
      };

      const result = data.replaceImageUrls(generated, seed) as Record<string, string>;
      // Structural pass replaces a and b
      expect(result.a).toBe("https://cdn.com/x.jpg");
      expect(result.b).toBe("https://cdn.com/y.jpg");
      // Sweep replaces c, d, e with round-robin from pool [x.jpg, y.jpg]
      expect(result.c).toBe("https://cdn.com/x.jpg");
      expect(result.d).toBe("https://cdn.com/y.jpg");
      expect(result.e).toBe("https://cdn.com/x.jpg");
    });

    it("returns data unchanged when zero placeholders exist", () => {
      const generated = {
        title: "Hello",
        image: "https://real-site.com/photo.jpg",
        count: 42,
      };
      const seed = {
        title: "World",
        image: "https://other-site.com/img.png",
        count: 10,
      };

      const result = data.replaceImageUrls(generated, seed);
      expect(result).toEqual({
        title: "Hello",
        image: "https://real-site.com/photo.jpg",
        count: 42,
      });
    });
  });

  describe("collectImageUrls", () => {
    it("collects URLs with :// that are not placeholder.co", () => {
      const input = {
        hero: "https://cdn.example.com/hero.jpg",
        thumb: "https://images.unsplash.com/photo.jpg",
        text: "no url here",
      };

      const urls = data.collectImageUrls(input);
      expect(urls).toContain("https://cdn.example.com/hero.jpg");
      expect(urls).toContain("https://images.unsplash.com/photo.jpg");
      expect(urls).toHaveLength(2);
    });

    it("skips placeholder.co URLs", () => {
      const input = {
        real: "https://cdn.example.com/real.jpg",
        fake: "https://placeholder.co/300x200",
        alsoFake: "https://via.placeholder.co/600",
      };

      const urls = data.collectImageUrls(input);
      expect(urls).toEqual(["https://cdn.example.com/real.jpg"]);
    });

    it("works with nested objects and arrays", () => {
      const input = {
        sections: [
          {
            cards: [
              { image: "https://cdn.com/a.jpg", label: "Card A" },
              { image: "https://cdn.com/b.jpg", label: "Card B" },
            ],
          },
          {
            nested: {
              deep: {
                url: "https://cdn.com/c.jpg",
              },
            },
          },
        ],
        topLevel: "https://cdn.com/d.jpg",
      };

      const urls = data.collectImageUrls(input);
      expect(urls).toHaveLength(4);
      expect(urls).toContain("https://cdn.com/a.jpg");
      expect(urls).toContain("https://cdn.com/b.jpg");
      expect(urls).toContain("https://cdn.com/c.jpg");
      expect(urls).toContain("https://cdn.com/d.jpg");
    });
  });

  describe("sweepPlaceholderUrls", () => {
    it("replaces placeholder.co strings with pool URLs", () => {
      const input = {
        a: "https://placeholder.co/100",
        b: "https://placeholder.co/200",
        c: "keep this",
      };
      const pool = ["https://cdn.com/x.jpg", "https://cdn.com/y.jpg"];

      const result = data.sweepPlaceholderUrls(input, pool) as Record<string, string>;
      expect(result.a).toBe("https://cdn.com/x.jpg");
      expect(result.b).toBe("https://cdn.com/y.jpg");
      expect(result.c).toBe("keep this");
    });

    it("round-robin wraps when pool is smaller than placeholder count", () => {
      const input = [
        "https://placeholder.co/1",
        "https://placeholder.co/2",
        "https://placeholder.co/3",
        "https://placeholder.co/4",
        "https://placeholder.co/5",
      ];
      const pool = ["https://cdn.com/a.jpg", "https://cdn.com/b.jpg"];

      const result = data.sweepPlaceholderUrls(input, pool) as string[];
      expect(result[0]).toBe("https://cdn.com/a.jpg");
      expect(result[1]).toBe("https://cdn.com/b.jpg");
      expect(result[2]).toBe("https://cdn.com/a.jpg");
      expect(result[3]).toBe("https://cdn.com/b.jpg");
      expect(result[4]).toBe("https://cdn.com/a.jpg");
    });

    it("returns data unchanged when no placeholders exist", () => {
      const input = {
        title: "Hello",
        image: "https://real-site.com/photo.jpg",
        nested: { value: 42 },
      };
      const pool = ["https://cdn.com/unused.jpg"];

      const result = data.sweepPlaceholderUrls(input, pool);
      expect(result).toEqual(input);
    });
  });

  describe("deleteVersion", () => {
    it("deletes the specified version file", async () => {
      await data.setCachedResult("home", "test-slug", { title: "V1" }, "abc", "gpt-4o");
      const versionDir = data.getVersionDir("home", "test-slug");
      const versionFile = path.join(versionDir, "v1.json");
      expect(existsSync(versionFile)).toBe(true);

      await data.deleteVersion("home", "test-slug", "v1");
      expect(existsSync(versionFile)).toBe(false);
    });

    it("resets active to seed if the deleted version was active", async () => {
      await data.setCachedResult("home", "test-slug", { title: "V1" }, "abc", "gpt-4o");
      const active = await data.getActiveVersion("home", "test-slug");
      expect(active).toBe("v1");

      await data.deleteVersion("home", "test-slug", "v1");
      const afterDelete = await data.getActiveVersion("home", "test-slug");
      expect(afterDelete).toBe("seed");
    });

    it("keeps active unchanged if a different version was deleted", async () => {
      await data.setCachedResult("home", "test-slug", { title: "V1" }, "abc", "gpt-4o");
      await data.setCachedResult("home", "test-slug", { title: "V2" }, "def", "gpt-4o");
      // Active is now v2
      const active = await data.getActiveVersion("home", "test-slug");
      expect(active).toBe("v2");

      // Delete v1 (not the active version)
      await data.deleteVersion("home", "test-slug", "v1");
      const afterDelete = await data.getActiveVersion("home", "test-slug");
      expect(afterDelete).toBe("v2");
    });
  });

  describe("deleteAllVersions", () => {
    it("removes entire version directory", async () => {
      await data.setCachedResult("home", "test-slug", { title: "V1" }, "abc", "gpt-4o");
      await data.setCachedResult("home", "test-slug", { title: "V2" }, "def", "gpt-4o");
      const versionDir = data.getVersionDir("home", "test-slug");
      expect(existsSync(versionDir)).toBe(true);

      await data.deleteAllVersions("home", "test-slug");
      expect(existsSync(path.join(versionDir, "v1.json"))).toBe(false);
      expect(existsSync(path.join(versionDir, "v2.json"))).toBe(false);
    });

    it("does not throw when directory does not exist", async () => {
      // No versions created, directory does not exist
      const versionDir = data.getVersionDir("home", "nonexistent-slug");
      expect(existsSync(versionDir)).toBe(false);

      // Should not throw
      await expect(
        data.deleteAllVersions("home", "nonexistent-slug")
      ).resolves.toBeUndefined();
    });
  });
});
