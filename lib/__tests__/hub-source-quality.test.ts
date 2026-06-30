import { describe, expect, it, vi } from "vitest";

import {
  assessHubSourceFreshness,
  finalizeHubCardPoolSourceQuality,
  finalizeHubSectionPayloadSourceQuality,
  sanitizeHubCardPoolSources,
  sanitizeHubTrendSources,
} from "@/lib/hub-source-quality";
import type { CardPool, HomeTrend, ManagedCard } from "@/types/home";

vi.mock("@/lib/source-audit", () => ({
  fetchSourceForAudit: vi.fn(async (url: string) => {
    if (url.includes("missing")) {
      return {
        url,
        reachable: false,
        status: 404,
        text: "",
      };
    }
    if (url.includes("paywalled")) {
      return {
        url,
        reachable: false,
        status: 403,
        text: "",
      };
    }
    return {
      url,
      reachable: true,
      status: 200,
      title: "Body mists gain relevance in 2026",
      description: "Body mists are gaining relevance as lighter scent formats.",
      excerpt:
        "Body mists are gaining relevance as lighter scent formats in 2026.",
    };
  }),
}));

function trend(overrides: Partial<HomeTrend> = {}): HomeTrend {
  return {
    title: "Ribbed & Frosted Glass Vessels",
    description: "Textured and frosted glass vessels for home fragrance.",
    source: "CandleScience",
    imageUrl: "https://example.com/current.jpg",
    imageAlt: "Ribbed vessel",
    slug: "ribbed-frosted-glass-vessels",
    ...overrides,
  };
}

function card(overrides: Partial<ManagedCard> = {}): ManagedCard {
  return {
    ...trend(),
    cardId: "card-1",
    status: "promoted",
    addedAt: "2026-05-18T00:00:00.000Z",
    refreshBatchId: "test",
    refreshType: "seed",
    ...overrides,
  };
}

describe("hub source quality", () => {
  it("adds the surviving primary source URL to visible citations without inventing evidence", () => {
    const primaryUrl = "https://example.com/primary-signal-2026";
    const supportUrl = "https://support.example.com/supporting-signal-2026";

    const sourceOnly = sanitizeHubTrendSources(
      trend({
        sourceUrl: primaryUrl,
        citationUrls: [],
      })
    );
    expect(sourceOnly.sourceUrl).toBe(primaryUrl);
    expect(sourceOnly.citationUrls).toEqual([primaryUrl]);

    const withSupport = sanitizeHubTrendSources(
      trend({
        sourceUrl: primaryUrl,
        citationUrls: [supportUrl],
      })
    );
    expect(withSupport.citationUrls).toEqual([primaryUrl, supportUrl]);

    const alreadyVisible = sanitizeHubTrendSources(
      trend({
        sourceUrl: primaryUrl,
        citationUrls: [supportUrl, primaryUrl],
      })
    );
    expect(alreadyVisible.citationUrls).toEqual([supportUrl, primaryUrl]);
  });

  it("removes clearly pre-2025 hub-card citations, image origins, and proof bullets", () => {
    const staleNiUrl =
      "https://www.nicandlesupplies.co.uk/blogs/news-and-updates/trending-candle-designs-for-2024";
    const candleScienceUrl =
      "https://www.candlescience.com/trending-forward-2024-into-2025/";
    const freshUrl =
      "https://www.candlejarwholesale.com/luxury-candle-packaging-trends-colors-lids-finishes/";
    const staleMisaUrl =
      "https://www.misapack.com/the-ultimate-guide-to-choosing-candle-jars-top-trends-designs-and-selection-tips-for-2024/";

    const result = sanitizeHubTrendSources(
      trend({
        sourceUrl: candleScienceUrl,
        citationUrls: [candleScienceUrl, staleNiUrl, freshUrl, staleMisaUrl],
        alternativeImages: [
          {
            imageUrl: "https://example.com/candlescience.jpg",
            originUrl: candleScienceUrl,
            provider: "test",
          },
          {
            imageUrl: "https://example.com/ni.jpg",
            originUrl: staleNiUrl,
            provider: "test",
          },
          {
            imageUrl: "https://example.com/fresh.jpg",
            originUrl: freshUrl,
            provider: "test",
          },
        ],
        proofSummary: [
          {
            type: "evidence",
            claim: "A 2024-only NI Candle Supplies claim.",
            source: "NI Candle Supplies",
            timestamp: "2024",
          },
          {
            type: "evidence",
            claim: "Fresh stocked vessel proof.",
            source: "NI Candle Supplies",
            timestamp: "2025",
          },
        ],
      }),
      { minFreshnessDate: "2025-01-01" }
    );

    expect(result.sourceUrl).toBe(freshUrl);
    expect(result.citationUrls).toEqual([freshUrl]);
    expect(result.alternativeImages?.map((image) => image.originUrl)).toEqual([
      freshUrl,
    ]);
    expect(result.proofSummary?.map((proof) => proof.timestamp)).toEqual([
      "2025",
    ]);
    expect(result.sourceQualityStatus).toBeUndefined();
  });

  it("promotes the first surviving citation when the primary source is stale", () => {
    const staleUrl = "https://example.com/trending-candle-designs-for-2024";
    const freshUrl =
      "https://www.candlejarwholesale.com/luxury-candle-packaging-trends-colors-lids-finishes/";

    const result = sanitizeHubTrendSources(
      trend({
        source: "Old Source",
        sourceUrl: staleUrl,
        citationUrls: [staleUrl, freshUrl],
      })
    );

    expect(result.sourceUrl).toBe(freshUrl);
    expect(result.source).toBe("CandleJarWholesale");
    expect(result.citationUrls).toEqual([freshUrl]);
  });

  it("keeps older-looking URLs when citation metadata proves freshness for the configured cutoff", () => {
    const updatedUrl = "https://example.com/make-sense-of-scents-2024";

    expect(
      assessHubSourceFreshness({
        url: updatedUrl,
        metadata: {
          url: updatedUrl,
          title: "Make Sense of Scents",
          publishedAt: "2023-08-01T00:00:00.000Z",
          modifiedAt: "2025-07-30T00:00:00.000Z",
          effectiveDate: "2025-07-30T00:00:00.000Z",
        },
        minFreshnessDate: "2025-01-01",
      })
    ).toMatchObject({ stale: false });
  });

  it("does not accept future metadata dates as hub freshness evidence", () => {
    const url =
      "https://www.wgsn.com/en/wgsn-and-coloro-announce-the-colour-of-the-year-2027";

    expect(
      assessHubSourceFreshness({
        url,
        metadata: {
          url,
          title: "WGSN and Coloro announce the Colour of the Year 2027",
          effectiveDate: "2027-01-01T00:00:00.000Z",
        },
        freshnessNow: "2026-06-16T00:00:00.000Z",
      })
    ).toMatchObject({
      stale: true,
      reason: "metadata-after-2026-06-16",
    });
  });

  it("applies the default seven-month freshness cutoff to exact hub dates", () => {
    const staleUrl = "https://example.com/current-trend";
    const freshUrl = "https://example.com/newer-trend";

    expect(
      assessHubSourceFreshness({
        url: staleUrl,
        metadata: {
          url: staleUrl,
          title: "Current trend",
          effectiveDate: "2025-09-30T00:00:00.000Z",
        },
        freshnessNow: "2026-05-27T00:00:00.000Z",
      })
    ).toMatchObject({
      stale: true,
      reason: "metadata-before-2025-10-29",
    });
    expect(
      assessHubSourceFreshness({
        url: freshUrl,
        metadata: {
          url: freshUrl,
          title: "Newer trend",
          effectiveDate: "2025-11-15T00:00:00.000Z",
        },
        freshnessNow: "2026-05-27T00:00:00.000Z",
      })
    ).toMatchObject({ stale: false });
  });

  it("treats implausible parsed dates as unavailable instead of real freshness evidence", () => {
    const mintelStoreUrl =
      "https://store.mintel.com/report/uk-fragrance-market-report";

    expect(
      assessHubSourceFreshness({
        url: mintelStoreUrl,
        metadata: {
          url: mintelStoreUrl,
          title: "UK Fragrance Market Report",
          publishedAt: "1905-07-17T00:00:00.000Z",
          effectiveDate: "1905-07-17T00:00:00.000Z",
        },
      })
    ).toMatchObject({ stale: false });
  });

  it("does not treat stale cached not_found metadata as a hard broken-link signal", () => {
    const missingUrl = "https://example.com/current-looking-2026";

    expect(
      assessHubSourceFreshness({
        url: missingUrl,
        metadata: {
          url: missingUrl,
          title: "Missing source",
          effectiveDate: "2026-01-01T00:00:00.000Z",
          fetchStatus: "not_found",
        },
      })
    ).toMatchObject({
      stale: false,
    });
  });

  it("keeps a current citation image even when cached metadata has a stale not_found status", () => {
    const currentUrl = "https://example.com/current-looking-2026";
    const result = sanitizeHubTrendSources(
      trend({
        imageUrl: "https://example.com/current-looking-2026.jpg",
        sourceUrl: currentUrl,
        citationUrls: [currentUrl],
        citationMetadata: [
          {
            url: currentUrl,
            canonicalUrl: currentUrl,
            title: "Current looking 2026",
            fetchStatus: "not_found",
          },
        ],
        alternativeImages: [
          {
            imageUrl: "https://example.com/current-looking-2026.jpg",
            originUrl: currentUrl,
            provider: "test",
          },
        ],
      })
    );

    expect(result.imageUrl).toBe("https://example.com/current-looking-2026.jpg");
    expect(result.alternativeImages?.map((image) => image.imageUrl)).toEqual([
      "https://example.com/current-looking-2026.jpg",
    ]);
  });


  it("derives the visible source label from the primary URL domain", () => {
    const pinterestUrl =
      "https://newsroom.pinterest.com/en-gb/post/pinterest-predicts-2026";

    const result = sanitizeHubTrendSources(
      trend({
        source: "Cosmetics Business",
        sourceUrl: pinterestUrl,
        citationUrls: [pinterestUrl],
        citationMetadata: [
          {
            url: pinterestUrl,
            source: "Cosmetics Business",
            title: "Pinterest Predicts 2026",
            effectiveDate: "2026-01-01T00:00:00.000Z",
          },
        ],
      })
    );

    expect(result.source).toBe("Pinterest Newsroom");
  });

  it("preserves a readable source label when it matches the primary URL domain", () => {
    const homesUrl =
      "https://www.homesandgardens.com/interior-design/color-trends-2026";

    const result = sanitizeHubTrendSources(
      trend({
        source: "Homes & Gardens",
        sourceUrl: homesUrl,
        citationUrls: [homesUrl],
        citationMetadata: [
          {
            url: homesUrl,
            source: "Homes & Gardens",
            title: "Color trends 2026",
            effectiveDate: "2026-01-01T00:00:00.000Z",
          },
        ],
      })
    );

    expect(result.source).toBe("Homes & Gardens");
  });

  it("removes generic category and event pages while preserving specific product evidence exceptions", () => {
    expect(
      assessHubSourceFreshness({
        url: "https://www.cowshed.com/collections/home-fragrance",
      })
    ).toMatchObject({
      stale: true,
      reason: "generic-category-used-as-source",
    });
    expect(
      assessHubSourceFreshness({
        url: "https://www.mintel.com/insights/events/the-future-of-fragrance-from-endurance-to-emotional-value/",
      })
    ).toMatchObject({
      stale: true,
      reason: "landing-or-event-used-as-source",
    });
    expect(
      assessHubSourceFreshness({
        url: "https://neomwellbeing.com/collections/diffuser-refills",
      })
    ).toMatchObject({ stale: false });
    expect(
      assessHubSourceFreshness({
        url: "https://www.candlescience.com/trending-forward-2024-into-2025/",
      })
    ).toMatchObject({
      stale: true,
      reason: "mixed-old-year-framing",
    });
    expect(
      assessHubSourceFreshness({
        url: "https://coveteur.com/_next/image?url=https%3A%2F%2Fassets.coveteur.com%2Fwp-content%2Fuploads%2F2026%2F02%2F64964721.png&w=1080&q=75",
      })
    ).toMatchObject({
      stale: true,
      reason: "direct-asset-used-as-source",
    });
  });

  it("removes the known stale NI Candle article even when it only appears as an image origin", () => {
    const staleNiUrl =
      "https://www.nicandlesupplies.co.uk/blogs/news-and-updates/trending-candle-designs-for-2024";
    const result = sanitizeHubTrendSources(
      trend({
        sourceUrl: undefined,
        citationUrls: [],
        alternativeImages: [
          {
            imageUrl: "https://example.com/stale-ni.jpg",
            originUrl: staleNiUrl,
            provider: "test",
          },
          {
            imageUrl: "https://example.com/current.jpg",
            originUrl:
              "https://www.nicandlesupplies.co.uk/products/20cl-private-label-finished-candle-frosted",
            provider: "test",
          },
        ],
      })
    );

    expect(result.alternativeImages?.map((image) => image.imageUrl)).toEqual([
      "https://example.com/current.jpg",
    ]);
    expect(result.sourceQualityStatus).toBeUndefined();
  });

  it("removes standalone alternative-image origins with clearly stale provenance", () => {
    const result = sanitizeHubTrendSources(
      trend({
        sourceUrl: "https://example.com/current-2025-report",
        citationUrls: ["https://example.com/current-2025-report"],
        alternativeImages: [
          {
            imageUrl: "https://example.com/stale-origin.jpg",
            originUrl: "https://example.com/luxury-candle-design-trends-2024/",
            provider: "test",
          },
          {
            imageUrl: "https://example.com/direct-asset.jpg",
            originUrl: "https://cdn.example.com/uploads/2024/asset.jpg",
            provider: "test",
          },
          {
            imageUrl: "https://example.com/current-direct-asset.jpg",
            originUrl: "https://cdn.example.com/uploads/2026/asset.jpg",
            provider: "test",
          },
          {
            imageUrl: "https://example.com/current.jpg",
            originUrl: "https://example.com/current-2025-report",
            provider: "test",
          },
        ],
      })
    );

    expect(result.alternativeImages?.map((image) => image.imageUrl)).toEqual([
      "https://example.com/current.jpg",
    ]);
  });

  it("hides promoted cards only when stale-source removal leaves no source evidence", () => {
    const staleOnly = "https://example.com/trends-for-2024";
    const pool: CardPool = {
      sectionMeta: {
        id: "vessel-packaging",
        title: "Vessel & Packaging",
        subtitle: "Packaging signals",
        variant: "default",
      },
      cards: [
        card({
          cardId: "stale",
          sourceUrl: staleOnly,
          citationUrls: [staleOnly],
        }),
        card({
          cardId: "manual-blank",
          title: "Manual blank",
          sourceUrl: undefined,
          citationUrls: [],
        }),
      ],
    };

    const result = sanitizeHubCardPoolSources(pool, {
      demoteEmptyCards: true,
    });

    expect(result.cards.find((item) => item.cardId === "stale")?.status).toBe(
      "hidden"
    );
    expect(
      result.cards.find((item) => item.cardId === "manual-blank")?.status
    ).toBe("promoted");
  });

  it("drops client-excluded M&S and White Lotus cards from client-visible pools", () => {
    const pool: CardPool = {
      sectionMeta: {
        id: "product-trends",
        title: "Product Trends",
        subtitle: "Product signals",
        variant: "default",
      },
      cards: [
        card({
          cardId: "ms-product",
          title: "M&S x Kelly Hoppen No.1 Ceramic Range",
          slug: "ms-kelly-hoppen-no-1-ceramic-range",
        }),
        card({
          cardId: "white-lotus",
          title: "White Lotus Thai Resort Mood",
          slug: "white-lotus-thai-resort-mood",
        }),
        card({
          cardId: "strategic-context",
          title: "Refillable Vessel Systems",
          slug: "refillable-vessel-systems",
          whyItMatters:
            "A credible refill range remains relevant to buyers at M&S and Next.",
        }),
      ],
    };

    const result = sanitizeHubCardPoolSources(pool, {
      dropClientExcludedTrends: true,
    });

    expect(result.cards.map((item) => item.cardId)).toEqual([
      "strategic-context",
    ]);
  });

  it("preserves manually uploaded local images during source-quality cleanup", () => {
    const staleUrl = "https://example.com/trends-for-2024";
    const freshUrl =
      "https://www.beautyindependent.com/story/barrier-first-beauty-2026";
    const uploadedUrl =
      "/uploads/trend-images/user-1/beauty/sustained-themes/card-1/upload.png";

    const result = sanitizeHubTrendSources(
      trend({
        imageUrl: uploadedUrl,
        imagePinned: true,
        sourceUrl: freshUrl,
        citationUrls: [freshUrl, staleUrl],
        alternativeImages: [
          {
            imageUrl: uploadedUrl,
            originUrl: uploadedUrl,
            provider: "upload",
          },
          {
            imageUrl: "https://example.com/stale-image.jpg",
            originUrl: staleUrl,
            provider: "test",
          },
        ],
      })
    );

    expect(result.imageUrl).toBe(uploadedUrl);
    expect(result.imagePinned).toBe(true);
    expect(result.alternativeImages?.map((image) => image.imageUrl)).toContain(
      uploadedUrl
    );
  });

  it("finalizes card pools by removing 404 sources and stripping unsupported exact claim atoms", async () => {
    const goodUrl = "https://example.com/body-mist-2026";
    const missingUrl = "https://example.com/missing-2026";
    const pool: CardPool = {
      sectionMeta: {
        id: "fragrance",
        title: "Fragrance",
        subtitle: "Fragrance signals",
        variant: "default",
      },
      cards: [
        card({
          cardId: "body-mist",
          title: "Body Mist Momentum",
          description:
            "Body mists are gaining relevance. Growth reached +107% and Sol de Janeiro ranked first.",
          sourceUrl: missingUrl,
          citationUrls: [missingUrl, goodUrl],
          alternativeImages: [
            {
              imageUrl: "https://example.com/missing.jpg",
              originUrl: missingUrl,
              provider: "test",
            },
          ],
        }),
      ],
    };

    const result = await finalizeHubCardPoolSourceQuality(pool, {
      enabled: true,
      demoteEmptyCards: true,
    });

    const finalized = result.cards[0];
    expect(finalized.sourceUrl).toBe(goodUrl);
    expect(finalized.citationUrls).toEqual([goodUrl]);
    expect(finalized.alternativeImages).toEqual([]);
    expect(finalized.description).toBe("Body mists are gaining relevance.");
  });

  it("finalizes card pools by removing image origins with cached not-found metadata", async () => {
    const goodUrl = "https://example.com/body-mist-2026";
    const missingOrigin = "https://example.com/missing-origin-2026";
    const pool: CardPool = {
      sectionMeta: {
        id: "fragrance",
        title: "Fragrance",
        subtitle: "Fragrance signals",
        variant: "default",
      },
      cards: [
        card({
          cardId: "body-mist",
          title: "Body Mist Momentum",
          sourceUrl: goodUrl,
          citationUrls: [goodUrl],
          citationMetadata: [
            {
              url: goodUrl,
              title: "Body mist source",
              effectiveDate: "2026-01-01T00:00:00.000Z",
              fetchStatus: "resolved",
            },
            {
              url: missingOrigin,
              title: "Missing image origin",
              effectiveDate: "2026-01-01T00:00:00.000Z",
              fetchStatus: "not_found",
            },
          ],
          alternativeImages: [
            {
              imageUrl: "https://example.com/missing-origin.jpg",
              originUrl: missingOrigin,
              provider: "test",
            },
            {
              imageUrl: "https://example.com/good-origin.jpg",
              originUrl: goodUrl,
              provider: "test",
            },
          ],
        }),
      ],
    };

    const result = await finalizeHubCardPoolSourceQuality(pool, {
      enabled: true,
      demoteEmptyCards: true,
    });

    expect(result.cards[0].alternativeImages?.map((image) => image.imageUrl)).toEqual([
      "https://example.com/good-origin.jpg",
    ]);
  });

  it("does not strip exact claims when a plausible paywalled source may support them", async () => {
    const readableUrl = "https://example.com/body-mist-2026";
    const paywalledUrl = "https://example.com/paywalled-body-mist-report-2026";
    const pool: CardPool = {
      sectionMeta: {
        id: "fragrance",
        title: "Fragrance",
        subtitle: "Fragrance signals",
        variant: "default",
      },
      cards: [
        card({
          cardId: "body-mist",
          title: "Body Mist Momentum",
          description:
            "Body mists are gaining relevance. Growth reached +107% and Sol de Janeiro ranked first.",
          sourceUrl: readableUrl,
          citationUrls: [readableUrl, paywalledUrl],
        }),
      ],
    };

    const result = await finalizeHubCardPoolSourceQuality(pool, {
      enabled: true,
      demoteEmptyCards: true,
    });

    const finalized = result.cards[0];
    expect(finalized.citationUrls).toEqual([readableUrl, paywalledUrl]);
    expect(finalized.description).toBe(
      "Body mists are gaining relevance. Growth reached +107% and Sol de Janeiro ranked first."
    );
  });

  it("finalizes hub section payloads through the same production card-pool gate", async () => {
    const staleUrl = "https://example.com/home-fragrance-trends-2024";
    const freshUrl = "https://example.com/home-fragrance-trends-2026";

    const result = await finalizeHubSectionPayloadSourceQuality(
      {
        id: "vessel-packaging",
        title: "Vessel Packaging",
        subtitle: "Signals",
        variant: "default",
        trends: [
          trend({
            title: "Stale only",
            slug: "stale-only",
            sourceUrl: staleUrl,
            citationUrls: [staleUrl],
          }),
          trend({
            title: "Fresh",
            slug: "fresh",
            sourceUrl: freshUrl,
            citationUrls: [freshUrl],
          }),
        ],
      },
      {
        dropEmptyTrends: true,
        enabled: false,
      }
    );

    expect(result.trends.map((item) => item.slug)).toEqual(["fresh"]);
  });
});
