import { describe, expect, it } from "vitest";
import {
  collectSearchableStrings,
  normalizeSearchText,
  searchHubDocuments,
  type HubSearchDocument,
} from "@/lib/hub-search";
import { buildSectionFromPool } from "@/lib/incremental-refresh";
import type { CardPool, CardStatus, ManagedCard } from "@/types/home";

function makeDocument(
  overrides: Partial<HubSearchDocument> & {
    category?: "home" | "beauty";
    slug?: string;
    title?: string;
    description?: string;
    source?: string;
    deepDiveText?: string;
  }
): HubSearchDocument {
  const category = overrides.category || "home";
  const slug = overrides.slug || "test-trend";
  const title = overrides.title || "Test Trend";
  const description = overrides.description || "A trend description.";
  const source = overrides.source || "Source Label";
  const deepDiveText = overrides.deepDiveText || "";
  const documentOverrides = { ...overrides };
  delete documentOverrides.category;
  delete documentOverrides.slug;
  delete documentOverrides.title;
  delete documentOverrides.description;
  delete documentOverrides.source;
  delete documentOverrides.deepDiveText;

  return {
    category,
    categoryLabel: category === "home" ? "Home" : "Beauty",
    sectionId: overrides.sectionId || "sustained-themes",
    sectionTitle: overrides.sectionTitle || "Sustained Themes",
    sectionSubtitle: overrides.sectionSubtitle,
    variant: overrides.variant || "default",
    themeTag: overrides.themeTag,
    href: `/deep-dive/${category}/${slug}`,
    order: overrides.order ?? 0,
    trend: {
      title,
      description,
      source,
      slug,
      imageUrl: "https://example.com/image.jpg",
      imageAlt: title,
    },
    fields: overrides.fields || [
      { name: "title", label: "Title", weight: 90, text: title },
      {
        name: "description",
        label: "Description",
        weight: 48,
        text: description,
      },
      { name: "source", label: "Source", weight: 42, text: source },
      {
        name: "section",
        label: "Section",
        weight: 28,
        text: overrides.sectionTitle || "Sustained Themes",
      },
      {
        name: "deepDive",
        label: "Deep dive",
        weight: 10,
        text: deepDiveText,
      },
    ],
    ...documentOverrides,
  };
}

describe("hub search", () => {
  it("normalizes punctuation and ampersands for matching", () => {
    expect(normalizeSearchText("Gen-X & SPF 50+")).toBe("gen x and spf 50");
  });

  it("extracts source and deep-dive text while ignoring URLs and image metadata", () => {
    const strings = collectSearchableStrings({
      title: "Barrier-first source story",
      citationUrls: ["https://example.com/barrier"],
      imageAlt: "Image alt should not be searched",
      heroTimestamp: "2026-05-13T00:00:00.000Z",
      ingredientTrends: {
        items: [
          {
            ingredient: "Ectoin",
            summary: "Ingredient literacy moves into mainstream skincare.",
            sourceLabel: "Mintel",
          },
        ],
      },
    });

    expect(strings.join(" ")).toContain("Barrier-first source story");
    expect(strings.join(" ")).toContain("Ectoin");
    expect(strings.join(" ")).toContain("Mintel");
    expect(strings.join(" ")).not.toContain("https://example.com/barrier");
    expect(strings.join(" ")).not.toContain("Image alt should not be searched");
  });

  it("finds a rendered card from deep-dive-only text", () => {
    const result = searchHubDocuments(
      [
        makeDocument({
          title: "Quiet Card",
          description: "A neutral card description.",
          deepDiveText:
            "PDRN reaches mass retail through clinic-to-counter skincare launches.",
        }),
      ],
      "PDRN mass retail"
    );

    expect(result.total).toBe(1);
    expect(result.results[0].matchedFields).toContain("Deep dive");
  });

  it("ranks all-term matches above weaker partial matches", () => {
    const result = searchHubDocuments(
      [
        makeDocument({
          slug: "partial",
          title: "Barrier Trend",
          description: "A broad skincare trend.",
          order: 0,
        }),
        makeDocument({
          slug: "strong",
          title: "Barrier-First Beauty",
          description: "Repair language appears throughout the report.",
          order: 1,
        }),
      ],
      "barrier repair"
    );

    expect(result.results.map((item) => item.trend.slug)).toEqual([
      "strong",
      "partial",
    ]);
  });

  it("matches source labels and scopes results by hub", () => {
    const documents = [
      makeDocument({
        category: "home",
        slug: "home-pantone",
        source: "Pantone",
      }),
      makeDocument({
        category: "beauty",
        slug: "beauty-mintel",
        source: "Mintel",
      }),
    ];

    expect(searchHubDocuments(documents, "Mintel", "all").results[0].category).toBe(
      "beauty"
    );
    expect(searchHubDocuments(documents, "Mintel", "home").total).toBe(0);
    expect(searchHubDocuments(documents, "Mintel", "beauty").total).toBe(1);
  });

  it("passes a client-feedback relevance matrix across cards, deep dives, sources, and filters", () => {
    const documents = [
      makeDocument({
        category: "home",
        slug: "refill-rituals",
        title: "Refill Rituals",
        description: "Refillable vessels move from utility into gifting.",
        source: "Retail Gazette",
        sectionId: "vessel-packaging",
        sectionTitle: "Vessel & Packaging",
        deepDiveText: "BRC guaranteed-hours rules are mentioned only as source context.",
        order: 0,
      }),
      makeDocument({
        category: "home",
        slug: "luminous-blue",
        title: "Luminous Blue",
        description: "Cobalt and lapis shades move into home interiors.",
        source: "WGSN",
        sectionId: "colour-aesthetics",
        sectionTitle: "Colour & Aesthetics",
        deepDiveText: "Coloro names Luminous Blue as Colour of the Year 2027.",
        order: 1,
      }),
      makeDocument({
        category: "beauty",
        slug: "barrier-spf-lip",
        title: "Barrier SPF Lip",
        description: "Treatment lip care combines barrier repair and SPF.",
        source: "Mintel",
        sectionId: "product-trends",
        sectionTitle: "Product Trends",
        deepDiveText: "PDRN clinic-to-counter skincare reaches mass retail.",
        order: 2,
      }),
      makeDocument({
        category: "beauty",
        slug: "fragrance-mists",
        title: "Fragrance Mists",
        description: "Body mists become lighter daily fragrance formats.",
        source: "Beauty Matter",
        sectionId: "fragrance",
        sectionTitle: "Fragrance",
        deepDiveText: "Fine fragrance and body mist formats converge.",
        order: 3,
      }),
    ];

    const cases: Array<{
      query: string;
      scope?: "all" | "home" | "beauty";
      expectedSlug: string;
      expectedCategory?: "home" | "beauty";
    }> = [
      { query: "Mintel", expectedSlug: "barrier-spf-lip", expectedCategory: "beauty" },
      { query: "PDRN clinic", expectedSlug: "barrier-spf-lip", expectedCategory: "beauty" },
      { query: "beauty SPF", expectedSlug: "barrier-spf-lip", expectedCategory: "beauty" },
      { query: "home luminous blue", expectedSlug: "luminous-blue", expectedCategory: "home" },
      { query: "Retail Gazette", scope: "home", expectedSlug: "refill-rituals", expectedCategory: "home" },
    ];

    for (const testCase of cases) {
      const result = searchHubDocuments(
        documents,
        testCase.query,
        testCase.scope || "all"
      );
      const topFive = result.results.slice(0, 5);
      expect(
        topFive.map((item) => item.trend.slug),
        `expected ${testCase.query} to find ${testCase.expectedSlug} in top five`
      ).toContain(testCase.expectedSlug);
      if (testCase.expectedCategory) {
        expect(
          topFive.find((item) => item.trend.slug === testCase.expectedSlug)
            ?.category
        ).toBe(testCase.expectedCategory);
      }
    }
  });

  it("returns no results for blank or generic-only queries", () => {
    const documents = [makeDocument({ title: "Still Ground" })];

    expect(searchHubDocuments(documents, "   ").total).toBe(0);
    // "trends" remains a stopword, so it should not produce low-value matches.
    expect(searchHubDocuments(documents, "trends").total).toBe(0);
  });

  it("treats an exact hub-name query as a browse-all listing", () => {
    const documents = [
      makeDocument({ category: "home", slug: "h1", title: "Home One", order: 0 }),
      makeDocument({ category: "home", slug: "h2", title: "Home Two", order: 1 }),
      makeDocument({ category: "beauty", slug: "b1", title: "Beauty One", order: 2 }),
      makeDocument({ category: "beauty", slug: "b2", title: "Beauty Two", order: 3 }),
    ];

    const beautyResult = searchHubDocuments(documents, "beauty", "all");
    expect(beautyResult.isExactHubBrowse).toBe(true);
    expect(beautyResult.total).toBe(2);
    expect(beautyResult.results.map((r) => r.trend.slug)).toEqual(["b1", "b2"]);
    expect(beautyResult.results.every((r) => r.category === "beauty")).toBe(true);

    const homeResult = searchHubDocuments(documents, "home", "all");
    expect(homeResult.isExactHubBrowse).toBe(true);
    expect(homeResult.total).toBe(2);
    expect(homeResult.results.map((r) => r.trend.slug)).toEqual(["h1", "h2"]);
  });

  it("respects scope when an exact hub-name query mismatches the scope", () => {
    const documents = [
      makeDocument({ category: "home", slug: "h1" }),
      makeDocument({ category: "beauty", slug: "b1" }),
    ];

    const result = searchHubDocuments(documents, "beauty", "home");
    expect(result.isExactHubBrowse).toBe(true);
    expect(result.total).toBe(0);
  });

  it("uses hub names in multi-word queries as scope hints instead of score terms", () => {
    const documents = [
      makeDocument({
        category: "home",
        slug: "home-serum",
        title: "Serum Storage Idea",
        description: "Bathroom counter serum vials.",
        order: 0,
      }),
      makeDocument({
        category: "beauty",
        slug: "beauty-serum",
        title: "Serum",
        description: "Hyaluronic serum trends.",
        order: 1,
      }),
    ];

    const result = searchHubDocuments(documents, "beauty serum", "all");
    expect(result.isExactHubBrowse).toBeFalsy();
    expect(result.total).toBe(1);
    expect(result.results.map((item) => item.trend.slug)).toEqual([
      "beauty-serum",
    ]);
    expect(result.results.every((item) => item.category === "beauty")).toBe(
      true
    );
  });

  it("respects scope on exact-hub mismatch and still flags isExactHubBrowse", () => {
    const documents = [
      makeDocument({ category: "home", slug: "h1" }),
      makeDocument({ category: "beauty", slug: "b1" }),
    ];
    const result = searchHubDocuments(documents, "beauty", "home");
    expect(result.isExactHubBrowse).toBe(true);
    expect(result.total).toBe(0);
    expect(result.results).toEqual([]);
  });

  it("truncates queries longer than MAX_QUERY_LENGTH (120 chars)", () => {
    const documents = [makeDocument({ title: "Anything" })];
    const longQuery = "x".repeat(200);
    const result = searchHubDocuments(documents, longQuery);
    expect(result.query.length).toBe(120);
  });

  it("normalizes XSS-shape queries to safe alphanumeric tokens (no crash)", () => {
    const documents = [
      makeDocument({
        title: "Script tag analysis",
        description: "Alert script analysis for risk teams.",
      }),
    ];
    // Should not throw on special-char input. The result.query echoes raw
    // input verbatim (React escapes it on render); the SEARCH TOKENS are
    // built via normalizeSearchText which strips non-alphanumeric chars to
    // spaces, so "<script>alert(1)</script>" matches as ["script", "alert"].
    expect(() =>
      searchHubDocuments(documents, "<script>alert(1)</script>")
    ).not.toThrow();
    const result = searchHubDocuments(
      documents,
      "<script>alert(1)</script>"
    );
    expect(normalizeSearchText("<script>alert(1)</script>")).not.toMatch(/[<>]/);
    // Tokens "script" + "alert" survive normalization and find the doc
    expect(result.total).toBeGreaterThan(0);
  });

  it("returns no results when a multi-word hub hint conflicts with active scope", () => {
    const documents = [
      makeDocument({
        category: "home",
        slug: "home-serum",
        title: "Serum Storage Idea",
        description: "Bathroom counter serum vials.",
      }),
      makeDocument({
        category: "beauty",
        slug: "beauty-serum",
        title: "Serum",
        description: "Hyaluronic serum trends.",
      }),
    ];

    const result = searchHubDocuments(documents, "beauty serum", "home");

    expect(result.isExactHubBrowse).toBeFalsy();
    expect(result.total).toBe(0);
    expect(result.results).toEqual([]);
  });

  it("does not let hub labels alone create broad multi-word matches", () => {
    const documents = [
      makeDocument({
        category: "home",
        slug: "h-overview",
        title: "Overview",
        description: "An overview of trend signals.",
        order: 0,
      }),
      makeDocument({
        category: "beauty",
        slug: "b-overview",
        title: "Overview",
        description: "An overview of trend signals.",
        order: 1,
      }),
    ];

    const result = searchHubDocuments(documents, "beauty overview", "all");
    expect(result.total).toBe(1);
    expect(result.results[0].category).toBe("beauty");
  });

  it("keeps precise single-term deep-dive-only searches discoverable", () => {
    const result = searchHubDocuments(
      [
        makeDocument({
          category: "beauty",
          slug: "lip-care",
          title: "Treatment Lip Care",
          description: "Clinical lip care grows.",
          deepDiveText:
            "SPF protection moves into treatment lip care through daily-use formats.",
        }),
      ],
      "spf"
    );

    expect(result.total).toBe(1);
    expect(result.results[0].matchedFields).toContain("Deep dive");
  });

  it("trims weak tails only for broad result sets", () => {
    const broadDocuments = [
      makeDocument({
        slug: "strong",
        title: "Home Fragrance",
        description: "Home fragrance grows in ritual formats.",
        order: 0,
      }),
      ...Array.from({ length: 25 }, (_, index) =>
        makeDocument({
          slug: `weak-${index}`,
          title: `Weak ${index}`,
          description: "Fragrance appears once in the deep dive.",
          deepDiveText: "Fragrance",
          order: index + 1,
        })
      ),
    ];

    const broadResult = searchHubDocuments(broadDocuments, "fragrance", "all");

    expect(broadResult.total).toBe(1);
    expect(broadResult.results.map((item) => item.trend.slug)).toEqual([
      "strong",
    ]);

    const narrowResult = searchHubDocuments(
      broadDocuments.slice(0, 24),
      "fragrance",
      "all"
    );

    expect(narrowResult.total).toBe(24);
  });

  it("deduplicates repeated category/slug documents by highest score", () => {
    const result = searchHubDocuments(
      [
        makeDocument({
          slug: "same",
          title: "Low Match",
          description: "Ceramide appears once.",
          order: 0,
        }),
        makeDocument({
          slug: "same",
          title: "Ceramide Barrier",
          description: "Ceramide barrier repair.",
          order: 1,
        }),
      ],
      "ceramide barrier"
    );

    expect(result.total).toBe(1);
    expect(result.results[0].trend.title).toBe("Ceramide Barrier");
  });
});
