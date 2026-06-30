import { describe, expect, it } from "vitest";

import type { TrendImage } from "@/types/home";
import {
  applyTrendSupportBackfillToTrend,
  buildCategoryTrendSupportQuery,
  buildTrendSupportBackfillManifest,
  dedupeDeepDiveImages,
  extractInterestingMetricsFromClaim,
} from "@/lib/home-category-deep-dive-builder";
import type { HomeTrend } from "@/types/home";
import type { EvidenceArticleRecord } from "@/lib/trend-evidence";

describe("home-category-deep-dive-builder helpers", () => {
  it("extracts grounded market metrics while ignoring weak year/count noise", () => {
    expect(
      extractInterestingMetricsFromClaim(
        "Scentmate research finds 87% of consumers are interested in emotional benefits, 72% believe fragrance can boost their energy, and prestige beauty fragrance was up 8% in 2025 within the top 5 trends report."
      ).map((item) => item.value)
    ).toEqual(["87%", "72%", "8%"]);
  });

  it("dedupes identical citation images while keeping the strongest provider", () => {
    const images: TrendImage[] = [
      {
        imageUrl: "https://example.com/image-a.jpg",
        originUrl: "https://example.com/article",
        provider: "citation-fetch",
      },
      {
        imageUrl: "https://example.com/image-a.jpg",
        originUrl: "https://example.com/article",
        provider: "claude-agent-sdk-verified",
      },
      {
        imageUrl: "https://example.com/image-b.jpg",
        originUrl: "https://example.com/article",
        provider: "claude-agent-sdk",
      },
    ];

    expect(dedupeDeepDiveImages(images)).toEqual([
      {
        imageUrl: "https://example.com/image-a.jpg",
        originUrl: "https://example.com/article",
        provider: "claude-agent-sdk-verified",
      },
      {
        imageUrl: "https://example.com/image-b.jpg",
        originUrl: "https://example.com/article",
        provider: "claude-agent-sdk",
      },
    ]);
  });

  it("builds support query terms from trend text without using raw citation urls", () => {
    const trend: HomeTrend = {
      title: "Dark Japandi Wabi-Sabi",
      description:
        "Charcoal japandi spaces with walnut, limewash, raku ceramics, and worn linen.",
      source: "Ideal Home",
      imageUrl: "https://example.com/hero.jpg",
      imageAlt: "Dark Japandi Wabi-Sabi",
      slug: "dark-japandi-wabi-sabi",
      sourceUrl: "https://www.idealhome.co.uk/all-rooms/kitchen/japandi-vs-wabi-sabi-kitchens",
      citationUrls: [
        "https://www.idealhome.co.uk/all-rooms/kitchen/japandi-vs-wabi-sabi-kitchens",
      ],
      notesForDeepDive:
        "Focus on smoked finishes, black walnut, irregular ceramics, and deeper japandi palettes.",
      whyItMatters:
        "Translate the mood into vessels, scent pairings, and gifting propositions.",
      proofSummary: [
        {
          type: "editorial",
          claim:
            "Japandi interiors are up 150% and wabi-sabi wall decor is up 90% year over year.",
          source: "Ideal Home",
          timestamp: "2026-04-20T00:00:00.000Z",
        },
      ],
    };

    const query = buildCategoryTrendSupportQuery("home", "interior-lifestyle", trend);
    expect(query.broadTerms).toContain("japandi");
    expect(query.broadTerms).toContain("charcoal");
    expect(query.descriptionTerms).toContain("walnut");
    expect(query.descriptionTerms).toContain("ceramics");
    expect(query.broadTerms).not.toContain("https");
    expect(query.broadTerms).not.toContain("idealhome");
  });

  it("builds a hub-backfill manifest from discovered support and applies it explicitly", () => {
    const trend: HomeTrend = {
      title: "Dark Japandi Wabi-Sabi",
      description: "A darker evolution of Japandi.",
      source: "Ideal Home",
      imageUrl: "https://example.com/hero.jpg",
      imageAlt: "Dark Japandi Wabi-Sabi",
      slug: "dark-japandi-wabi-sabi",
      sourceUrl: "https://www.idealhome.co.uk/all-rooms/kitchen/japandi-vs-wabi-sabi-kitchens",
      citationUrls: [
        "https://www.idealhome.co.uk/all-rooms/kitchen/japandi-vs-wabi-sabi-kitchens",
      ],
    };
    const discovered: EvidenceArticleRecord[] = [
      {
        id: 1,
        articleUrl: "https://www.livingetc.com/ideas/dark-japandi-trend",
        sourceName: "Livingetc",
        title: "Dark Japandi is defining 2026 interiors",
        description: "A darker Japandi aesthetic with charred timber and linen.",
        body: "Dark Japandi is defining 2026 interiors with charcoal tones.",
        effectiveDate: "2026-04-01T00:00:00.000Z",
        effectiveDateUnix: Date.parse("2026-04-01T00:00:00.000Z"),
        weight: 4,
        relevanceScore: 15,
        imageUrls: [],
        sourceUrl: "https://www.livingetc.com/",
        listingUrl: "https://www.livingetc.com/",
        rawHtmlPath: "",
        runId: "test",
      },
    ];

    const manifest = buildTrendSupportBackfillManifest(trend, discovered);
    expect(manifest.discoveredCitationUrls).toEqual([
      "https://www.livingetc.com/ideas/dark-japandi-trend",
    ]);
    expect(manifest.mergedCitationUrls).toEqual([
      "https://www.idealhome.co.uk/all-rooms/kitchen/japandi-vs-wabi-sabi-kitchens",
      "https://www.livingetc.com/ideas/dark-japandi-trend",
    ]);

    expect(applyTrendSupportBackfillToTrend(trend, manifest).citationUrls).toEqual(
      manifest.mergedCitationUrls
    );
  });
});
