import { describe, it, expect } from "vitest";
import { HomeOverviewDataSchema } from "../schemas/home-overview";
import seedData from "@/data/seed/home-trends.json";

describe("HomeOverviewDataSchema", () => {
  it("validates the seed home-trends data", () => {
    const result = HomeOverviewDataSchema.safeParse(seedData);
    if (!result.success) {
      console.error("Validation errors:", result.error.issues);
    }
    expect(result.success).toBe(true);
  });

  it("rejects non-array data", () => {
    const result = HomeOverviewDataSchema.safeParse({ id: "test" });
    expect(result.success).toBe(false);
  });

  it("rejects sections with missing required fields", () => {
    const result = HomeOverviewDataSchema.safeParse([
      { id: "test" },
    ]);
    expect(result.success).toBe(false);
  });

  it("rejects invalid variant enum", () => {
    const result = HomeOverviewDataSchema.safeParse([
      {
        id: "test",
        title: "Test",
        subtitle: "Sub",
        variant: "invalid-variant",
        trends: [],
      },
    ]);
    expect(result.success).toBe(false);
  });

  it("accepts data with enriched optional fields", () => {
    const baseTrend = {
      title: "Test Trend",
      description: "A test trend.",
      source: "WGSN",
      imageUrl: "https://placeholder.co/600x400",
      imageAlt: "Test",
      slug: "test-trend",
    };
    const enrichedTrend = {
      ...baseTrend,
      whyItMatters: "Important for M&S positioning.",
      retailerLens: [{ retailer: "M&S", angle: "Premium botanical" }],
      horizon: "3-5 years",
      confidence: "High",
      proofSummary: [
        {
          type: "Report proof",
          claim: "WGSN identifies this.",
          source: "WGSN 2026",
          timestamp: "Jan 2026",
        },
      ],
      notesForDeepDive: "Investigate further.",
      rankWithinCategory: 1,
    };
    const trends = [enrichedTrend, baseTrend, baseTrend, baseTrend, baseTrend, baseTrend];
    const variants = ["default", "tinted", "default", "mindset", "retailer"] as const;
    const enrichedData = variants.map((variant, i) => ({
      id: `section-${i}`,
      title: `Section ${i}`,
      subtitle: "Sub",
      variant,
      trends,
    }));
    const result = HomeOverviewDataSchema.safeParse(enrichedData);
    expect(result.success).toBe(true);
  });
});
