import { describe, expect, it } from "vitest";

import {
  BeautyCategoryAgentTrendSchema,
  getBeautyCategoryValidationIssues,
  parseBeautyCategoryAgentTrends,
} from "@/lib/trend-pipeline/providers/claude-agent-sdk-beauty-categories";
import {
  getHomeCategoryValidationIssues,
  HomeCategoryAgentTrendSchema,
  parseHomeCategoryAgentTrends,
} from "@/lib/trend-pipeline/providers/claude-agent-sdk-home-categories";
import { getCuratedFallbackImageUrl } from "@/lib/fallback-images";
import {
  applyCuratedFallbackPrimaryImages,
  resolveCategoryImageHydrationOptions,
} from "@/lib/trend-pipeline/providers/shared-agent-sdk-hub";
import type { HomeTrend } from "@/types/home";

const evidence = [
  {
    source: "Dezeen",
    url: "https://www.dezeen.com/example-one",
    date: "2026-05-01",
    finding: "A relevant article-level signal.",
  },
  {
    source: "Dwell",
    url: "https://www.dwell.com/example-two",
    date: "2026-05-02",
    extract: "A corroborating article-level signal.",
  },
];

describe("Agent SDK category schemas", () => {
  it("tolerates null optional Home fields while keeping two-item evidence required", () => {
    const parsed = HomeCategoryAgentTrendSchema.parse({
      trend_name: "Mineral Quiet",
      summary: "Muted mineral home palettes are gaining support.",
      evidence,
      temporal_tier: "EMERGING",
      category: "Fragrance & Scent",
      hub: "HOME",
      confidence: "HIGH",
      so_what: "Useful for home fragrance and vessel briefs.",
      image_url: null,
      badge: null,
      quote: null,
      status: null,
      market_stats: null,
      key_products_brands: null,
      scent_direction: null,
    });

    expect(parsed.scent_direction).toBeUndefined();
    expect(parsed.market_stats).toBeUndefined();
    expect(
      HomeCategoryAgentTrendSchema.safeParse({
        ...parsed,
        evidence: [evidence[0]],
      }).success
    ).toBe(false);
  });

  it("tolerates null optional Beauty fields while keeping two-item evidence required", () => {
    const parsed = BeautyCategoryAgentTrendSchema.parse({
      trend_name: "Barrier Ferments",
      summary: "Fermented barrier-care claims are expanding.",
      evidence,
      temporal_tier: "EMERGING",
      category: "Ingredients & Formulation",
      hub: "BEAUTY",
      confidence: "MEDIUM",
      so_what: "Useful for skincare story development.",
      image_url: null,
      badge: null,
      quote: null,
      status: null,
      market_stats: null,
      key_products_brands: null,
      key_ingredients: null,
    });

    expect(parsed.key_ingredients).toBeUndefined();
    expect(
      BeautyCategoryAgentTrendSchema.safeParse({
        ...parsed,
        evidence: [evidence[0]],
      }).success
    ).toBe(false);
  });

  it("accepts final category trends with two citations but rejects one citation", () => {
    const trend = {
      title: "Two Source Trend",
      description: "A trend with two corroborating URLs.",
      source: "Dezeen",
      sourceUrl: "https://www.dezeen.com/example-one",
      citationUrls: [
        "https://www.dezeen.com/example-one",
        "https://www.dwell.com/example-two",
      ],
      imageUrl: "https://example.com/image.jpg",
      imageAlt: "Two Source Trend",
      slug: "two-source-trend",
    } as HomeTrend;

    expect(
      getHomeCategoryValidationIssues("interior-lifestyle", [], [trend])
    ).not.toContain('trend "Two Source Trend" has fewer than 2 citations');
    expect(
      getBeautyCategoryValidationIssues("fragrance", [], [trend])
    ).not.toContain('trend "Two Source Trend" has fewer than 2 citations');
    expect(
      getHomeCategoryValidationIssues("interior-lifestyle", [], [
        { ...trend, citationUrls: ["https://www.dezeen.com/example-one"] },
      ])
    ).toContain('trend "Two Source Trend" has fewer than 2 citations');
  });

  it("uses curated fallback primary images for category trends that still have placeholders after hydration", () => {
    const trend = {
      title: "Hydrated Evidence Trend",
      description: "A trend with enough evidence but no usable sourced image.",
      source: "Dezeen",
      sourceUrl: "https://www.dezeen.com/example-one",
      citationUrls: [
        "https://www.dezeen.com/example-one",
        "https://www.dwell.com/example-two",
      ],
      imageUrl: "https://example.com/missing-image.jpg",
      imageAlt: "Hydrated Evidence Trend",
      slug: "hydrated-evidence-trend",
    } as HomeTrend;

    const [homeTrend] = applyCuratedFallbackPrimaryImages([trend], "home");
    const [beautyTrend] = applyCuratedFallbackPrimaryImages([trend], "beauty");

    expect(homeTrend.imageUrl).toBe(
      getCuratedFallbackImageUrl("home", "hydrated-evidence-trend")
    );
    expect(beautyTrend.imageUrl).toBe(
      getCuratedFallbackImageUrl("beauty", "hydrated-evidence-trend")
    );
    expect(homeTrend.citationUrls).toEqual(trend.citationUrls);
  });

  it("uses fallback-only image hydration for incremental category refreshes", () => {
    expect(
      resolveCategoryImageHydrationOptions({ generationMode: "incremental" })
    ).toEqual({ enabled: false });
    expect(resolveCategoryImageHydrationOptions({ generationMode: "full" })).toEqual(
      { enabled: true, repairOrder: ["agent", "webfetch"] }
    );
    expect(resolveCategoryImageHydrationOptions({})).toEqual({
      enabled: true,
      repairOrder: ["agent", "webfetch"],
    });
  });

  it("drops one-source category candidates instead of failing the whole payload", () => {
    const validTrend = {
      trend_name: "Two Source Trend",
      summary: "A trend with corroborating URLs.",
      evidence,
      temporal_tier: "EMERGING",
      category: "Trade Shows",
      hub: "HOME",
      confidence: "HIGH",
      so_what: "Useful for range planning.",
    };
    const oneSourceTrend = {
      ...validTrend,
      trend_name: "One Source Trend",
      evidence: [evidence[0]],
    };

    expect(
      parseHomeCategoryAgentTrends(
        { trends: [oneSourceTrend, validTrend] },
        "trade-shows"
      ).map((trend) => trend.trend_name)
    ).toEqual(["Two Source Trend"]);
    expect(
      parseBeautyCategoryAgentTrends(
        { trends: [oneSourceTrend, { ...validTrend, hub: "BEAUTY" }] },
        "fragrance"
      ).map((trend) => trend.trend_name)
    ).toEqual(["Two Source Trend"]);
  });
});
