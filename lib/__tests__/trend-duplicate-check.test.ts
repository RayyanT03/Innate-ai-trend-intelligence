import { beforeEach, describe, expect, it, vi } from "vitest";

const anthropicMock = vi.hoisted(() => ({
  create: vi.fn(),
}));

vi.mock("@anthropic-ai/sdk", () => ({
  default: function Anthropic() {
    return {
      messages: {
        create: anthropicMock.create,
      },
    };
  },
}));

import {
  deterministicDuplicateDecision,
  filterDuplicateTrendCandidates,
  normalizeTrendSlug,
} from "@/lib/trend-duplicate-check";
import type { HomeTrend, ManagedCard } from "@/types/home";

function trend(title: string, description = `${title} description`): HomeTrend {
  return {
    title,
    description,
    source: "Research",
    imageUrl: "https://example.com/image.jpg",
    imageAlt: title,
    slug: normalizeTrendSlug(title),
  };
}

function card(
  title: string,
  status: ManagedCard["status"] = "promoted"
): ManagedCard {
  return {
    ...trend(title),
    cardId: `card-${normalizeTrendSlug(title)}`,
    status,
    addedAt: "2026-05-06T00:00:00.000Z",
    refreshBatchId: "seed",
    refreshType: "seed",
  };
}

describe("trend duplicate check", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.ANTHROPIC_API_KEY = "test-key";
  });

  it("normalizes titles to stable slugs", () => {
    expect(normalizeTrendSlug("Velvet & Shadow")).toBe("velvet-and-shadow");
  });

  it("rejects exact slug duplicates deterministically", async () => {
    const result = await filterDuplicateTrendCandidates({
      trends: [trend("Mood Architecture")],
      existingCards: [card("Mood Architecture")],
      useAnthropic: false,
    });

    expect(result.accepted).toHaveLength(0);
    expect(result.rejected.map((item) => item.title)).toEqual([
      "Mood Architecture",
    ]);
    expect(result.decisions[0]).toMatchObject({
      verdict: "duplicate",
      source: "deterministic",
    });
  });

  it("rejects too-similar duplicate candidates before calling Anthropic", async () => {
    const result = await filterDuplicateTrendCandidates({
      trends: [
        trend("Cold Mineral Light", "Icy mineral palettes and cold clarity."),
        trend("Cold Mineral Light Palette", "Icy mineral palettes and cold clarity."),
      ],
      existingCards: [],
      useAnthropic: true,
    });

    expect(result.accepted.map((item) => item.title)).toEqual([
      "Cold Mineral Light",
    ]);
    expect(result.rejected.map((item) => item.title)).toEqual([
      "Cold Mineral Light Palette",
    ]);
    expect(anthropicMock.create).not.toHaveBeenCalled();
  });

  it("uses Anthropic to reject material duplicates that deterministic checks keep", async () => {
    anthropicMock.create.mockResolvedValueOnce({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            decisions: [
              {
                candidateId: "velvet-and-shadow",
                verdict: "too_similar",
                duplicateOf: "card-velvet-opulence",
                confidence: 0.9,
                reason: "Same opulent dark velvet interiors signal.",
              },
            ],
          }),
        },
      ],
    });

    const result = await filterDuplicateTrendCandidates({
      trends: [
        trend(
          "Velvet & Shadow",
          "Dark tactile fabric and shadow-rich decorative rooms."
        ),
      ],
      existingCards: [
        card(
          "Velvet Opulence",
          "promoted"
        ),
      ],
    });

    expect(result.accepted).toHaveLength(0);
    expect(result.rejected.map((item) => item.title)).toEqual([
      "Velvet & Shadow",
    ]);
    expect(result.decisions[0]).toMatchObject({
      verdict: "too_similar",
      source: "anthropic",
    });
  });

  it("keeps deterministic uniques if the Anthropic duplicate check fails", async () => {
    anthropicMock.create.mockRejectedValueOnce(new Error("model unavailable"));

    const result = await filterDuplicateTrendCandidates({
      trends: [trend("Unexpected Glass Finishes")],
      existingCards: [card("Mood Architecture")],
    });

    expect(result.accepted.map((item) => item.title)).toEqual([
      "Unexpected Glass Finishes",
    ]);
    expect(result.rejected).toHaveLength(0);
    expect(result.decisions[0]).toMatchObject({
      verdict: "unique",
      source: "fallback",
    });
  });

  it("exposes deterministic decisions for direct helper callers", () => {
    expect(
      deterministicDuplicateDecision(
        {
          id: "candidate",
          title: "Barrier First Beauty",
          slug: "barrier-first-beauty",
        },
        [
          {
            id: "existing",
            title: "Barrier-First Beauty",
            slug: "barrier-first-beauty",
          },
        ]
      )
    ).toMatchObject({
      verdict: "duplicate",
      duplicateOf: "existing",
    });
  });
});
