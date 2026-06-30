import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { headValidateUrl, verifySourcesForSection } from "../source-verification";
import type { HomeTrendSection } from "@/types/home";
import { getArticlesByUrls } from "../trend-evidence";

vi.mock("../trend-evidence", () => ({
  getArticlesByUrls: vi.fn(),
}));

describe("source-verification", () => {
  const originalFetch = global.fetch;
  const originalPerplexityApiKey = process.env.PERPLEXITY_API_KEY;

  beforeEach(() => {
    vi.restoreAllMocks();
    process.env.PERPLEXITY_API_KEY = "test-key";
    vi.mocked(getArticlesByUrls).mockResolvedValue([]);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalPerplexityApiKey) {
      process.env.PERPLEXITY_API_KEY = originalPerplexityApiKey;
    } else {
      delete process.env.PERPLEXITY_API_KEY;
    }
  });

  it("aligns source label to the verified primary URL for sustained beauty trends", async () => {
    const prompts: string[] = [];

    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url.includes("api.perplexity.ai/chat/completions")) {
        const body = JSON.parse(String(init?.body || "{}"));
        const prompt = String(body.messages?.[0]?.content || "");
        prompts.push(prompt);

        if (prompt.includes("Find the single best real approved article URL")) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      sourceUrl:
                        "https://www.cosmeticsbusiness.com/how-clinical-testing-builds-trust-in-premium-skincare",
                    }),
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }

        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    citationUrls: [
                      "https://beautymatter.com/articles/meet-k-clinic-koreas-most-advanced-beauty-export-yet",
                      "https://www.cultbeauty.co.uk/blog/what-is-pdrn",
                      "https://britishbeautycouncil.com/the-great-british-beauty-clean-up-2026-is-live-and-calls-on-brands-businesses-and-individuals-to-recycle-reduce-and-refill",
                      "https://www.businessoffashion.com/articles/beauty/sephora-olive-young-partnership-2026",
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        );
      }

      return new Response(null, { status: 200 });
    }) as typeof fetch;

    vi.mocked(getArticlesByUrls).mockImplementation(async (urls: string[]) =>
      urls.map((articleUrl) => ({
        id: 1,
        articleUrl,
        sourceName: "Mock Source",
        title: "Mock title",
        description: "Mock description",
        body: "Mock body",
        effectiveDate: "2026-03-10T00:00:00.000Z",
        effectiveDateUnix: Date.parse("2026-03-10T00:00:00.000Z"),
        weight: 1,
        relevanceScore: 1,
        imageUrls: [],
        sourceUrl: articleUrl,
        listingUrl: articleUrl,
        rawHtmlPath: "",
        runId: "test-run",
      }))
    );

    const section: HomeTrendSection = {
      id: "sustained",
      title: "Sustained Trends",
      subtitle: "Core market drivers",
      variant: "default",
      trends: [
        {
          title: "Science-Led Skincare",
          description: "Description",
          source: "Beauty Matter",
          imageUrl: "https://example.com/temp-image.jpg",
          imageAlt: "alt",
          slug: "science-led-skincare",
        },
      ],
    };

    const result = await verifySourcesForSection(section, "beauty");
    const trend = result.trends[0];

    expect(trend.sourceUrl).toBe(
      "https://www.cosmeticsbusiness.com/how-clinical-testing-builds-trust-in-premium-skincare"
    );
    expect(trend.source).toBe("Cosmetics Business");
    expect(trend.citationUrls).toEqual([
      "https://beautymatter.com/articles/meet-k-clinic-koreas-most-advanced-beauty-export-yet",
      "https://www.cultbeauty.co.uk/blog/what-is-pdrn",
      "https://britishbeautycouncil.com/the-great-british-beauty-clean-up-2026-is-live-and-calls-on-brands-businesses-and-individuals-to-recycle-reduce-and-refill",
      "https://www.businessoffashion.com/articles/beauty/sephora-olive-young-partnership-2026",
    ]);
    expect(prompts.some((prompt) => prompt.includes("Find 6 real approved article URLs"))).toBe(
      true
    );
    expect(
      prompts.some((prompt) =>
        prompt.includes("durable 3-5 year macro shift")
      )
    ).toBe(true);
  });

  it("drops approved URLs that are not backed by the scraped evidence store", async () => {
    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url.includes("api.perplexity.ai/chat/completions")) {
        const body = JSON.parse(String(init?.body || "{}"));
        const prompt = String(body.messages?.[0]?.content || "");

        if (prompt.includes("Find the single best real approved article URL")) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      sourceUrl: "https://thedieline.com/sweet-dreams-start-with-gentlee",
                    }),
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }

        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    citationUrls: [
                      "https://beautymatter.com/articles/boots-unpacks-the-trends-shaping-beautys-next-era",
                      "https://www.cosmeticsbusiness.com/smell-good-sleep-well-the-rise-of-functional",
                      "https://www.cosmeticsbusiness.com/sleep-focused-skin-care-and-moodscaping-fragrances-top-boots-beauty-trends",
                      "https://www.cosmeticsbusiness.com/bedtime-fragrances-trending-beyond-TikTok",
                      "https://www.businessoffashion.com/articles/beauty/whats-next-for-moon-juice",
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        );
      }

      return new Response(null, { status: 200 });
    }) as typeof fetch;

    vi.mocked(getArticlesByUrls).mockResolvedValue([
      {
        id: 1,
        articleUrl:
          "https://beautymatter.com/articles/boots-unpacks-the-trends-shaping-beautys-next-era",
        sourceName: "Beauty Matter",
        title: "Boots Unpacks the Trends Shaping Beauty's Next Era",
        description: "desc",
        body: "body",
        effectiveDate: "2026-03-10T00:00:00.000Z",
        effectiveDateUnix: Date.parse("2026-03-10T00:00:00.000Z"),
        weight: 1,
        relevanceScore: 1,
        imageUrls: [],
        sourceUrl:
          "https://beautymatter.com/articles/boots-unpacks-the-trends-shaping-beautys-next-era",
        listingUrl:
          "https://beautymatter.com/articles/boots-unpacks-the-trends-shaping-beautys-next-era",
        rawHtmlPath: "",
        runId: "test-run",
      },
      {
        id: 2,
        articleUrl:
          "https://www.cosmeticsbusiness.com/smell-good-sleep-well-the-rise-of-functional",
        sourceName: "Cosmetics Business",
        title: "Smell good sleep well the rise of functional fragrance",
        description: "desc",
        body: "body",
        effectiveDate: "2026-03-10T00:00:00.000Z",
        effectiveDateUnix: Date.parse("2026-03-10T00:00:00.000Z"),
        weight: 1,
        relevanceScore: 1,
        imageUrls: [],
        sourceUrl:
          "https://www.cosmeticsbusiness.com/smell-good-sleep-well-the-rise-of-functional",
        listingUrl:
          "https://www.cosmeticsbusiness.com/smell-good-sleep-well-the-rise-of-functional",
        rawHtmlPath: "",
        runId: "test-run",
      },
      {
        id: 3,
        articleUrl:
          "https://www.cosmeticsbusiness.com/sleep-focused-skin-care-and-moodscaping-fragrances-top-boots-beauty-trends",
        sourceName: "Cosmetics Business",
        title: "Sleep focused skin care and moodscaping fragrances",
        description: "desc",
        body: "body",
        effectiveDate: "2026-03-10T00:00:00.000Z",
        effectiveDateUnix: Date.parse("2026-03-10T00:00:00.000Z"),
        weight: 1,
        relevanceScore: 1,
        imageUrls: [],
        sourceUrl:
          "https://www.cosmeticsbusiness.com/sleep-focused-skin-care-and-moodscaping-fragrances-top-boots-beauty-trends",
        listingUrl:
          "https://www.cosmeticsbusiness.com/sleep-focused-skin-care-and-moodscaping-fragrances-top-boots-beauty-trends",
        rawHtmlPath: "",
        runId: "test-run",
      },
      {
        id: 4,
        articleUrl:
          "https://www.cosmeticsbusiness.com/bedtime-fragrances-trending-beyond-TikTok",
        sourceName: "Cosmetics Business",
        title: "Bedtime fragrances trending beyond TikTok",
        description: "desc",
        body: "body",
        effectiveDate: "2026-03-10T00:00:00.000Z",
        effectiveDateUnix: Date.parse("2026-03-10T00:00:00.000Z"),
        weight: 1,
        relevanceScore: 1,
        imageUrls: [],
        sourceUrl:
          "https://www.cosmeticsbusiness.com/bedtime-fragrances-trending-beyond-TikTok",
        listingUrl:
          "https://www.cosmeticsbusiness.com/bedtime-fragrances-trending-beyond-TikTok",
        rawHtmlPath: "",
        runId: "test-run",
      },
      {
        id: 5,
        articleUrl:
          "https://www.businessoffashion.com/articles/beauty/whats-next-for-moon-juice",
        sourceName: "Business of Beauty (Business of Fashion)",
        title: "What's next for Moon Juice",
        description: "desc",
        body: "body",
        effectiveDate: "2026-03-10T00:00:00.000Z",
        effectiveDateUnix: Date.parse("2026-03-10T00:00:00.000Z"),
        weight: 1,
        relevanceScore: 1,
        imageUrls: [],
        sourceUrl:
          "https://www.businessoffashion.com/articles/beauty/whats-next-for-moon-juice",
        listingUrl:
          "https://www.businessoffashion.com/articles/beauty/whats-next-for-moon-juice",
        rawHtmlPath: "",
        runId: "test-run",
      },
    ]);

    const section: HomeTrendSection = {
      id: "sustained",
      title: "Sustained Trends",
      subtitle: "Core market drivers",
      variant: "default",
      trends: [
        {
          title: "Functional Fragrance and Moodscape Wellness",
          description: "Description",
          source: "The Dieline",
          imageUrl: "https://example.com/temp-image.jpg",
          imageAlt: "alt",
          slug: "functional-fragrance-and-moodscape-wellness",
        },
      ],
    };

    const result = await verifySourcesForSection(section, "beauty");
    const trend = result.trends[0];

    expect(trend.sourceUrl).toBe(
      "https://beautymatter.com/articles/boots-unpacks-the-trends-shaping-beautys-next-era"
    );
    expect(trend.source).toBe("Beauty Matter");
    expect(trend.citationUrls).not.toContain(
      "https://thedieline.com/sweet-dreams-start-with-gentlee"
    );
    expect(trend.citationUrls).toEqual([
      "https://www.cosmeticsbusiness.com/smell-good-sleep-well-the-rise-of-functional",
      "https://www.cosmeticsbusiness.com/sleep-focused-skin-care-and-moodscaping-fragrances-top-boots-beauty-trends",
      "https://www.cosmeticsbusiness.com/bedtime-fragrances-trending-beyond-TikTok",
      "https://www.businessoffashion.com/articles/beauty/whats-next-for-moon-juice",
    ]);
  });

  it("rejects beauty-personal-care URLs for home verification", async () => {
    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url.includes("api.perplexity.ai/chat/completions")) {
        const body = JSON.parse(String(init?.body || "{}"));
        const prompt = String(body.messages?.[0]?.content || "");

        if (prompt.includes("Find the single best real approved article URL")) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      sourceUrl:
                        "https://www.mintel.com/insights/beauty-and-personal-care/make-sense-of-scents-current-and-future-fragrance-trends/",
                    }),
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }

        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    citationUrls: [
                      "https://www.mintel.com/insights/beauty-and-personal-care/make-sense-of-scents-current-and-future-fragrance-trends/",
                      "https://www.livingetc.com/ideas/biophilic-living-room",
                      "https://www.homesandgardens.com/interior-design/interior-design-trends-2026",
                      "https://www.housebeautiful.com/design-inspiration/a70080330/2026-home-trend-report/",
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        );
      }

      return new Response(null, { status: 200 });
    }) as typeof fetch;

    vi.mocked(getArticlesByUrls).mockImplementation(async (urls: string[]) =>
      urls.map((articleUrl, index) => ({
        id: index + 1,
        articleUrl,
        sourceName: "Mock Source",
        title: "Mock title",
        description: "Mock description",
        body: "Mock body",
        effectiveDate: "2026-03-10T00:00:00.000Z",
        effectiveDateUnix: Date.parse("2026-03-10T00:00:00.000Z"),
        weight: 1,
        relevanceScore: 1,
        imageUrls: [],
        sourceUrl: articleUrl,
        listingUrl: articleUrl,
        rawHtmlPath: "",
        runId: "test-run",
      }))
    );

    const section: HomeTrendSection = {
      id: "sustained",
      title: "Sustained Trends",
      subtitle: "Core market drivers",
      variant: "default",
      trends: [
        {
          title: "Sensory Ritual",
          description: "Description",
          source: "Mintel",
          imageUrl: "https://example.com/temp-image.jpg",
          imageAlt: "alt",
          slug: "sensory-ritual",
        },
      ],
    };

    const result = await verifySourcesForSection(section, "home", {
      sectionId: "sustained",
    });
    const trend = result.trends[0];

    expect(trend.sourceUrl).toBe(
      "https://www.livingetc.com/ideas/biophilic-living-room"
    );
    expect(trend.citationUrls).toEqual([
      "https://www.homesandgardens.com/interior-design/interior-design-trends-2026",
      "https://www.housebeautiful.com/design-inspiration/a70080330/2026-home-trend-report/",
    ]);
    const checkedUrls = [trend.sourceUrl, ...(trend.citationUrls || [])].filter(
      (url): url is string => Boolean(url)
    );
    expect(
      checkedUrls.some((url) => url.includes("beauty-and-personal-care"))
    ).toBe(false);
  });

  it("falls back to GET validation when a site blocks HEAD", async () => {
    global.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method || "GET";
      if (method === "HEAD") {
        return new Response(null, { status: 403 });
      }
      return new Response("ok", { status: 200 });
    }) as typeof fetch;

    await expect(
      headValidateUrl("https://www.dezeen.com/2026/01/06/interior-design-trends-2026/")
    ).resolves.toBe(true);
  });
});
