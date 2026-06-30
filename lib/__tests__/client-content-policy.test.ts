import { describe, expect, it } from "vitest";

import {
  clientContentExclusionReasonForNotificationSource,
  clientContentExclusionReasonForTrendLike,
  isClientContentExcludedNotificationMatch,
} from "@/lib/client-content-policy";

describe("client content policy", () => {
  it("excludes trend cards centered on known M&S product/corporate material", () => {
    expect(
      clientContentExclusionReasonForTrendLike({
        title: "M&S x Kelly Hoppen No.1 Ceramic Range",
        imageUrl:
          "https://assets.digitalcontent.marksandspencer.app/images/No-1-Fragrance-Lidded-Ceramic-Candle-400g",
      })
    ).toBe("client-known-ms-product-or-corporate");

    expect(
      clientContentExclusionReasonForTrendLike({
        title: "Object Permanence",
        whyItMatters:
          "A premium vessel story remains relevant to buyers at M&S and Next.",
      })
    ).toBeNull();
  });

  it("excludes White Lotus-centered cards without banning wider escape-trend language", () => {
    expect(
      clientContentExclusionReasonForTrendLike({
        title: "White Lotus Thai Resort Mood",
        slug: "white-lotus-thai-resort-mood",
      })
    ).toBe("white-lotus-overindexed");

    expect(
      clientContentExclusionReasonForTrendLike({
        title: "The Elsewhere Interior",
        description:
          "Pop-culture resort escapism is one supporting signal among several.",
      })
    ).toBeNull();
  });

  it("excludes M&S notification sources and excluded notification targets", () => {
    expect(
      clientContentExclusionReasonForNotificationSource({
        sourceName: "TheIndustry.beauty",
        title: "M&S boss pay cut by £3 million following cyber attack",
        articleUrl: "https://theindustry.beauty/ms-boss-pay-cut",
        normalizedUrl: "https://theindustry.beauty/ms-boss-pay-cut",
        description: "A corporate M&S update.",
      })
    ).toBe("client-known-ms-notification-source");

    expect(
      isClientContentExcludedNotificationMatch({
        category: "home",
        slug: "white-lotus-thai-resort-mood",
        trendTitle: "White Lotus Thai Resort Mood",
        score: 20,
        matchedTerms: [],
        insertionPath: "newsMedia.items[0]",
        quality: {
          accepted: true,
          decisions: [],
          finalVisibleSourceCount: 3,
        },
      })
    ).toBe(true);
  });
});
