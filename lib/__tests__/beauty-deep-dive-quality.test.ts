import { describe, expect, it } from "vitest";
import seed from "@/data/seed/deep-dive-beauty-matcha.json";
import type { DeepDiveBeautyData } from "@/types/deep-dive-beauty";
import {
  collectBeautyImageUrls,
  evaluateBeautyDeepDiveQuality,
  repairBeautyDeepDiveImages,
} from "@/lib/beauty-deep-dive-quality";

function cloneSeed(): DeepDiveBeautyData {
  return JSON.parse(JSON.stringify(seed)) as unknown as DeepDiveBeautyData;
}

describe("beauty deep dive quality", () => {
  it("collects image urls from expected beauty sections", () => {
    const data = cloneSeed();
    const urls = collectBeautyImageUrls(data);

    expect(urls.length).toBeGreaterThanOrEqual(8);
    expect(urls).toContain(data.heroImageUrl);
    expect(urls).toContain(data.socialPulse?.tiktok.imageUrl);
  });

  it("replaces temporary beauty image urls deterministically", () => {
    const data = cloneSeed();
    data.heroImageUrl = "https://placeholder.co/800x600";
    data.socialPulse!.instagram.images[0].url = "https://example.com/fake.jpg";

    const fallbackPool = [
      "https://images.example.org/real-a.jpg",
      "https://images.example.org/real-b.jpg",
    ];

    const repaired = repairBeautyDeepDiveImages(
      data,
      fallbackPool,
      "test-slug"
    );

    expect(repaired.heroImageUrl).not.toContain("placeholder.co");
    expect(repaired.socialPulse?.instagram.images[0].url).not.toContain(
      "example.com/fake"
    );
    expect(fallbackPool).toContain(repaired.heroImageUrl);
  });

  it("flags non-approved sources and missing trend-specific signals", async () => {
    const data = cloneSeed();
    data.intelligence!.reports[0].source = "Unverified Agency";
    data.pressPulse!.items[0].publication = "Unknown Beauty Daily";

    const report = await evaluateBeautyDeepDiveQuality(
      data,
      "Blue Light Protection"
    );

    expect(report.issues.join(" ")).toContain("non-approved sources");
    expect(report.issues.join(" ")).toContain("non-approved publications");
    expect(report.issues.join(" ")).toContain("missing trend-specific signal");
  });
});
