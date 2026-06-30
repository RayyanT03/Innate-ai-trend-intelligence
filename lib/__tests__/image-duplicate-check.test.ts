import { describe, expect, it } from "vitest";

import { getCuratedDefaultImageUrl } from "@/lib/image-quality-defaults";
import { resolveDuplicateTrendImages } from "@/lib/image-duplicate-check";
import { getImageIdentityKey } from "@/lib/image-url-identity";
import type { HomeTrend, ManagedCard } from "@/types/home";

function trend(
  title: string,
  imageUrl: string,
  alternativeImages: HomeTrend["alternativeImages"] = []
): HomeTrend {
  return {
    title,
    description: `${title} description`,
    source: "Research",
    imageUrl,
    imageAlt: title,
    slug: title.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    alternativeImages,
  };
}

function card(
  title: string,
  imageUrl: string,
  status: ManagedCard["status"] = "promoted"
): ManagedCard {
  return {
    ...trend(title, imageUrl),
    cardId: `card-${title}`,
    status,
    addedAt: "2026-05-08T00:00:00.000Z",
    refreshBatchId: "seed",
    refreshType: "seed",
  };
}

describe("image duplicate check", () => {
  it("normalizes querystring variants to the same image identity", () => {
    expect(
      getImageIdentityKey("https://images.example.com/path/photo.jpg?w=800")
    ).toBe(getImageIdentityKey("https://images.example.com/path/photo.jpg?q=90"));
  });

  it("swaps a duplicate primary image to the first non-duplicate alternative", () => {
    const result = resolveDuplicateTrendImages({
      existingCards: [
        card("Existing", "https://images.example.com/cards/shared.jpg?w=800"),
      ],
      trends: [
        trend("Candidate", "https://images.example.com/cards/shared.jpg?q=90", [
          {
            imageUrl: "https://images.example.com/cards/fresh.jpg",
            originUrl: "https://source.example.com/fresh",
            provider: "test",
          },
        ]),
      ],
    });

    expect(result.rejected).toHaveLength(0);
    expect(result.accepted[0].imageUrl).toBe(
      "https://images.example.com/cards/fresh.jpg"
    );
    expect(result.accepted[0].sourceUrl).toBe("https://source.example.com/fresh");
    expect(result.accepted[0].citationUrls).toEqual([
      "https://source.example.com/fresh",
    ]);
    expect(result.decisions[0]).toMatchObject({
      action: "swapped",
      duplicateOfTitle: "Existing",
    });
  });

  it("uses the curated fallback when no non-duplicate alternative is available", () => {
    const fallbackImageUrl = getCuratedDefaultImageUrl("home");
    const candidate = {
      ...trend("Candidate", "https://example.com/default.png", [
        {
          imageUrl: fallbackImageUrl,
          originUrl: fallbackImageUrl,
          provider: "curated-default",
        },
      ]),
      sourceUrl: "https://source.example.com/article",
    };
    const result = resolveDuplicateTrendImages({
      existingCards: [card("Existing", "https://example.com/default.png")],
      trends: [candidate],
    });

    expect(result.accepted).toHaveLength(1);
    expect(result.accepted[0].imageUrl).toBe(fallbackImageUrl);
    expect(result.accepted[0].sourceUrl).toBe(
      "https://source.example.com/article"
    );
    expect(result.rejected).toHaveLength(0);
    expect(result.decisions[0]).toMatchObject({
      action: "fallback",
      duplicateOfTitle: "Existing",
      chosenImageUrl: fallbackImageUrl,
    });
  });

  it("allows curated fallback reuse across active cards", () => {
    const fallbackImageUrl = getCuratedDefaultImageUrl("beauty");
    const result = resolveDuplicateTrendImages({
      existingCards: [card("Existing", fallbackImageUrl)],
      trends: [trend("Candidate", fallbackImageUrl)],
    });

    expect(result.accepted.map((item) => item.title)).toEqual(["Candidate"]);
    expect(result.accepted[0].imageUrl).toBe(fallbackImageUrl);
    expect(result.rejected).toHaveLength(0);
    expect(result.decisions).toHaveLength(0);
  });

  it("ignores hidden cards when building active duplicate references", () => {
    const result = resolveDuplicateTrendImages({
      existingCards: [
        card("Hidden Existing", "https://example.com/hidden.png", "hidden"),
      ],
      trends: [trend("Candidate", "https://example.com/hidden.png")],
    });

    expect(result.accepted.map((item) => item.title)).toEqual(["Candidate"]);
    expect(result.rejected).toHaveLength(0);
  });
});
