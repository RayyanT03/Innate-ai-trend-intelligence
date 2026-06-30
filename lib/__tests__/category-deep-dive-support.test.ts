import { describe, expect, it } from "vitest";

import type { HomeTrend } from "@/types/home";
import type { EvidenceArticleRecord } from "@/lib/trend-evidence";
import {
  applyMandatoryHighConfidenceSupportSelection,
  buildCategoryTrendSupportQuery,
  evaluateTrendSupportCandidateMatch,
  resolveBeautyCategoryTrendSupportMethod,
  resolveHomeCategoryTrendSupportMethod,
} from "@/lib/category-deep-dive-support";

function buildTrend(): HomeTrend {
  return {
    title: "Dark Japandi Wabi-Sabi",
    description:
      "Charcoal, smoked finishes, black walnut, lime-washed walls, irregular raku ceramics, and worn linen define the darker evolution of Japandi.",
    source: "Ideal Home UK",
    imageUrl: "https://example.com/hero.jpg",
    imageAlt: "Dark Japandi Wabi-Sabi",
    slug: "dark-japandi-wabi-sabi",
    sourceUrl: "https://example.com/ideal-home-japandi",
    citationUrls: ["https://example.com/ideal-home-japandi"],
    whyItMatters:
      "Raku-inspired crackle-glaze ceramics in smoked charcoal and iron-black are a strong vessel direction.",
    proofSummary: [
      {
        type: "evidence",
        claim:
          "Dark Japandi is driven by charcoal, black walnut, smoked finishes, lime-wash, and raku ceramics.",
        source: "Ideal Home UK",
        timestamp: "2026-01-12",
      },
    ],
  };
}

function buildArticle(overrides: Partial<EvidenceArticleRecord>): EvidenceArticleRecord {
  return {
    id: 1,
    articleUrl: "https://example.com/article",
    sourceName: "Architectural Digest",
    title: "Dark walnut and raku ceramics define this Japandi apartment",
    description: "Smoked finishes and lime-washed walls reinforce the wabi-sabi mood.",
    body: "Dark walnut and raku ceramics define this Japandi apartment with smoked finishes.",
    effectiveDate: "2026-03-10T12:00:00.000Z",
    effectiveDateUnix: Date.parse("2026-03-10T12:00:00.000Z"),
    weight: 3,
    relevanceScore: 8,
    imageUrls: [],
    sourceUrl: "https://example.com/",
    listingUrl: "https://example.com/",
    rawHtmlPath: "",
    runId: "test",
    ...overrides,
  };
}

function buildLipCareTrend(): HomeTrend {
  return {
    title: "Treatment Lip Care Eclipses Traditional Balm",
    description:
      "Lip care is moving from simple balm into treatment-led formats, with peptide, hyaluronic acid, gloss, and lip oil cues reshaping the category.",
    source: "Mintel",
    imageUrl: "https://example.com/lip-care.jpg",
    imageAlt: "Treatment lip care products",
    slug: "treatment-lip-care-eclipses-traditional-balm",
    sourceUrl: "https://example.com/original-lip-care",
    citationUrls: ["https://example.com/original-lip-care"],
    whyItMatters:
      "The shift creates near-term claims and format opportunities for lip care ranges.",
    proofSummary: [
      {
        type: "evidence",
        claim:
          "Laneige and peptide-led lip treatments show skinification expanding into balm, gloss, and lip oil formats.",
        source: "Mintel",
        timestamp: "2026-05-10",
      },
    ],
  };
}

describe("category-deep-dive-support", () => {
  it("prioritizes concrete anchor/core terms from the trend thesis", () => {
    const query = buildCategoryTrendSupportQuery("home", "interior-lifestyle", buildTrend());

    expect(query.coreTerms).toContain("japandi");
    expect(query.coreTerms).toContain("charcoal");
    expect(query.coreTerms).toContain("walnut");
    expect(query.coreTerms).toContain("ceramics");
    expect(query.anchorTerms).not.toContain("evolution");
    expect(query.anchorTerms).not.toContain("ideal");
  });

  it("rejects candidates that only match low-signal generic terms", () => {
    const query = buildCategoryTrendSupportQuery("home", "interior-lifestyle", buildTrend());
    const weakArticle = buildArticle({
      articleUrl: "https://example.com/rhubarb",
      title: "Why Gardeners Grow Rhubarb in the Dark",
      description: "A guide to forcing rhubarb.",
      body: "Gardeners grow rhubarb in the dark to produce tender stems.",
    });
    const strongArticle = buildArticle({});

    expect(evaluateTrendSupportCandidateMatch(weakArticle, query)).toEqual({
      matchedTerms: ["dark"],
      matchedCoreTerms: [],
      relevant: false,
    });
    expect(evaluateTrendSupportCandidateMatch(strongArticle, query)).toMatchObject({
      relevant: true,
    });
  });

  it("keeps allowlisted short Beauty terms without enabling every 3-letter token", () => {
    const trend = buildLipCareTrend();
    const beautyQuery = buildCategoryTrendSupportQuery("beauty", "product-trends", trend);
    const homeQuery = buildCategoryTrendSupportQuery("home", "product-trends", trend);

    expect(beautyQuery.coreTerms).toContain("lip");
    expect(beautyQuery.anchorTerms).toContain("lip");
    expect(beautyQuery.coreTerms).toContain("balm");
    expect(beautyQuery.anchorTerms).not.toContain("oil");
    expect(homeQuery.coreTerms).not.toContain("lip");
    expect(homeQuery.anchorTerms).not.toContain("lip");
  });

  it("does not treat short Beauty terms as substring matches", () => {
    const query = buildCategoryTrendSupportQuery("beauty", "product-trends", buildLipCareTrend());
    const slipArticle = buildArticle({
      title: "Slip dresses and glossy event beauty shape spring retail",
      description: "A runway shopping story about event dressing.",
      body: "Slip silhouettes and glossy styling cues are growing, but this article never covers the category.",
    });

    const match = evaluateTrendSupportCandidateMatch(slipArticle, query);

    expect(match.matchedCoreTerms).not.toContain("lip");
    expect(match.matchedTerms).not.toContain("lip");
  });

  it("adds a high-confidence scraped Beauty support article even when LLM curation omits it", () => {
    const trend = buildLipCareTrend();
    const query = buildCategoryTrendSupportQuery("beauty", "product-trends", trend);
    const bofArticle = buildArticle({
      id: 42,
      articleUrl:
        "https://www.businessoffashion.com/articles/beauty/lip-category-oils-balms-gloss-laneige-mac-gisou/",
      sourceName: "Business of Fashion",
      title: "Are We Anywhere Near Peak Lip Balm?",
      description:
        "The lip category is expanding across oils, balms and gloss as Laneige, MAC and Gisou push treatment-led formats.",
      body:
        "Lip balm is no longer just traditional balm. Treatment lip care, peptide claims, hyaluronic acid, skinification, gloss textures, lip oils, Laneige, MAC and Gisou all show the category expanding.",
      effectiveDate: "2026-05-07T12:00:00.000Z",
      effectiveDateUnix: Date.parse("2026-05-07T12:00:00.000Z"),
      weight: 4,
      relevanceScore: 20,
    });

    const selected = applyMandatoryHighConfidenceSupportSelection({
      category: "beauty",
      trend,
      query,
      shortlistArticles: [
        buildArticle({
          id: 41,
          title: "General spring beauty routines",
          description: "Broad beauty shopping coverage with weak overlap.",
          body: "A generic beauty story.",
        }),
        bofArticle,
      ],
      selectedArticles: [],
    });

    expect(selected.map((article) => article.articleUrl)).toContain(bofArticle.articleUrl);
  });

  it("routes Home category sections to the bounded llm shortlist method", () => {
    expect(resolveHomeCategoryTrendSupportMethod("interior-lifestyle", buildTrend())).toBe(
      "bounded_llm_curated_shortlist_v1"
    );

    expect(
      resolveHomeCategoryTrendSupportMethod("interior-lifestyle", {
        ...buildTrend(),
        slug: "biophilic-immersive-ecosystems",
        title: "Biophilic Immersive Ecosystems",
      })
    ).toBe("bounded_llm_curated_shortlist_v1");

    expect(
      resolveHomeCategoryTrendSupportMethod("colour-aesthetics", {
        ...buildTrend(),
        slug: "biophilic-immersive-ecosystems",
        title: "Biophilic Immersive Ecosystems",
      })
    ).toBe("bounded_llm_curated_shortlist_v1");
  });

  it("routes Beauty category sections to the bounded llm shortlist method", () => {
    expect(
      resolveBeautyCategoryTrendSupportMethod("fragrance", {
        ...buildTrend(),
        slug: "matcha-deodorant",
        title: "Matcha Deodorant",
      })
    ).toBe("bounded_llm_curated_shortlist_v1");

    expect(
      resolveBeautyCategoryTrendSupportMethod("packaging-vessel", {
        ...buildTrend(),
        slug: "vessel-as-display-object",
        title: "Vessel As Display Object",
      })
    ).toBe("bounded_llm_curated_shortlist_v1");
  });
});
