import { describe, expect, it, vi } from "vitest";
import type { HomeTrend, TrendImage } from "@/types/home";
import { mergeHydratedMediaPreservingCanonicalEvidence } from "@/lib/trend-pipeline/providers/home-sustained-postprocess";
import {
  finalizeSharedAgentSdkHubSection,
  type SharedAgentTrend,
} from "@/lib/trend-pipeline/providers/shared-agent-sdk-hub";

vi.mock("@/lib/trend-pipeline/providers/citation-image-hydration", () => ({
  hydrateCitationImagesWithSummary: vi.fn(async () => ({
    imagesByTrendName: new Map([
      [
        "Sanctuary Rituals",
        {
          heroImageUrl: "https://cdn.innate.test/canonical-hero.jpg",
          heroImageOriginUrl:
            "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/",
          citationImages: [
            {
              citationUrl:
                "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/",
              imageUrl: "https://cdn.innate.test/canonical-hero.jpg",
              originUrl:
                "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/",
              ok: true,
              strongVerified: true,
            },
          ],
        },
      ],
    ]),
    summary: {
      totalImages: 1,
      validImages: 1,
      strongVerifiedImages: 1,
      citationsWithValidImage: 1,
      citationsWithStrongImage: 1,
      totalTrends: 1,
      totalCitations: 3,
      trendsWithHeroImage: 1,
      trendSummaries: [],
    },
  })),
}));

vi.mock("@/lib/image-sourcing", () => ({
  sourceImagesForTrends: vi.fn(async (trends: HomeTrend[]) =>
    trends.map((trend) => ({
      ...trend,
      source: "Non Canonical Source",
      sourceUrl: "https://www.dwell.com/article/non-canonical-origin",
      citationUrls: ["https://www.dwell.com/article/non-canonical-origin"],
      imageUrl: "https://example.com/fallback.jpg",
      alternativeImages: [
        {
          imageUrl: "https://example.com/fallback.jpg",
          originUrl: "https://www.dwell.com/article/non-canonical-origin",
          provider: "perplexity",
        },
        {
          imageUrl: "https://cdn.innate.test/canonical-hero.jpg",
          originUrl:
            "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/",
          provider: "perplexity",
        },
      ],
    }))
  ),
}));

vi.mock("@/lib/source-verification", () => ({
  headValidateAgentSdkUrls: vi.fn(async (section) => section),
}));

function buildTrend(trend: SharedAgentTrend, index: number, hydrated: {
  heroImageUrl: string | null;
  heroImageOriginUrl: string | null;
  citationImages: Array<{ citationUrl: string; imageUrl: string }>;
} | null): HomeTrend {
  const citationUrls = trend.evidence
    .map((item) => item.url)
    .filter((url): url is string => Boolean(url));
  const alternativeImages: TrendImage[] = (hydrated?.citationImages || []).map(
    (image) => ({
      imageUrl: image.imageUrl,
      originUrl: image.citationUrl,
      provider: "claude-agent-sdk",
    })
  );
  return {
    title: trend.trend_name,
    description: trend.summary,
    source: trend.evidence[0]?.source || "Trend Bible",
    imageUrl: hydrated?.heroImageUrl || "https://example.com/missing-image.jpg",
    imageAlt: `${trend.trend_name} visual`,
    slug: "sanctuary-rituals",
    sourceUrl: citationUrls[0],
    citationUrls,
    alternativeImages,
    whyItMatters: trend.so_what,
    retailerLens: [],
    horizon: "2026-2028",
    confidence: "High",
    proofSummary: [],
    notesForDeepDive: trend.summary,
    rankWithinCategory: index + 1,
  };
}

function buildAgentTrend(index: number): SharedAgentTrend {
  return {
    trend_name: index === 0 ? "Sanctuary Rituals" : `Trend ${index + 1}`,
    summary: "A grounded sanctuary trend.",
    evidence: [
      {
        source: "Trend Bible",
        url: "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/",
        date: "2026-01-01",
        finding: "Macro interiors shift toward sanctuary rituals.",
      },
      {
        source: "Trend Bible",
        url: "https://www.trendbible.com/wellness-trends-the-great-rest-revolution/",
        date: "2026-01-02",
        finding: "Rest and wellbeing rituals are shaping home choices.",
      },
      {
        source: "Mintel",
        url: "https://store.mintel.com/report/uk-aircare-market-report",
        date: "2026-01-03",
        finding: "Consumers seek ritualized home scent experiences.",
      },
    ],
    temporal_tier: "SUSTAINED",
    category: "Home",
    hub: "HOME",
    retailer_tags: ["M&S"],
    confidence: "HIGH",
    so_what: "The brand should frame fragrance as a ritual object.",
  };
}

describe("shared Agent SDK hub finalizer", () => {
  it("preserves canonical evidence while allowing image fallback and debug tracing", async () => {
    const agentTrends = Array.from({ length: 5 }, (_, index) =>
      buildAgentTrend(index)
    );

    const result = await finalizeSharedAgentSdkHubSection({
      agentTrends,
      model: "claude-sonnet-4-6",
      sectionId: "sustained",
      sectionTitle: "Sustained Trends - Interior & Lifestyle",
      sectionSubtitle: "Home Interior Macro Trends 2026-2028",
      sectionVariant: "default",
      sourceCategory: "home",
      buildTrendFromAgentTrend: buildTrend,
      mergeFallbackHydration: mergeHydratedMediaPreservingCanonicalEvidence,
      imageHydration: { enabled: true, repairOrder: ["agent", "webfetch"] },
      includeDebug: true,
    });

    expect(result.sectionData.trends).toHaveLength(5);
    expect(result.sectionData.trends[0].sourceUrl).toBe(
      "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/"
    );
    expect(result.sectionData.trends[0].citationUrls).toEqual([
      "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/",
      "https://www.trendbible.com/wellness-trends-the-great-rest-revolution/",
      "https://store.mintel.com/report/uk-aircare-market-report",
    ]);
    expect(result.sectionData.trends[0].imageUrl).toBe(
      "https://cdn.innate.test/canonical-hero.jpg"
    );
    const debug = result.debug as
      | { agentHydration?: unknown; evidenceDiffs?: unknown[] }
      | undefined;
    expect(debug?.agentHydration).toBeTruthy();
    expect(debug?.evidenceDiffs?.[0]).toEqual(
      {
        title: "Sanctuary Rituals",
        canonicalSourceUrl:
          "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/",
        finalSourceUrl:
          "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/",
        canonicalCitationUrls: [
          "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/",
          "https://www.trendbible.com/wellness-trends-the-great-rest-revolution/",
          "https://store.mintel.com/report/uk-aircare-market-report",
        ],
        finalCitationUrls: [
          "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/",
          "https://www.trendbible.com/wellness-trends-the-great-rest-revolution/",
          "https://store.mintel.com/report/uk-aircare-market-report",
        ],
        canonicalAlternativeImageOrigins: [
          "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/",
        ],
        finalAlternativeImageOrigins: [
          "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/",
        ],
      }
    );
    expect(debug?.evidenceDiffs).toHaveLength(5);
  });

  it("applies curated primary fallbacks before schema validation when incremental image hydration is disabled", async () => {
    const result = await finalizeSharedAgentSdkHubSection({
      agentTrends: Array.from({ length: 5 }, (_, index) =>
        buildAgentTrend(index)
      ),
      model: "claude-sonnet-4-6",
      sectionId: "sustained",
      sectionTitle: "Sustained Trends - Interior & Lifestyle",
      sectionSubtitle: "Home Interior Macro Trends 2026-2028",
      sectionVariant: "default",
      sourceCategory: "home",
      buildTrendFromAgentTrend: (trend, index, hydrated) => ({
        ...buildTrend(trend, index, hydrated),
        imageUrl: "",
        alternativeImages: [],
      }),
      mergeFallbackHydration: (canonicalTrend) => canonicalTrend,
      imageHydration: { enabled: false },
    });

    expect(result.sectionData.trends[0].imageUrl).toMatch(
      /^\/images\/defaults\/innate-home-fallback-/
    );
    expect(result.sectionData.trends[0].citationUrls).toHaveLength(3);
  });
});
