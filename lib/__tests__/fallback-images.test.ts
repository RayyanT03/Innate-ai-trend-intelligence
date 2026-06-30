import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CURATED_FALLBACK_IMAGES,
  getCuratedFallbackImagePool,
  getCuratedFallbackImageUrl,
  getSectionThumbImageUrl,
  type FallbackImageHub,
} from "@/lib/fallback-images";

const HUBS = ["home", "beauty"] as const satisfies readonly FallbackImageHub[];

describe("curated fallback images", () => {
  it("provides 5 distinct, on-disk JPEG photos per hub", () => {
    for (const hub of HUBS) {
      const pool = getCuratedFallbackImagePool(hub);
      expect(pool).toEqual([...CURATED_FALLBACK_IMAGES[hub]]);
      expect(pool).toHaveLength(5);
      expect(new Set(pool).size).toBe(5);

      for (const url of pool) {
        expect(url).toMatch(
          new RegExp(`^/images/defaults/innate-${hub}-fallback-0\\d\\.jpg$`)
        );
        const filePath = path.join(process.cwd(), "public", url);
        expect(existsSync(filePath), `${url} exists`).toBe(true);

        const bytes = readFileSync(filePath);
        expect(bytes.length).toBeGreaterThan(1024);
        // JPEG magic bytes: FF D8 FF
        expect([bytes[0], bytes[1], bytes[2]]).toEqual([0xff, 0xd8, 0xff]);
      }
    }
  });

  it("keeps the home and beauty pools fully disjoint", () => {
    const home = new Set(getCuratedFallbackImagePool("home"));
    const overlap = getCuratedFallbackImagePool("beauty").filter((url) =>
      home.has(url)
    );
    expect(overlap).toEqual([]);
  });

  it("selects deterministically and stays within the matching hub pool", () => {
    for (const hub of HUBS) {
      const pool = getCuratedFallbackImagePool(hub);
      const selected = getCuratedFallbackImageUrl(hub, "same-card");
      // Stable for the same seed (no flicker on re-render).
      expect(selected).toBe(getCuratedFallbackImageUrl(hub, "same-card"));
      expect(pool).toContain(selected);
    }
  });

  it("spreads selections across more than one photo as seeds vary", () => {
    for (const hub of HUBS) {
      const seen = new Set(
        Array.from({ length: 50 }, (_, i) =>
          getCuratedFallbackImageUrl(hub, `card-${i}`)
        )
      );
      expect(seen.size).toBeGreaterThan(1);
    }
  });
});

describe("getSectionThumbImageUrl", () => {
  it("uses the first trend that has an image", () => {
    const thumb = getSectionThumbImageUrl(
      [{ imageUrl: "" }, { imageUrl: "https://cdn.example/real.jpg" }],
      "home",
      "interior-lifestyle"
    );
    expect(thumb).toBe("https://cdn.example/real.jpg");
  });

  it("falls back to a curated photo (never blank) when no trend has an image", () => {
    const trends = [{ imageUrl: "", cardId: "abc" }, { imageUrl: "" }];
    const thumb = getSectionThumbImageUrl(trends, "beauty", "fragrance");
    expect(thumb).toBe(getCuratedFallbackImageUrl("beauty", "abc"));
    expect(getCuratedFallbackImagePool("beauty")).toContain(thumb);
  });

  it("uses the seedFallback when the section has no trends at all", () => {
    const thumb = getSectionThumbImageUrl([], "home", "empty-section");
    expect(thumb).toBe(getCuratedFallbackImageUrl("home", "empty-section"));
  });
});
