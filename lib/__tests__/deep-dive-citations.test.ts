import { describe, expect, it } from "vitest";
import homeSeed from "@/data/seed/deep-dive-home-biophilic.json";
import beautySeed from "@/data/seed/deep-dive-beauty-matcha.json";
import type { DeepDiveHomeData } from "@/types/deep-dive-home";
import type { DeepDiveBeautyData } from "@/types/deep-dive-beauty";
import {
  enrichBeautyCitationCoverage,
  enrichHomeMarketDynamicsCitations,
} from "@/lib/deep-dive-citations";

function cloneHome(): DeepDiveHomeData {
  return JSON.parse(JSON.stringify(homeSeed)) as DeepDiveHomeData;
}

function cloneBeauty(): DeepDiveBeautyData {
  return JSON.parse(JSON.stringify(beautySeed)) as DeepDiveBeautyData;
}

describe("deep dive citation enrichment", () => {
  it("adds citation grounding metadata to home market dynamics", () => {
    const data = cloneHome();
    data.designSignals.signals[0].citationUrls = [
      "https://www.housebeautiful.com/design-inspiration/a63570096/biophilic-design-guide/",
    ];

    const enriched = enrichHomeMarketDynamicsCitations(data);

    for (const metric of enriched.marketDynamics.metrics) {
      expect((metric.citationUrls || []).length).toBeGreaterThan(0);
      expect(metric.sourceLabel).toBeTruthy();
      expect(metric.asOf).toBeTruthy();
    }
  });

  it("enriches beauty citations and rewrites legacy matcha clone copy for non-matcha slugs", () => {
    const data = cloneBeauty();
    data.slug = "blue-light-protection";
    data.title = "Blue Light Protection";

    const enriched = enrichBeautyCitationCoverage(data);

    expect(enriched.heroDescription.toLowerCase()).not.toContain("matcha");
    expect(enriched.pressPulse!.items.every((item) => Boolean(item.articleUrl))).toBe(true);
    expect(
      enriched.stats!.items.every((item) => (item.citationUrls || []).length > 0)
    ).toBe(true);
    expect(enriched.stats!.items[0].label.toLowerCase()).toContain("blue light protection");
  });

  it("backfills under-filled beauty press news from existing proof points", () => {
    const data = cloneBeauty();
    data.slug = "blurred-lip-look";
    data.title = "Blurred Lip Look";
    data.keyProofPoints = {
      title: "Key Sources",
      timestamp: data.heroTimestamp,
      items: [
        {
          title: "Cult Beauty blurred lip guide",
          summary: "A practical blurred lip guide tied to the trend.",
          sourceLabel: "Cult Beauty",
          citationUrls: ["https://www.cultbeauty.co.uk/blog/how-to-do-a-blurred-lip"],
        },
        {
          title: "Coveteur spring makeup trends",
          summary: "Editorial trend coverage that includes soft-focus lip looks.",
          sourceLabel: "Coveteur",
          citationUrls: ["https://coveteur.com/spring-2026-makeup-trends"],
        },
        {
          title: "Beauty Bay Nina Park makeup",
          summary: "Retail editorial coverage connecting blurred lips to tutorials.",
          sourceLabel: "Beauty Bay",
          citationUrls: ["https://www.beautybay.com/edited/nina-park-makeup"],
        },
      ],
    };
    data.pressNews = {
      title: "Press & News",
      timestamp: data.heroTimestamp,
      items: [data.keyProofPoints.items[0]],
    };
    delete data.pressPulse;
    delete data.intelligence;
    delete data.ingredients;
    delete data.academicReportsLegacy;
    delete data.socialPulse;
    delete data.retailAudit;
    delete data.stats;

    const enriched = enrichBeautyCitationCoverage(data);

    const pressItems = enriched.pressNews?.items || [];
    expect(new Set(pressItems.map((item) => item.sourceLabel)).size).toBeGreaterThanOrEqual(3);
    expect(pressItems.every((item) => item.citationUrls.length > 0)).toBe(true);
  });
});
