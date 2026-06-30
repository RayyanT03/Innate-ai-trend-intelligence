import { describe, it, expect, afterEach } from "vitest";
import { existsSync } from "fs";
import { mkdir, rm, readFile, writeFile } from "fs/promises";
import path from "path";
import {
  getSectionData,
  getSectionActiveVersion,
  getCardPoolSignature,
  setSectionData,
  listSectionVersions,
  setSectionActiveVersion,
  assembleDashboardData,
} from "../data";
import type { HomeTrendSection, HomeData } from "@/types/home";

const TEST_SECTION_ID = "__test_section__";
const SECTION_DIR = path.join(
  process.cwd(),
  "data",
  "cache",
  "home-overview",
  "sections",
  TEST_SECTION_ID
);

function makeMockSection(id: string, title: string): HomeTrendSection {
  return {
    id,
    title,
    subtitle: "Test subtitle",
    variant: "default",
    trends: Array.from({ length: 6 }, (_, i) => ({
      title: `Trend ${i + 1}`,
      description: `Description ${i + 1}`,
      source: "WGSN",
      imageUrl: "https://placeholder.co/600x400",
      imageAlt: `Alt ${i + 1}`,
      slug: `trend-${i + 1}`,
    })),
  };
}

describe("Section Cache", () => {
  afterEach(async () => {
    // Clean up test section directory
    if (existsSync(SECTION_DIR)) {
      await rm(SECTION_DIR, { recursive: true, force: true });
    }
  });

  describe("getSectionData", () => {
    it("returns null when no section cache exists", async () => {
      const result = await getSectionData(TEST_SECTION_ID);
      expect(result).toBeNull();
    });

    it("returns cached data after setSectionData", async () => {
      const section = makeMockSection(TEST_SECTION_ID, "Test Section");
      await setSectionData(TEST_SECTION_ID, section, "hash123", "gpt-4o");

      const result = await getSectionData<HomeTrendSection>(TEST_SECTION_ID);
      expect(result).not.toBeNull();
      expect(result!.data.title).toBe("Test Section");
      expect(result!.data.trends).toHaveLength(6);
      expect(result!.model).toBe("gpt-4o");
      expect(result!.promptHash).toBe("hash123");
    });
  });

  describe("getSectionActiveVersion", () => {
    it("returns seed when no section cache exists", async () => {
      const active = await getSectionActiveVersion(TEST_SECTION_ID);
      expect(active).toBe("seed");
    });

    it("returns active version after writes", async () => {
      const section = makeMockSection(TEST_SECTION_ID, "V1");
      await setSectionData(TEST_SECTION_ID, section, "hash1", "gpt-4o");

      const active = await getSectionActiveVersion(TEST_SECTION_ID);
      expect(active).toBe("v1");
    });
  });

  describe("setSectionData", () => {
    it("creates v1 for first write", async () => {
      const section = makeMockSection(TEST_SECTION_ID, "V1");
      const version = await setSectionData(TEST_SECTION_ID, section, "h1", "gpt-4o");
      expect(version).toBe("v1");
    });

    it("increments version on subsequent writes", async () => {
      const s1 = makeMockSection(TEST_SECTION_ID, "V1");
      const s2 = makeMockSection(TEST_SECTION_ID, "V2");

      const v1 = await setSectionData(TEST_SECTION_ID, s1, "h1", "gpt-4o");
      const v2 = await setSectionData(TEST_SECTION_ID, s2, "h2", "gpt-4o");

      expect(v1).toBe("v1");
      expect(v2).toBe("v2");

      // Active should be v2
      const activePath = path.join(SECTION_DIR, "active.txt");
      const active = (await readFile(activePath, "utf-8")).trim();
      expect(active).toBe("v2");
    });
  });

  describe("listSectionVersions", () => {
    it("returns empty list when no versions exist", async () => {
      const { versions, active } = await listSectionVersions(TEST_SECTION_ID);
      expect(versions).toHaveLength(0);
      expect(active).toBe("seed");
    });

    it("lists all versions with correct metadata", async () => {
      const s1 = makeMockSection(TEST_SECTION_ID, "V1");
      const s2 = makeMockSection(TEST_SECTION_ID, "V2");

      await setSectionData(TEST_SECTION_ID, s1, "hash1", "gpt-4o");
      await setSectionData(TEST_SECTION_ID, s2, "hash2", "gpt-4.1");

      const { versions, active } = await listSectionVersions(TEST_SECTION_ID);
      expect(versions).toHaveLength(2);
      expect(versions[0].version).toBe("v1");
      expect(versions[0].promptHash).toBe("hash1");
      expect(versions[1].version).toBe("v2");
      expect(versions[1].model).toBe("gpt-4.1");
      expect(active).toBe("v2");
    });
  });

  describe("setSectionActiveVersion", () => {
    it("switches active version", async () => {
      const s1 = makeMockSection(TEST_SECTION_ID, "V1");
      const s2 = makeMockSection(TEST_SECTION_ID, "V2");

      await setSectionData(TEST_SECTION_ID, s1, "h1", "gpt-4o");
      await setSectionData(TEST_SECTION_ID, s2, "h2", "gpt-4o");

      // Switch back to v1
      await setSectionActiveVersion(TEST_SECTION_ID, "v1");

      const result = await getSectionData<HomeTrendSection>(TEST_SECTION_ID);
      expect(result!.data.title).toBe("V1");
    });
  });

  describe("getCardPoolSignature", () => {
    it("changes when same-size card-pool content changes", async () => {
      const poolPath = path.join(SECTION_DIR, "card-pool.json");
      await mkdir(SECTION_DIR, { recursive: true });
      await writeFile(poolPath, `{"imageUrl":"a"}`, "utf-8");
      const first = await getCardPoolSignature(TEST_SECTION_ID);

      await writeFile(poolPath, `{"imageUrl":"b"}`, "utf-8");
      const second = await getCardPoolSignature(TEST_SECTION_ID);

      expect(second).not.toBe(first);
    });
  });

  describe("assembleDashboardData", () => {
    it("returns base data when no section overrides exist", async () => {
      const base: HomeData = [
        makeMockSection("__test_sustained__", "Sustained Base"),
        makeMockSection("__test_emerging__", "Emerging Base"),
        makeMockSection("__test_point__", "Point Base"),
        makeMockSection("__test_mindset__", "Mindset Base"),
        makeMockSection("__test_retailer__", "Retailer Base"),
      ];

      const result = await assembleDashboardData(base);
      expect(result).toHaveLength(5);
      expect(result[0].title).toBe("Sustained Base");
    });
  });
});
