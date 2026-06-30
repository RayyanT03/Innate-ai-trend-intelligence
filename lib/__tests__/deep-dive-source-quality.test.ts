import { describe, expect, it } from "vitest";

import {
  applyDeepDiveSourceQuality,
  assessDeepDiveSource,
  classifyDeepDiveSourceUrl,
  extractUpdatedFreshnessDate,
  filterEvidenceArticlesForDeepDive,
  getDeepDiveSourceFreshness,
} from "@/lib/deep-dive-source-quality";
import type { EvidenceArticleRecord } from "@/lib/trend-evidence";

function article(
  overrides: Partial<EvidenceArticleRecord>
): Partial<EvidenceArticleRecord> {
  return {
    articleUrl: "https://example.com/article",
    title: "Relevant 2026 trend article",
    description: "Relevant 2026 trend context",
    body: "Relevant 2026 trend context for home fragrance.",
    effectiveDate: "2026-03-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("deep-dive source quality", () => {
  it("classifies source URL shapes that should not be used as article evidence", () => {
    expect(
      classifyDeepDiveSourceUrl(
        "https://knowledge-sourcing.com/report/uk-home-fragrance-market"
      )
    ).toBe("gated-report");
    expect(
      classifyDeepDiveSourceUrl(
        "https://store.mintel.com/report/the-future-of-mens-grooming"
      )
    ).toBe("article");
    expect(
      classifyDeepDiveSourceUrl(
        "https://www.marksandspencer.com/no-1-fragrance-ceramic-candle-400g/p/hbp60762543"
      )
    ).toBe("product");
    expect(
      classifyDeepDiveSourceUrl(
        "https://www.aldi.co.uk/c/specialbuys/home/candles-and-home-fragrance"
      )
    ).toBe("category");
    expect(
      classifyDeepDiveSourceUrl(
        "https://www.byredo.com/us_en/flower-of-the-moon-campaign"
      )
    ).toBe("landing-or-event");
  });

  it("uses visible updated dates as freshness evidence for older pages", () => {
    const updated = extractUpdatedFreshnessDate(
      "Make Sense of Scents: Fragrance Trends Now and Beyond. Updated July 30, 2025."
    );

    expect(updated).toBe("2025-07-30T00:00:00.000Z");
    expect(
      getDeepDiveSourceFreshness(
        article({
          effectiveDate: "2023-08-30T09:22:45.000Z",
          body:
            "Make Sense of Scents: Fragrance Trends Now and Beyond. Updated July 30, 2025.",
        }),
        { minFreshnessDate: "2025-01-01" }
      )
    ).toMatchObject({
      basis: "updated",
      passes: true,
    });
  });

  it("applies the default seven-month freshness cutoff to exact deep-dive dates", () => {
    expect(
      getDeepDiveSourceFreshness(
        article({
          effectiveDate: "2025-01-01T00:00:00.000Z",
          body: "Reviewed September 30, 2025. Trend context for 2026.",
        }),
        { freshnessNow: "2026-05-27T00:00:00.000Z" }
      )
    ).toMatchObject({
      basis: "updated",
      passes: false,
      reason: "source date is before 2025-10-29",
    });

    expect(
      getDeepDiveSourceFreshness(
        article({
          effectiveDate: "2025-01-01T00:00:00.000Z",
          body: "Updated November 15, 2025. Trend context for 2026.",
        }),
        { freshnessNow: "2026-05-27T00:00:00.000Z" }
      )
    ).toMatchObject({
      basis: "updated",
      passes: true,
    });
  });

  it("does not accept future trend-year dates as deep-dive publication freshness", () => {
    expect(
      getDeepDiveSourceFreshness(
        article({
          effectiveDate: "2027-01-01T00:00:00.000Z",
          title: "WGSN and Coloro announce colour of the year 2027",
          body: "London, April 29, 2025. The colour of the year 2027 is announced.",
        }),
        { freshnessNow: "2026-06-16T00:00:00.000Z" }
      )
    ).toMatchObject({
      basis: "current-context-undated",
      passes: false,
    });
  });

  it("removes pre-2025 sources even when they are forward-looking", () => {
    expect(
      getDeepDiveSourceFreshness(
        article({
          effectiveDate: "2024-09-12T00:00:00.000Z",
          title: "WGSN and Coloro announce colour of the year 2026",
          body: "A/W 26/27 forecast for 2026 colour directions.",
        })
      )
    ).toMatchObject({
      basis: "published",
      passes: false,
    });

    expect(
      getDeepDiveSourceFreshness(
        article({
          effectiveDate: "2024-05-26T00:00:00.000Z",
          title: "Aldi apothecary candles",
          description: "Aldi apothecary candles.",
          body: "Current candle launch with no forward-looking update.",
        })
      )
    ).toMatchObject({
      basis: "published",
      passes: false,
    });
  });

  it("removes gated report pages and stale sources from visible deep-dive sections", () => {
    const payload = {
      data: {
        slug: "mass-luxury-moment",
        title: "Mass Luxury Moment",
        heroDescription: "Affordable luxury home fragrance.",
        heroCitationUrls: [
          "https://knowledge-sourcing.com/report/uk-home-fragrance-market",
        ],
        keyProofPoints: {
          title: "Key Sources",
          timestamp: "2026-04-01",
          items: [
            {
              title: "Mintel report",
              summary: "A gated report.",
              sourceLabel: "Mintel",
              citationUrls: [
                "https://knowledge-sourcing.com/report/uk-home-fragrance-market",
              ],
            },
            {
              title: "Fresh article",
              summary: "Affordable luxury home fragrance trend in 2026.",
              sourceLabel: "Example",
              citationUrls: ["https://example.com/fresh-home-fragrance"],
            },
          ],
        },
        marketDynamics: {
          title: "Market Dynamics",
          timestamp: "2026-04-01",
          metrics: [
            {
              label: "Growth",
              value: "4.8%",
              description: "Old gated report metric.",
              citationUrls: [
                "https://knowledge-sourcing.com/report/uk-home-fragrance-market",
              ],
            },
          ],
        },
      },
    };
    const articlesByUrl = new Map<string, Partial<EvidenceArticleRecord>>([
      [
        "https://example.com/fresh-home-fragrance",
        article({
          articleUrl: "https://example.com/fresh-home-fragrance",
          title: "Affordable luxury home fragrance trend in 2026",
          body: "Affordable luxury home fragrance trend in 2026.",
        }),
      ],
    ]);

    const result = applyDeepDiveSourceQuality(payload, {
      articlesByUrl,
      trendTitle: "Mass Luxury Moment",
      trendDescription: "Affordable luxury home fragrance.",
    });
    const data = result.data.data;

    expect(data.heroCitationUrls).toEqual([]);
    expect(data.keyProofPoints.items).toHaveLength(1);
    expect(data.keyProofPoints.items[0].title).toBe("Fresh article");
    expect(data.marketDynamics.metrics).toEqual([]);
    expect(result.removedItems.length).toBeGreaterThan(0);
  });

  it("marks plausible undated sources for review instead of keeping them automatically", () => {
    const decision = assessDeepDiveSource({
      url: "https://example.com/undated-trend",
      role: "key-source",
      trendTitle: "Coffee Tea Notes",
      claimText: "Coffee and tea notes are rising in 2026 fragrance.",
      article: article({
        articleUrl: "https://example.com/undated-trend",
        effectiveDate: "",
        title: "Coffee and tea notes are rising in 2026 fragrance",
        body: "Coffee and tea notes are rising in 2026 fragrance.",
      }),
    });

    expect(decision.action).toBe("review");
    expect(decision.reasons).toContain("needs-date-review");
  });

  it("does not accept impossible parsed years as freshness evidence", () => {
    expect(
      getDeepDiveSourceFreshness(
        article({
          effectiveDate: "+207341-09-01T00:00:00.000Z",
          title: "Retail beauty article",
          description: "Retail beauty article context.",
          body: "Retail beauty article context.",
        })
      )
    ).toMatchObject({
      basis: "missing",
      passes: false,
    });
  });

  it("excludes review sources from future deep-dive generation inputs", () => {
    const fresh = article({
      articleUrl: "https://example.com/fresh",
      title: "Coffee and tea fragrance trends 2026",
      body: "Coffee and tea fragrance trends 2026.",
    }) as EvidenceArticleRecord;
    const undated = article({
      articleUrl: "https://example.com/undated",
      effectiveDate: "",
      title: "Coffee and tea fragrance trends 2026",
      body: "Coffee and tea fragrance trends 2026.",
    }) as EvidenceArticleRecord;

    const result = filterEvidenceArticlesForDeepDive({
      articles: [fresh, undated],
      trendTitle: "Coffee Tea Notes",
      trendDescription: "Coffee and tea notes are rising in 2026 fragrance.",
    });

    expect(result.keptArticles.map((item) => item.articleUrl)).toEqual([
      "https://example.com/fresh",
    ]);
    expect(result.decisions.find((item) => item.article.articleUrl === undated.articleUrl)?.decision.action).toBe("review");
  });
});
