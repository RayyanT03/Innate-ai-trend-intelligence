import { describe, expect, it } from "vitest";

import type { HomeTrend } from "@/types/home";
import type { EvidenceArticleRecord } from "@/lib/trend-evidence";
import {
  countHomeDeepDiveTermMatches,
  normalizeHomeDeepDiveText,
  tokenizeHomeCoreTrend,
  tokenizeHomeTrend,
} from "@/lib/home-deep-dive-topic";
import {
  mergeHomeDeepDiveArticles,
  resolveHomeDeepDiveSectionPool,
  resolveHomeSectionSeedArticles,
} from "@/lib/home-deep-dive-section-strategy";

function makeArticle(
  overrides: Partial<EvidenceArticleRecord> & Pick<EvidenceArticleRecord, "articleUrl" | "title">
): EvidenceArticleRecord {
  return {
    id: 1,
    articleUrl: overrides.articleUrl,
    sourceName: "Dwell",
    title: overrides.title,
    description: overrides.description || "",
    effectiveDate: "2026-03-24",
    effectiveDateUnix: 1,
    weight: 10,
    relevanceScore: 5,
    body: overrides.body || "",
    imageUrls: overrides.imageUrls || [],
    sourceUrl: overrides.sourceUrl || "https://example.com",
    listingUrl: overrides.listingUrl || "https://example.com/listing",
    rawHtmlPath: overrides.rawHtmlPath || "article.html",
    runId: overrides.runId || "run-1",
  };
}

const trendFixture: HomeTrend = {
  title: "Global Design Curiosity",
  description:
    "Consumers draw inspiration from international homes and city-specific ways of living.",
  source: "Marie Claire Maison",
  imageUrl: "https://example.com/image.jpg",
  imageAlt: "Example",
  slug: "global-design-curiosity",
  badge: "Cultural Curiosity",
  whyItMatters: "Place-led cues feel transportive.",
  horizon: "Mid term",
  confidence: "Medium",
  proofSummary: [
    {
      type: "Editorial proof",
      claim: "Gardens Grow Inside and Out of This Wild Singapore Home",
      source: "Dwell",
      timestamp: "2026-03-04",
    },
  ],
  notesForDeepDive: "Examine how globally referenced interiors influence rituals.",
  rankWithinCategory: 1,
  sourceUrl: "https://example.com/source",
  citationUrls: ["https://example.com/source"],
  alternativeImages: [],
};

describe("home deep-dive refactor helpers", () => {
  it("tokenizes home trends using proof summaries and notes", () => {
    expect(tokenizeHomeTrend(trendFixture)).toEqual(
      expect.arrayContaining(["global", "curiosity", "singapore", "international", "ritual"])
    );
    expect(tokenizeHomeCoreTrend(trendFixture)).toEqual(
      expect.arrayContaining(["global", "curiosity", "singapore"])
    );
  });

  it("normalizes text and counts stemmed term matches", () => {
    const article = makeArticle({
      articleUrl: "https://example.com/paris",
      title: "Paris interiors and rituals",
      body: "International homes and rituals keep inspiring designers.",
    });
    expect(normalizeHomeDeepDiveText("Homes & Rituals")).toBe("homes rituals");
    expect(countHomeDeepDiveTermMatches(article, ["home", "ritual", "international"])).toBe(2);
  });

  it("keeps the broader cited set unless multiple strong cited articles exist", () => {
    const cited = [
      makeArticle({ articleUrl: "https://example.com/a", title: "A" }),
      makeArticle({ articleUrl: "https://example.com/b", title: "B", id: 2 }),
      makeArticle({ articleUrl: "https://example.com/c", title: "C", id: 3 }),
    ];
    const strong = [cited[0]];

    expect(resolveHomeSectionSeedArticles(cited, strong)).toEqual(cited);
    expect(resolveHomeSectionSeedArticles(cited, cited.slice(0, 2))).toEqual(cited.slice(0, 2));
  });

  it("uses explicit-only pools for specialized sections and seed-or-expanded for broad sections", () => {
    const seed = [makeArticle({ articleUrl: "https://example.com/seed", title: "Seed" })];
    const matches = [makeArticle({ articleUrl: "https://example.com/match", title: "Match", id: 2 })];
    const extra = [makeArticle({ articleUrl: "https://example.com/extra", title: "Extra", id: 3 })];

    expect(
      resolveHomeDeepDiveSectionPool({
        sectionKey: "socialGallery",
        sectionSeedArticles: seed,
        primaryMatches: matches,
        allowExpandedSectionSearch: true,
      })
    ).toEqual(matches);

    expect(
      resolveHomeDeepDiveSectionPool({
        sectionKey: "proofPoints",
        sectionSeedArticles: seed,
        primaryMatches: matches,
        allowExpandedSectionSearch: true,
        extraArticles: extra,
      })
    ).toEqual(mergeHomeDeepDiveArticles(seed, matches, extra));
  });
});
