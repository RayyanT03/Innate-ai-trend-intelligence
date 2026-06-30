import { describe, expect, it } from "vitest";

import { getCuratedDefaultImageUrl } from "@/lib/image-quality-defaults";
import { processIncrementalRefreshTrends } from "@/lib/incremental-card-processing";
import type { CardPool, HomeTrend, ManagedCard } from "@/types/home";

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

function trend(
  title: string,
  imageUrl: string,
  overrides: Partial<HomeTrend> = {}
): HomeTrend {
  const slug = slugify(title);
  const primaryUrl = `https://source.example.com/${slug}/primary-2026`;
  const supportUrl = `https://support.example.com/${slug}/support-2026`;
  return {
    title,
    description: `${title} description`,
    source: "Research",
    sourceUrl: primaryUrl,
    citationUrls: [primaryUrl, supportUrl],
    imageUrl,
    imageAlt: title,
    slug,
    ...overrides,
  };
}

function card(title: string, imageUrl: string): ManagedCard {
  return {
    ...trend(title, imageUrl),
    cardId: `card-${title}`,
    status: "promoted",
    addedAt: "2026-05-08T00:00:00.000Z",
    refreshBatchId: "seed",
    refreshType: "seed",
  };
}

function pool(cards: ManagedCard[]): CardPool {
  return {
    sectionMeta: {
      id: "emerging-themes",
      title: "Emerging Themes",
      subtitle: "Themes",
      variant: "default",
    },
    cards,
  };
}

describe("processIncrementalRefreshTrends", () => {
  it("uses the curated fallback before a duplicate image enters pending state", async () => {
    const fallbackImageUrl = getCuratedDefaultImageUrl("home");
    const result = await processIncrementalRefreshTrends({
      pool: pool([card("Existing", "https://example.com/shared.png")]),
      trends: [trend("Fresh Trend", "https://example.com/shared.png")],
      batchId: "batch-1",
      payload: { refreshTrigger: "manual" },
      useAnthropicDuplicateCheck: false,
    });

    expect(result.pendingCards).toHaveLength(1);
    expect(result.pendingCards[0].imageUrl).toBe(fallbackImageUrl);
    expect(result.queuedCards).toHaveLength(0);
    expect(result.sourceRejectedCards).toHaveLength(0);
    expect(result.sourceGateDecisions[0]).toMatchObject({
      title: "Fresh Trend",
      sourceCount: 2,
      accepted: true,
    });
    expect(result.imageDuplicateRejectedCards).toHaveLength(0);
    expect(result.imageDuplicateDecisions[0]).toMatchObject({
      action: "fallback",
      duplicateOfTitle: "Existing",
      chosenImageUrl: fallbackImageUrl,
    });
  });

  it("uses a non-duplicate alternative image before routing the generated card", async () => {
    const candidate = {
      ...trend("Fresh Trend", "https://example.com/shared.png"),
      alternativeImages: [
        {
          imageUrl: "https://example.com/fresh.png",
          originUrl: "https://source.example.com/fresh",
          provider: "test",
        },
      ],
    };

    const result = await processIncrementalRefreshTrends({
      pool: pool([card("Existing", "https://example.com/shared.png")]),
      trends: [candidate],
      batchId: "batch-1",
      payload: { refreshTrigger: "manual" },
      useAnthropicDuplicateCheck: false,
    });

    expect(result.pendingCards).toHaveLength(1);
    expect(result.pendingCards[0].imageUrl).toBe("https://example.com/fresh.png");
    expect(result.imageDuplicateRejectedCards).toHaveLength(0);
    expect(result.imageDuplicateDecisions[0]).toMatchObject({
      action: "swapped",
      duplicateOfTitle: "Existing",
    });
  });

  it("rejects one-source candidates before duplicate or routing work", async () => {
    const oneSource = trend(
      "One Source Candidate",
      "https://example.com/unique.png",
      {
        sourceUrl: "https://source.example.com/one-source-2026",
        citationUrls: [],
      }
    );

    const result = await processIncrementalRefreshTrends({
      pool: pool([]),
      trends: [oneSource],
      batchId: "batch-1",
      payload: { refreshTrigger: "manual" },
      useAnthropicDuplicateCheck: false,
    });

    expect(result.pendingCards).toHaveLength(0);
    expect(result.queuedCards).toHaveLength(0);
    expect(result.sourceRejectedCards.map((item) => item.title)).toEqual([
      "One Source Candidate",
    ]);
    expect(result.sourceGateDecisions).toEqual([
      expect.objectContaining({
        title: "One Source Candidate",
        sourceCount: 1,
        accepted: false,
      }),
    ]);
    expect(result.duplicateDecisions).toEqual([]);
    expect(result.imageDuplicateDecisions).toEqual([]);
  });

  it("rejects stale-source candidates under the new-card freshness window", async () => {
    const staleUrl =
      "https://www.benjaminmoore.com/en-us/about-us/press-releases/benjamin-moore-names-silhouette-af-655-as-its-color-of-the-year-2026";
    const supportUrl =
      "https://www.example-trade.com/paint-colour-report-silhouette-2025";
    const staleCandidate = trend(
      "Silhouette Espresso Dark Brown",
      "https://example.com/brown.png",
      {
        sourceUrl: staleUrl,
        citationUrls: [staleUrl, supportUrl],
        citationMetadata: [
          {
            url: staleUrl,
            title:
              "Benjamin Moore Names Silhouette AF-655 as its Color of the Year 2026",
            source: "Benjamin Moore",
            effectiveDate: "2025-10-16T00:00:00.000Z",
            fetchStatus: "resolved",
          },
          {
            url: supportUrl,
            title: "Paint colour report",
            source: "Trade Source",
            effectiveDate: "2025-10-20T00:00:00.000Z",
            fetchStatus: "resolved",
          },
        ],
      }
    );

    const result = await processIncrementalRefreshTrends({
      pool: pool([]),
      trends: [staleCandidate],
      batchId: "batch-1",
      payload: { refreshTrigger: "manual" },
      freshnessWindowDays: 45,
      freshnessNow: "2026-06-27T00:00:00.000Z",
      resolveCitationMetadata: false,
      useAnthropicDuplicateCheck: false,
    });

    expect(result.pendingCards).toHaveLength(0);
    expect(result.queuedCards).toHaveLength(0);
    expect(result.sourceRejectedCards.map((item) => item.title)).toEqual([
      "Silhouette Espresso Dark Brown",
    ]);
    expect(result.sourceGateDecisions[0]).toMatchObject({
      title: "Silhouette Espresso Dark Brown",
      accepted: false,
      freshnessChecked: true,
      freshnessWindowDays: 45,
      freshSourceCount: 0,
      staleUrls: [staleUrl, supportUrl],
    });
  });

  it("does not count vague year-only source signals as fresh evidence", async () => {
    const yearOnlyUrl = "https://www.trade-source.com/reports/brown-trends-2026";
    const yearOnlySupport =
      "https://www.design-intel.com/insights/interiors-colour-direction-2026";
    const candidate = trend(
      "Year Only Brown Direction",
      "https://example.com/year-brown.png",
      {
        sourceUrl: yearOnlyUrl,
        citationUrls: [yearOnlyUrl, yearOnlySupport],
        citationMetadata: [
          {
            url: yearOnlyUrl,
            title: "Brown trends 2026",
            fetchStatus: "resolved",
          },
          {
            url: yearOnlySupport,
            title: "Interiors colour direction 2026",
            fetchStatus: "resolved",
          },
        ],
      }
    );

    const result = await processIncrementalRefreshTrends({
      pool: pool([]),
      trends: [candidate],
      batchId: "batch-1",
      payload: { refreshTrigger: "manual" },
      freshnessWindowDays: 45,
      freshnessNow: "2026-06-27T00:00:00.000Z",
      resolveCitationMetadata: false,
      useAnthropicDuplicateCheck: false,
    });

    expect(result.pendingCards).toHaveLength(0);
    expect(result.queuedCards).toHaveLength(0);
    expect(result.sourceGateDecisions[0]).toMatchObject({
      title: "Year Only Brown Direction",
      accepted: false,
      freshnessChecked: true,
      freshSourceCount: 0,
      staleUrls: [yearOnlyUrl, yearOnlySupport],
    });
  });

  it("drops a stale primary source but keeps a candidate with two fresh supports", async () => {
    const staleUrl =
      "https://www.benjaminmoore.com/en-us/about-us/press-releases/old-colour-announcement";
    const freshPrimary =
      "https://www.design-report.com/interiors/dark-brown-colour-signal-2026";
    const freshSupport =
      "https://www.home-trade.com/colour-direction/deep-brown-palettes-june-2026";
    const candidate = trend(
      "Fresh Brown Palette Signal",
      "https://example.com/fresh-brown.png",
      {
        sourceUrl: staleUrl,
        citationUrls: [staleUrl, freshPrimary, freshSupport],
        citationMetadata: [
          {
            url: staleUrl,
            title: "Old colour announcement",
            effectiveDate: "2025-10-16T00:00:00.000Z",
            fetchStatus: "resolved",
          },
          {
            url: freshPrimary,
            title: "Dark brown colour signal 2026",
            source: "Design Report",
            effectiveDate: "2026-06-10T00:00:00.000Z",
            fetchStatus: "resolved",
          },
          {
            url: freshSupport,
            title: "Deep brown palettes June 2026",
            source: "Home Trade",
            effectiveDate: "2026-06-18T00:00:00.000Z",
            fetchStatus: "resolved",
          },
        ],
      }
    );
    const stalePromoted = card("Existing Promoted", "https://example.com/old.png");
    stalePromoted.sourceUrl = staleUrl;
    stalePromoted.citationUrls = [staleUrl];
    stalePromoted.citationMetadata = [
      {
        url: staleUrl,
        effectiveDate: "2025-10-16T00:00:00.000Z",
        fetchStatus: "resolved",
      },
    ];

    const result = await processIncrementalRefreshTrends({
      pool: pool([stalePromoted]),
      trends: [candidate],
      batchId: "batch-1",
      payload: { refreshTrigger: "manual" },
      freshnessWindowDays: 45,
      freshnessNow: "2026-06-27T00:00:00.000Z",
      resolveCitationMetadata: false,
      useAnthropicDuplicateCheck: false,
    });

    expect(result.pendingCards).toHaveLength(1);
    expect(result.pendingCards[0]).toMatchObject({
      title: "Fresh Brown Palette Signal",
      sourceUrl: freshPrimary,
      citationUrls: [freshPrimary, freshSupport],
    });
    expect(result.pendingCards[0].citationMetadata?.map((item) => item.url)).toEqual([
      freshPrimary,
      freshSupport,
    ]);
    expect(
      result.pool.cards.find((item) => item.cardId === stalePromoted.cardId)?.status
    ).toBe("promoted");
    expect(result.sourceGateDecisions[0]).toMatchObject({
      accepted: true,
      freshnessChecked: true,
      freshSourceCount: 2,
      staleUrls: [staleUrl],
    });
  });
});
