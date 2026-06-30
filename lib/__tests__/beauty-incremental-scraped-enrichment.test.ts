import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EvidenceArticleRecord } from "@/lib/trend-evidence";
import type { HomeTrend } from "@/types/home";
import { discoverBeautyCategoryTrendSupport } from "@/lib/category-deep-dive-support";
import { enrichBeautyIncrementalTrendsWithScrapedSupport } from "@/lib/beauty-incremental-scraped-enrichment";

vi.mock("@/lib/category-deep-dive-support", () => ({
  discoverBeautyCategoryTrendSupport: vi.fn(),
}));

function buildTrend(): HomeTrend {
  return {
    title: "Treatment Lip Care Eclipses Traditional Balm",
    description: "Treatment-led lip care is expanding beyond simple balm.",
    source: "Research",
    imageUrl: "",
    imageAlt: "Lip care",
    slug: "treatment-lip-care-eclipses-traditional-balm",
    citationUrls: ["https://example.com/existing"],
    proofSummary: [
      {
        type: "evidence",
        claim: "Existing proof.",
        source: "Existing Source",
        timestamp: "2026-05-01",
      },
    ],
  };
}

function buildArticle(overrides: Partial<EvidenceArticleRecord> = {}): EvidenceArticleRecord {
  return {
    id: 1,
    articleUrl:
      "https://www.businessoffashion.com/articles/beauty/lip-category-oils-balms-gloss-laneige-mac-gisou/",
    sourceName: "Business of Fashion",
    title: "Are We Anywhere Near Peak Lip Balm?",
    description: "Lip care formats are expanding across balms, oils and gloss.",
    body: "Lip care formats are expanding across balms, oils and gloss.",
    effectiveDate: "2026-05-07T12:00:00.000Z",
    effectiveDateUnix: Date.parse("2026-05-07T12:00:00.000Z"),
    weight: 4,
    relevanceScore: 20,
    imageUrls: [],
    sourceUrl: "https://www.businessoffashion.com/",
    listingUrl: "https://www.businessoffashion.com/beauty/",
    rawHtmlPath: "",
    runId: "test",
    ...overrides,
  };
}

describe("beauty-incremental-scraped-enrichment", () => {
  beforeEach(() => {
    vi.mocked(discoverBeautyCategoryTrendSupport).mockReset();
  });

  it("merges selected scraped evidence into incremental Beauty trends", async () => {
    vi.mocked(discoverBeautyCategoryTrendSupport).mockResolvedValue({
      selectedArticles: [buildArticle()],
    } as Awaited<ReturnType<typeof discoverBeautyCategoryTrendSupport>>);

    const { trends, traces } = await enrichBeautyIncrementalTrendsWithScrapedSupport(
      "product-trends",
      [buildTrend()]
    );

    expect(trends[0].sourceUrl).toBe(
      "https://www.businessoffashion.com/articles/beauty/lip-category-oils-balms-gloss-laneige-mac-gisou/"
    );
    expect(trends[0].citationUrls).toContain(
      "https://www.businessoffashion.com/articles/beauty/lip-category-oils-balms-gloss-laneige-mac-gisou/"
    );
    expect(trends[0].proofSummary).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "scraped-article",
          source: "Business of Fashion",
        }),
      ])
    );
    expect(traces[0].selectedUrls).toHaveLength(1);
  });

  it("keeps the original trend when scraped evidence lookup fails", async () => {
    vi.mocked(discoverBeautyCategoryTrendSupport).mockRejectedValue(new Error("lookup failed"));
    const trend = buildTrend();

    const { trends, traces } = await enrichBeautyIncrementalTrendsWithScrapedSupport(
      "product-trends",
      [trend]
    );

    expect(trends[0]).toBe(trend);
    expect(traces[0]).toMatchObject({
      trendTitle: trend.title,
      selectedUrls: [],
      error: "lookup failed",
    });
  });
});
