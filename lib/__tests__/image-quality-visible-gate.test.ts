import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@anthropic-ai/sdk", () => {
  class FakeAnthropic {
    messages = {
      create: vi.fn(async () => {
        throw new Error("Anthropic.messages.create called from a cache-only test");
      }),
    };
  }
  return { default: FakeAnthropic, Anthropic: FakeAnthropic };
});

import {
  verifyCardPoolImagesForVisibility,
  verifyTrendImagesForVisibility,
} from "@/lib/image-quality-visible-gate";
import {
  getCuratedDefaultImageUrl,
  urlHash,
  type ImageQualityCache,
} from "@/lib/image-quality-verifier";
import type { CardPool, ManagedCard } from "@/types/home";

const MODEL = "claude-haiku-4-5-20251001";

function goodCache(url: string): ImageQualityCache {
  return {
    [urlHash(url)]: {
      verdict: {
        is_low_quality: false,
        quality_score: 91,
        primary_reason: "none",
        details: "",
        flags: [],
      },
      classified_at: "2026-05-18T00:00:00Z",
      model: MODEL,
      attempt: "url",
    },
  };
}

function card(overrides: Partial<ManagedCard> = {}): ManagedCard {
  return {
    title: "UK EPR Eco-Modulation Packaging Inflection",
    description: "desc",
    source: "Swiftpak",
    sourceUrl: "https://swiftpak.co.uk/epr",
    imageUrl: "https://swiftpak.imgix.net/uploads/menu/supatakx2.png?w=500",
    imageAlt: "alt",
    slug: "uk-epr-eco-modulation-packaging-inflection",
    cardId: "card-1",
    status: "pending",
    addedAt: "2026-05-18T00:00:00Z",
    refreshBatchId: "batch",
    refreshType: "incremental",
    alternativeImages: [
      {
        imageUrl: "https://swiftpak.imgix.net/uploads/menu/supatakx2.png?w=500",
        originUrl: "https://swiftpak.co.uk/epr",
        provider: "rejected-primary-curated-default-used",
      },
      {
        imageUrl:
          "https://s3-eu-west-2.amazonaws.com/swiftpak/uploads/insights/extended-producer-responsibility/Recycling-symbol.JPG",
        originUrl: "https://swiftpak.co.uk/epr",
        provider: "perplexity",
      },
    ],
    ...overrides,
  };
}

describe("image-quality visible gate", () => {
  beforeEach(() => {
    process.env.ANTHROPIC_API_KEY = "test-key-placeholder";
  });

  it("never promotes a rejected-primary audit image and selects the verified alternative", async () => {
    const goodUrl =
      "https://s3-eu-west-2.amazonaws.com/swiftpak/uploads/insights/extended-producer-responsibility/Recycling-symbol.JPG";
    const result = await verifyTrendImagesForVisibility([card()], {
      hub: "home",
      sectionId: "vessel-packaging",
      cache: goodCache(goodUrl),
    });

    expect(result.trends[0].imageUrl).toBe(goodUrl);
    expect(result.decisions[0]).toMatchObject({
      changed: true,
      skippedRejectedPrimaryAudit: true,
      modelCalls: 0,
      cacheHits: 1,
    });
    expect(result.trends[0].alternativeImages?.[0]).toMatchObject({
      imageUrl: "https://swiftpak.imgix.net/uploads/menu/supatakx2.png?w=500",
      provider: "rejected-primary-curated-default-used",
    });
  });

  it("uses the curated default when every available candidate is rejected-primary audit", async () => {
    const onlyAudit = card({
      alternativeImages: [
        {
          imageUrl: "https://swiftpak.imgix.net/uploads/menu/supatakx2.png?w=500",
          originUrl: "https://swiftpak.co.uk/epr",
          provider: "rejected-primary-curated-default-used",
        },
      ],
    });
    const result = await verifyTrendImagesForVisibility([onlyAudit], {
      hub: "home",
      sectionId: "vessel-packaging",
      cache: {},
    });

    expect(result.trends[0].imageUrl).toBe(getCuratedDefaultImageUrl("home"));
    expect(result.decisions[0]).toMatchObject({
      chosenRole: "audit-default",
      changed: true,
      skippedRejectedPrimaryAudit: true,
      modelCalls: 0,
    });
  });

  it("can gate only the cards that are about to become visible in a pool", async () => {
    const goodUrl =
      "https://s3-eu-west-2.amazonaws.com/swiftpak/uploads/insights/extended-producer-responsibility/Recycling-symbol.JPG";
    const untouched = card({
      cardId: "card-2",
      title: "Untouched",
      imageUrl: "https://example.com/untouched.jpg",
      alternativeImages: [],
    });
    const pool: CardPool = {
      sectionMeta: {
        id: "vessel-packaging",
        title: "Vessel Packaging",
        subtitle: "",
        variant: "default",
      },
      cards: [card(), untouched],
      imageQualityCache: goodCache(goodUrl),
    };

    const result = await verifyCardPoolImagesForVisibility(pool, {
      hub: "home",
      sectionId: "vessel-packaging",
      onlyCardIds: ["card-1"],
    });

    expect(result.pool.cards[0].imageUrl).toBe(goodUrl);
    expect(result.pool.cards[1]).toBe(untouched);
    expect(result.decisions).toHaveLength(1);
  });
});
