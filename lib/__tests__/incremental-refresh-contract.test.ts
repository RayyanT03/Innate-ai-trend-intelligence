import { describe, expect, it } from "vitest";
import {
  buildIncrementalRefreshPrompt,
  buildCardSummaryForRefresh,
  buildRefreshPreamble,
  buildSectionFromPool,
  citationMetadataFromGeneratedEvidence,
  filterIncrementalRefreshTrendsBySourceCount,
  getIncrementalRefreshSourceUrls,
  mergeIncrementalHydratedMediaPreservingEvidence,
  normalizeIncrementalRefreshRawTrends,
  parseJsonFromText,
  isIncrementalRefreshEnabled,
} from "@/lib/incremental-refresh";
import type { CardPool, ManagedCard } from "@/types/home";

function makeCard(
  title: string,
  status: ManagedCard["status"],
  addedAt: string
): ManagedCard {
  return {
    cardId: `${title}-${status}`,
    status,
    addedAt,
    refreshBatchId: "batch-1",
    refreshType: "incremental",
    title,
    description: `${title} description`,
    source: "Dwell",
    sourceUrl: "https://www.livingetc.com/source",
    imageUrl: "https://example.com/image.jpg",
    imageAlt: title,
    slug: title.toLowerCase().replace(/\s+/g, "-"),
    citationUrls: ["https://www.dwell.com/article/test"],
    horizon: "12-18 months",
    confidence: "High",
  };
}

describe("incremental refresh contract", () => {
  it("keeps shared Home and Beauty regeneration section ids incremental-enabled", () => {
    expect(isIncrementalRefreshEnabled("sustained-themes")).toBe(true);
    expect(isIncrementalRefreshEnabled("emerging-themes")).toBe(true);
    expect(isIncrementalRefreshEnabled("interior-lifestyle")).toBe(true);
    expect(isIncrementalRefreshEnabled("fragrance")).toBe(true);
    expect(isIncrementalRefreshEnabled("ingredients-formulation")).toBe(true);
    expect(isIncrementalRefreshEnabled("trade-shows")).toBe(true);
    expect(isIncrementalRefreshEnabled("legacy-dashboard-only")).toBe(false);
  });

  it("builds section data from the promoted card pool without exposing pending cards", () => {
    const pool: CardPool = {
      sectionMeta: {
        id: "interior-lifestyle",
        title: "Interior Lifestyle",
        subtitle: "Home category",
        variant: "default",
      },
      cards: [
        makeCard("Second Promoted", "promoted", "2026-05-01T00:02:00.000Z"),
        makeCard("Pending Candidate", "pending", "2026-05-01T00:01:00.000Z"),
        makeCard("First Promoted", "promoted", "2026-05-01T00:00:00.000Z"),
      ],
    };

    const section = buildSectionFromPool(pool);

    expect(section).toMatchObject({
      id: "interior-lifestyle",
      title: "Interior Lifestyle",
      subtitle: "Home category",
      variant: "default",
    });
    expect(section.trends.map((trend) => trend.title)).toEqual([
      "First Promoted",
      "Second Promoted",
    ]);
  });

  it("builds refresh prompts from all current card-pool statuses for duplicate avoidance", () => {
    const cards = [
      makeCard("Promoted Signal", "promoted", "2026-05-01T00:00:00.000Z"),
      makeCard("Hidden Signal", "hidden", "2026-05-01T00:01:00.000Z"),
      makeCard("Queued Signal", "queued", "2026-05-01T00:02:00.000Z"),
    ];

    const summary = buildCardSummaryForRefresh(cards);
    const preamble = buildRefreshPreamble(cards);

    expect(summary).toContain("Promoted Signal");
    expect(summary).toContain("Hidden Signal");
    expect(summary).toContain("Queued Signal");
    expect(preamble).toContain("EXISTING AND RECENT CARDS FOR THIS CATEGORY");
    expect(preamble).toContain("Promoted Signal");
    expect(preamble).toContain("Hidden Signal");
    expect(preamble).toContain("Queued Signal");
  });

  it("appends the incremental source contract after the base prompt", () => {
    const prompt = buildIncrementalRefreshPrompt({
      preamble: "EXISTING CARDS",
      basePrompt: "BASE CATEGORY PROMPT",
    });

    expect(prompt).toContain("EXISTING CARDS");
    expect(prompt).toContain("BASE CATEGORY PROMPT");
    expect(prompt).toContain("Every returned signal must include at least 2 distinct usable evidence URLs");
    expect(prompt).toContain("Prefer 3-5 evidence URLs");
    expect(prompt).toContain("A signal with only 1 usable source URL is not a real trend");
  });

  it("counts sourceUrl plus citationUrls in refresh summaries", () => {
    const summary = JSON.parse(buildCardSummaryForRefresh([
      makeCard("Evidence Count Signal", "promoted", "2026-05-01T00:00:00.000Z"),
    ])) as Array<{ evidence_count: number }>;

    expect(summary[0].evidence_count).toBe(2);
  });

  it("normalizes source URLs from supported raw incremental output shapes", () => {
    const normalized = normalizeIncrementalRefreshRawTrends([
      {
        trend_name: "Multi Shape Signal",
        summary: "A signal with sources spread across common model output fields.",
        source_url: "https://www.wallpaper.com/design-interiors/interior-accessories/tekla-candles",
        citation_urls: [
          "https://www.elledecoration.co.uk/design/a65156883/design-shaping-home-fragrance/",
        ],
        citations: [
          {
            url: "https://ffern.co/seasons/spring-26",
            source: "Ffern",
          },
        ],
        evidence: [
          {
            source: "Wallpaper",
            url: "https://www.wallpaper.com/design-interiors/interior-accessories/tekla-candles",
            date: "24 September 2025",
            extract: "Tekla debuts candles in collaboration with a ceramicist.",
          },
        ],
        confidence: "HIGH",
      },
    ]);

    expect(normalized.trends).toHaveLength(1);
    expect(normalized.trends[0].sourceUrl).toBe(
      "https://www.wallpaper.com/design-interiors/interior-accessories/tekla-candles"
    );
    expect(normalized.trends[0].citationUrls).toEqual([
      "https://www.wallpaper.com/design-interiors/interior-accessories/tekla-candles",
      "https://www.elledecoration.co.uk/design/a65156883/design-shaping-home-fragrance/",
      "https://ffern.co/seasons/spring-26",
    ]);
    expect(normalized.trends[0].citationMetadata).toEqual([
      expect.objectContaining({
        url: "https://www.wallpaper.com/design-interiors/interior-accessories/tekla-candles",
        effectiveDate: "2025-09-24T00:00:00.000Z",
        dateConfidence: "high",
        fetchStatus: "resolved",
      }),
    ]);
    expect(normalized.decisions[0]).toMatchObject({
      title: "Multi Shape Signal",
      sourceCount: 3,
      accepted: true,
    });
  });

  it("extracts structured citation dates from generated evidence", () => {
    const metadata = citationMetadataFromGeneratedEvidence([
      {
        source: "Benjamin Moore",
        url: "https://www.benjaminmoore.com/en-us/about-us/press-releases/benjamin-moore-names-silhouette-af-655-as-its-color-of-the-year-2026",
        date: "October 16, 2025",
        finding: "Silhouette AF-655 was named Color of the Year 2026.",
      },
      {
        title: "Too vague",
        url: "https://example.com/year-only",
        published_at: "2025",
      },
      {
        title: "Future item",
        url: "https://example.com/future",
        publishedAt: "January 2, 2027",
      },
    ], "2026-06-27T00:00:00.000Z");

    expect(metadata).toEqual([
      expect.objectContaining({
        url: "https://www.benjaminmoore.com/en-us/about-us/press-releases/benjamin-moore-names-silhouette-af-655-as-its-color-of-the-year-2026",
        source: "Benjamin Moore",
        publishedAt: "2025-10-16T00:00:00.000Z",
        effectiveDate: "2025-10-16T00:00:00.000Z",
        dateConfidence: "high",
        fetchStatus: "resolved",
      }),
    ]);
    expect(citationMetadataFromGeneratedEvidence([
      {
        source: "Agent SDK Source",
        url: "https://www.agent-source.com/report/fresh-signal",
        publishedAt: "2026-06-11T15:30:00.000Z",
      },
    ], "2026-06-27T00:00:00.000Z")).toEqual([
      expect.objectContaining({
        url: "https://www.agent-source.com/report/fresh-signal",
        effectiveDate: "2026-06-11T00:00:00.000Z",
      }),
    ]);
  });

  it("rejects one-source incremental candidates and keeps two-source candidates", () => {
    const oneSource = {
      ...makeCard("One Source", "pending", "2026-05-01T00:00:00.000Z"),
      sourceUrl: "https://www.newbeauty.com/view/trending-fragrance-notes-2026",
      citationUrls: [],
    };
    const twoSource = {
      ...makeCard("Two Source", "pending", "2026-05-01T00:01:00.000Z"),
      sourceUrl: "https://cosmeticsbusiness.com/honey-fragrances-are-on-the-rise-thanks-to",
      citationUrls: [
        "https://www.newbeauty.com/view/trending-fragrance-notes-2026",
      ],
    };

    const filtered = filterIncrementalRefreshTrendsBySourceCount([
      oneSource,
      twoSource,
    ]);

    expect(filtered.accepted.map((trend) => trend.title)).toEqual(["Two Source"]);
    expect(filtered.rejected.map((trend) => trend.title)).toEqual(["One Source"]);
    expect(filtered.decisions).toEqual([
      expect.objectContaining({ title: "One Source", sourceCount: 1, accepted: false }),
      expect.objectContaining({ title: "Two Source", sourceCount: 2, accepted: true }),
    ]);
  });

  it("preserves canonical evidence when image hydration rewrites media provenance", () => {
    const canonical = {
      ...makeCard("Canonical Evidence", "pending", "2026-05-01T00:00:00.000Z"),
      source: "Cosmetics Business",
      sourceUrl: "https://cosmeticsbusiness.com/honey-fragrances-are-on-the-rise-thanks-to",
      citationUrls: [
        "https://cosmeticsbusiness.com/honey-fragrances-are-on-the-rise-thanks-to",
        "https://www.newbeauty.com/view/trending-fragrance-notes-2026",
      ],
    };
    const hydrated = {
      ...canonical,
      source: "Image Source",
      sourceUrl: "https://images.example.com/image-origin",
      citationUrls: ["https://images.example.com/image-origin"],
      imageUrl: "https://cdn.example.com/image.jpg",
    };

    const [merged] = mergeIncrementalHydratedMediaPreservingEvidence([
      canonical,
    ], [
      hydrated,
    ]);

    expect(merged.imageUrl).toBe("https://cdn.example.com/image.jpg");
    expect(getIncrementalRefreshSourceUrls(merged)).toEqual([
      "https://cosmeticsbusiness.com/honey-fragrances-are-on-the-rise-thanks-to",
      "https://www.newbeauty.com/view/trending-fragrance-notes-2026",
    ]);
    expect(merged.source).toBe("Cosmetics Business");
  });

  it("parses JSON arrays from prose or fences", () => {
    expect(parseJsonFromText("```json\n[{\"title\":\"A\"}]\n```")).toEqual([
      { title: "A" },
    ]);
    expect(parseJsonFromText("Notes first\n[{\"title\":\"B\"}]")).toEqual([
      { title: "B" },
    ]);
  });
});
