import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  getImageProvider,
  getSectionCoverageIssues,
  getTrendCoverageIssues,
  clearProviderCache,
  normalizeDashboardForRender,
  repairDeepDiveHomeData,
  repairTrendCoverage,
  isLowSignalImageUrl,
  isUnusableTrendImageCandidate,
  type ImageSearchResult,
} from "../image-sourcing";
import { getCuratedDefaultImageUrl } from "@/lib/image-quality-defaults";
import { urlHash } from "@/lib/image-quality-verifier";
import type { HomeData, HomeTrend } from "@/types/home";
import type { DeepDiveHomeData } from "@/types/deep-dive-home";

// Mock all providers
vi.mock("../image-providers/openai", () => ({
  OpenAIImageSearch: class {
    name = "openai";
    async findImages(
      query: string
    ): Promise<ImageSearchResult> {
      return {
        images: [
          {
            imageUrl: "https://example.com/openai-image.jpg",
            originUrl: "https://example.com/page",
            provider: "openai",
          },
        ],
        latencyMs: 1500,
        query,
        provider: "openai",
      };
    }
  },
}));

vi.mock("../image-providers/gemini", () => ({
  GeminiImageSearch: class {
    name = "gemini";
    async findImages(
      query: string
    ): Promise<ImageSearchResult> {
      return {
        images: [
          {
            imageUrl: "https://example.com/gemini-image.jpg",
            originUrl: "https://example.com/page",
            provider: "gemini",
          },
        ],
        latencyMs: 800,
        query,
        provider: "gemini",
      };
    }
  },
}));

vi.mock("../image-providers/perplexity", () => ({
  PerplexityImageSearch: class {
    name = "perplexity";
    async findImages(
      query: string
    ): Promise<ImageSearchResult> {
      return {
        images: [
          {
            imageUrl: "https://example.com/pplx-image.jpg",
            originUrl: "https://example.com/page",
            provider: "perplexity",
          },
          {
            imageUrl: "https://example.com/pplx-image-2.jpg",
            originUrl: "https://example.com/page2",
            provider: "perplexity",
          },
        ],
        latencyMs: 1200,
        query,
        provider: "perplexity",
      };
    }
  },
}));

vi.mock("../image-providers/anthropic", () => ({
  AnthropicImageSearch: class {
    name = "anthropic";
    async findImages(
      query: string
    ): Promise<ImageSearchResult> {
      return {
        images: [
          {
            imageUrl: "https://example.com/anthropic-image.jpg",
            originUrl: "https://example.com/page",
            provider: "anthropic",
          },
        ],
        latencyMs: 1800,
        query,
        provider: "anthropic",
      };
    }
  },
}));

describe("image-sourcing", () => {
  beforeEach(() => {
    clearProviderCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads OpenAI provider by name", async () => {
    const provider = await getImageProvider("openai");
    expect(provider.name).toBe("openai");
  });

  it("loads Gemini provider by name", async () => {
    const provider = await getImageProvider("gemini");
    expect(provider.name).toBe("gemini");
  });

  it("loads Perplexity provider by name", async () => {
    const provider = await getImageProvider("perplexity");
    expect(provider.name).toBe("perplexity");
  });

  it("loads Anthropic provider by name", async () => {
    const provider = await getImageProvider("anthropic");
    expect(provider.name).toBe("anthropic");
  });

  it("returns search results from OpenAI provider", async () => {
    const provider = await getImageProvider("openai");
    const result = await provider.findImages("test query");
    expect(result.images).toHaveLength(1);
    expect(result.images[0].provider).toBe("openai");
    expect(result.provider).toBe("openai");
  });

  it("returns search results from Perplexity provider with multiple images", async () => {
    const provider = await getImageProvider("perplexity");
    const result = await provider.findImages("test query");
    expect(result.images).toHaveLength(2);
    expect(result.images[0].provider).toBe("perplexity");
  });

  it("caches provider instances", async () => {
    const p1 = await getImageProvider("openai");
    const p2 = await getImageProvider("openai");
    expect(p1).toBe(p2);
  });

  it("clearProviderCache forces re-creation", async () => {
    const p1 = await getImageProvider("openai");
    clearProviderCache();
    const p2 = await getImageProvider("openai");
    expect(p1).not.toBe(p2);
  });

  it("throws on unknown provider", async () => {
    await expect(
      getImageProvider("unknown" as "openai")
    ).rejects.toThrow("Unknown image search provider");
  });

  it("falls back to openai when env var not set", async () => {
    const originalEnv = process.env.IMAGE_SEARCH_PROVIDER;
    delete process.env.IMAGE_SEARCH_PROVIDER;
    try {
      const provider = await getImageProvider();
      expect(provider.name).toBe("openai");
    } finally {
      if (originalEnv) {
        process.env.IMAGE_SEARCH_PROVIDER = originalEnv;
      }
    }
  });

  it("uses IMAGE_SEARCH_PROVIDER env var when no name given", async () => {
    const originalEnv = process.env.IMAGE_SEARCH_PROVIDER;
    process.env.IMAGE_SEARCH_PROVIDER = "perplexity";
    try {
      const provider = await getImageProvider();
      expect(provider.name).toBe("perplexity");
    } finally {
      process.env.IMAGE_SEARCH_PROVIDER = originalEnv;
    }
  });

  it("flags invalid trend coverage when citations are weak or unapproved", async () => {
    const trend: HomeTrend = {
      title: "Weak Trend",
      description: "Description",
      source: "Freepik",
      imageUrl: "https://placeholder.co/600x400",
      imageAlt: "alt",
      slug: "weak-trend",
      citationUrls: ["https://www.freepik.com/example"],
      alternativeImages: [
        {
          imageUrl: "https://example.com/image.jpg",
          originUrl: "https://www.freepik.com/example",
          provider: "perplexity",
        },
      ],
    };

    const issues = await getTrendCoverageIssues(trend);

    expect(issues).toContain("must have at least 2 citation URLs");
    expect(issues).toContain("must have at least 2 alternative images");
    expect(issues).toContain("source is not in the approved source list: Freepik");
  });

  it("does not reject futurecdn editorial images that use width-quality suffixes", () => {
    expect(
      isLowSignalImageUrl(
        "https://cdn.mos.cms.futurecdn.net/wiWJqgvhFkCYvczuM5Srej-1600-80.jpg"
      )
    ).toBe(false);
  });

  it("preserves direct article-derived media when canonical evidence yields only one valid image", async () => {
    const articleUrl =
      "https://www.homesandgardens.com/interior-design/celadon-green-trend";
    const secondaryUrl =
      "https://www.livingetc.com/features/biophilic-interior-design";
    const imageUrl =
      "https://cdn.mos.cms.futurecdn.net/wiWJqgvhFkCYvczuM5Srej-1600-80.jpg";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method || "GET";

        if (url === articleUrl && method === "GET") {
          return new Response(
            `<html><head><meta property="og:image" content="${imageUrl}"></head></html>`,
            {
              status: 200,
              headers: { "content-type": "text/html" },
            }
          );
        }

        if (url === secondaryUrl && method === "GET") {
          return new Response("<html><head></head></html>", {
            status: 200,
            headers: { "content-type": "text/html" },
          });
        }

        if (url === imageUrl && method === "HEAD") {
          return new Response(null, {
            status: 200,
            headers: {
              "content-type": "image/jpeg",
              "content-length": "838887",
            },
          });
        }

        throw new Error(`unexpected fetch ${method} ${url}`);
      })
    );

    const trend: HomeTrend = {
      title: "Grounded Naturalism",
      description: "Natural materials and colours shape the home.",
      source: "Homes & Gardens",
      sourceUrl: articleUrl,
      imageUrl: "https://example.com/missing-image.jpg",
      imageAlt: "placeholder",
      slug: "grounded-naturalism",
      citationUrls: [articleUrl, secondaryUrl],
      alternativeImages: [],
    };

    const repaired = await repairTrendCoverage(trend, "home");

    expect(repaired.sourceUrl).toBe(articleUrl);
    expect(repaired.citationUrls).toEqual([articleUrl, secondaryUrl]);
    expect(repaired.imageUrl).toBe(imageUrl);
    expect(repaired.alternativeImages).toEqual([
      {
        imageUrl,
        originUrl: articleUrl,
        provider: "citation-meta",
      },
    ]);
  });

  it("does not treat editorial source URL words like report or magazine as text-heavy image evidence by themselves", () => {
    expect(
      isUnusableTrendImageCandidate(
        "https://trend-bible.s3.eu-west-2.amazonaws.com/wp-content/uploads/2023/06/08143906/Ron-Lack-Pexels.jpg",
        "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/"
      )
    ).toBe(false);

    expect(
      isUnusableTrendImageCandidate(
        "https://hips.hearstapps.com/hmg-prod/images/17-68d28187415e4.jpg?resize=640:*",
        "https://www.maison-objet.com/en/paris/magazine/deco-trends/past-reveals-future-a-revisited-memory"
      )
    ).toBe(false);
  });

  it("rejects home-only citations for beauty coverage checks", async () => {
    const trend: HomeTrend = {
      title: "Teen skincare",
      description: "Description",
      source: "Beauty Matter",
      sourceUrl: "https://beautymatter.com/articles/after-sephora-teens-skincare-brands-try-a-new-approach-to-gen-z-alpha",
      imageUrl: "https://beautymatter.com/uploads/2025/10/seo/ixHDLA2ymFxCt0NSrSj6Ldilj1v4ntJrNXrJnoMk.jpg",
      imageAlt: "alt",
      slug: "teen-skincare",
      citationUrls: [
        "https://beautymatter.com/articles/after-sephora-teens-skincare-brands-try-a-new-approach-to-gen-z-alpha",
        "https://www.architecturaldigest.com/story/the-insider-sources-and-craftspeople-behind-athena-calderones-manhattan-home",
      ],
      alternativeImages: [
        {
          imageUrl: "https://beautymatter.com/uploads/2025/10/seo/ixHDLA2ymFxCt0NSrSj6Ldilj1v4ntJrNXrJnoMk.jpg",
          originUrl:
            "https://beautymatter.com/articles/after-sephora-teens-skincare-brands-try-a-new-approach-to-gen-z-alpha",
          provider: "scraped",
        },
        {
          imageUrl: "https://media.architecturaldigest.com/photos/example.jpg",
          originUrl:
            "https://www.architecturaldigest.com/story/the-insider-sources-and-craftspeople-behind-athena-calderones-manhattan-home",
          provider: "scraped",
        },
      ],
    };

    const issues = await getTrendCoverageIssues(trend, "beauty");

    expect(
      issues.some((issue) =>
        issue.includes("citation URL is not approved or trusted")
      )
    ).toBe(true);
    expect(
      issues.some((issue) =>
        issue.includes("approved-list sources (approved 1/2)")
      )
    ).toBe(true);
  });

  it("does not let home fallbacks relabel or recite beauty dashboard cards", { timeout: 15000 }, () => {
    const input: HomeData = [
      {
        id: "point-in-time",
        title: "Point-in-Time Trends",
        subtitle: "Subtitle",
        variant: "tinted",
        trends: [
          {
            title: "Blurred Lip Look",
            description: "Description",
            source: "Cult Beauty",
            sourceUrl: "https://www.cultbeauty.co.uk/blog/how-to-do-a-blurred-lip",
            imageUrl:
              "https://www.cultbeauty.co.uk/images?url=https://blogscdn.thehut.net/app/uploads/sites/1736/2026/01/blurred-lip-blog_1769686787.jpg&auto=avif&width=600&fit=crop",
            imageAlt: "Blurred lip beauty look",
            slug: "blurred-lip-look",
            citationUrls: [
              "https://www.cultbeauty.co.uk/blog/how-to-do-a-blurred-lip",
              "https://coveteur.com/spring-2026-makeup-trends",
              "https://beautybay.com/edited/valentines-day-makeup",
              "https://www.architecturaldigest.com/story/the-insider-sources-and-craftspeople-behind-athena-calderones-manhattan-home",
            ],
            alternativeImages: [
              {
                imageUrl:
                  "https://www.cultbeauty.co.uk/images?url=https://blogscdn.thehut.net/app/uploads/sites/1736/2026/01/blurred-lip-blog_1769686787.jpg&auto=avif&width=600&fit=crop",
                originUrl: "https://www.cultbeauty.co.uk/blog/how-to-do-a-blurred-lip",
                provider: "scraped",
              },
              {
                imageUrl: "https://media.architecturaldigest.com/photos/example.jpg",
                originUrl:
                  "https://www.architecturaldigest.com/story/the-insider-sources-and-craftspeople-behind-athena-calderones-manhattan-home",
                provider: "scraped",
              },
            ],
          },
        ],
      },
    ];

    const normalized = normalizeDashboardForRender(input, {
      sourceCategory: "beauty",
    });
    const trend = normalized[0].trends[0];

    expect(trend.source).toBe("Cult Beauty");
    expect(trend.sourceUrl).toContain("cultbeauty.co.uk");
    expect((trend.citationUrls || []).every((url) => !url.includes("architecturaldigest.com"))).toBe(true);
    expect((trend.alternativeImages || []).every((image) => !image.originUrl.includes("architecturaldigest.com"))).toBe(true);
  });

  it("does not let stale beauty history override active beauty citations or images", { timeout: 15000 }, () => {
    const sharedImage =
      "https://beautymatter.com/uploads/2026/02/seo/WkEkWyg0h4414oZpE4qdoLfodFLChMsP1re0v5Dg.jpg";
    const input: HomeData = [
      {
        id: "emerging",
        title: "Emerging Trends",
        subtitle: "Subtitle",
        variant: "tinted",
        trends: [
          {
            title: "Longevity skincare",
            description: "Description",
            source: "Beauty Matter",
            sourceUrl:
              "https://beautymatter.com/articles/future50-2025-skincares-role-in-the-longevity-revolution",
            imageUrl: sharedImage,
            imageAlt: "Longevity skincare",
            slug: "longevity-skincare",
            citationUrls: [
              "https://beautymatter.com/articles/future50-2025-skincares-role-in-the-longevity-revolution",
              "https://www.businessoffashion.com/articles/beauty/teoxane-integrated-aesthetic-medicine-longevity",
            ],
            alternativeImages: [
              {
                imageUrl: sharedImage,
                originUrl:
                  "https://beautymatter.com/articles/future50-2025-skincares-role-in-the-longevity-revolution",
                provider: "scraped",
              },
              {
                imageUrl:
                  "https://img.businessoffashion.com/resizer/v2/YQ3OOCKSEJG55K3SRYKS2K2JRM.jpg?smart=true&width=1200&height=630",
                originUrl:
                  "https://www.businessoffashion.com/articles/beauty/teoxane-integrated-aesthetic-medicine-longevity",
                provider: "scraped",
              },
            ],
          },
          {
            title: "Teen skincare",
            description: "Description",
            source: "Beauty Matter",
            sourceUrl:
              "https://beautymatter.com/articles/after-sephora-teens-skincare-brands-try-a-new-approach-to-gen-z-alpha",
            imageUrl: sharedImage,
            imageAlt: "Teen skincare",
            slug: "teen-skincare",
            citationUrls: [
              "https://beautymatter.com/articles/after-sephora-teens-skincare-brands-try-a-new-approach-to-gen-z-alpha",
              "https://www.cosmeticsbusiness.com/sephora-kids-legacy-beauty-industry-brands-retailers-education-parents",
            ],
            alternativeImages: [
              {
                imageUrl: sharedImage,
                originUrl:
                  "https://beautymatter.com/articles/after-sephora-teens-skincare-brands-try-a-new-approach-to-gen-z-alpha",
                provider: "scraped",
              },
              {
                imageUrl:
                  "https://www.cosmeticsbusiness.com/article-image-alias/sephora-kids-legacy-beauty-industry-brands.jpg",
                originUrl:
                  "https://www.cosmeticsbusiness.com/sephora-kids-legacy-beauty-industry-brands-retailers-education-parents",
                provider: "scraped",
              },
            ],
          },
        ],
      },
    ];

    const normalized = normalizeDashboardForRender(input, {
      sourceCategory: "beauty",
    });
    const serialized = JSON.stringify(normalized).toLowerCase();

    expect(serialized).not.toContain("pantone.com");
    expect(serialized).not.toContain("marieclaire.fr/maison");
    expect(serialized).not.toContain("architecturaldigest.com");
    expect(normalized[0].trends[0].source).toMatch(/Beauty Matter|Business of Beauty \(Business of Fashion\)/);
    expect(normalized[0].trends[1].source).toMatch(/Beauty Matter|Cosmetics Business/);
    expect(normalized[0].trends[0].sourceUrl).not.toContain("pantone.com");
    expect(normalized[0].trends[1].sourceUrl).not.toContain("marieclaire.fr/maison");
    expect(normalized[0].trends[0].citationUrls?.every((url) => !url.includes("pantone.com"))).toBe(true);
    expect(normalized[0].trends[1].citationUrls?.every((url) => !url.includes("marieclaire.fr/maison"))).toBe(true);
  });

  it("keeps the approved beauty source anchor when another approved citation wins image diversity", () => {
    const input: HomeData = [
      {
        id: "sustained",
        title: "Sustained Trends",
        subtitle: "Subtitle",
        variant: "default",
        trends: [
          {
            title: "Guided Beauty Commerce",
            description: "Description",
            source: "British Beauty Council",
            sourceUrl:
              "https://britishbeautycouncil.com/british-beauty-council-partners-with-pattern-to-explore-ais-role-in-beauty-commerce",
            imageUrl:
              "https://britishbeautycouncil.com/uploads/pattern-commerce.jpg",
            imageAlt: "Beauty commerce",
            slug: "guided-beauty-commerce",
            citationUrls: [
              "https://britishbeautycouncil.com/british-beauty-council-partners-with-pattern-to-explore-ais-role-in-beauty-commerce",
              "https://www.cosmeticsbusiness.com/high-touch-high-tech-revieve-s-beauty-wellness",
              "https://beautymatter.com/articles/shopifys-ai-storefront-signals-a-new-era-of-beauty-discovery",
            ],
            alternativeImages: [
              {
                imageUrl:
                  "https://britishbeautycouncil.com/uploads/pattern-commerce.jpg",
                originUrl:
                  "https://britishbeautycouncil.com/british-beauty-council-partners-with-pattern-to-explore-ais-role-in-beauty-commerce",
                provider: "scraped",
              },
              {
                imageUrl:
                  "https://www.cosmeticsbusiness.com/article-image-alias/high-touch-high-tech-revieve-s-beauty-wellness.jpg",
                originUrl:
                  "https://www.cosmeticsbusiness.com/high-touch-high-tech-revieve-s-beauty-wellness",
                provider: "scraped",
              },
            ],
          },
        ],
      },
    ];

    const normalized = normalizeDashboardForRender(input, {
      sourceCategory: "beauty",
    });
    const trend = normalized[0].trends[0];

    expect(trend.source).toBe("British Beauty Council");
    expect(trend.sourceUrl).toBe(
      "https://britishbeautycouncil.com/british-beauty-council-partners-with-pattern-to-explore-ais-role-in-beauty-commerce"
    );
    expect(trend.imageUrl).toBe(
      "https://britishbeautycouncil.com/uploads/pattern-commerce.jpg"
    );
    expect(trend.citationUrls?.[0]).toBe(
      "https://britishbeautycouncil.com/british-beauty-council-partners-with-pattern-to-explore-ais-role-in-beauty-commerce"
    );
  });

  it("flags section-level source concentration issues", () => {
    const trends: HomeTrend[] = Array.from({ length: 6 }).map((_, index) => ({
      title: `Trend ${index + 1}`,
      description: "Description",
      source: "Living Etc",
      imageUrl: "https://cdn.mos.cms.futurecdn.net/example.jpg",
      imageAlt: "alt",
      slug: `trend-${index + 1}`,
      citationUrls: [
        `https://www.livingetc.com/feature/${index + 1}`,
        `https://www.housebeautiful.com/story/${index + 1}`,
      ],
      alternativeImages: [
        {
          imageUrl: `https://cdn.mos.cms.futurecdn.net/image-${index + 1}.jpg`,
          originUrl: `https://www.livingetc.com/feature/${index + 1}`,
          provider: "perplexity",
        },
        {
          imageUrl: `https://hips.hearstapps.com/image-${index + 1}.jpg`,
          originUrl: `https://www.housebeautiful.com/story/${index + 1}`,
          provider: "perplexity",
        },
      ],
    }));

    const issues = getSectionCoverageIssues(trends);
    expect(issues.some((issue) => issue.includes("unique source labels"))).toBe(true);
    expect(issues.some((issue) => issue.includes("concentration"))).toBe(true);
  });

  it("accepts section-level diversity when sources and domains are broad", () => {
    const sourceDefs = [
      { source: "Living Etc", domain: "livingetc.com" },
      { source: "House Beautiful", domain: "housebeautiful.com" },
      { source: "Elle Decoration", domain: "elledecoration.com" },
      { source: "Architectural Digest", domain: "architecturaldigest.com" },
      { source: "Dwell", domain: "dwell.com" },
      { source: "Kinfolk", domain: "kinfolk.com" },
    ];
    const corroborationDomains = [
      "stylist.co.uk",
      "houseandgarden.co.uk",
      "countryliving.com",
      "worldofinteriors.com",
      "mintel.com",
      "glassette.com",
    ];

    const trends: HomeTrend[] = sourceDefs.map((def, index) => ({
      title: `Trend ${index + 1}`,
      description: "Description",
      source: def.source,
      imageUrl: `https://images.example.com/t-${index + 1}.jpg`,
      imageAlt: "alt",
      slug: `trend-${index + 1}`,
      citationUrls: [
        `https://www.${def.domain}/feature/${index + 1}`,
        `https://www.${corroborationDomains[index]}/story/${index + 1}`,
      ],
      alternativeImages: [
        {
          imageUrl: `https://images.example.com/${def.domain}-${index}.jpg`,
          originUrl: `https://www.${def.domain}/feature/${index + 1}`,
          provider: "perplexity",
        },
        {
          imageUrl: `https://images.example.com/${corroborationDomains[index]}-${index}.jpg`,
          originUrl: `https://www.${corroborationDomains[index]}/story/${index + 1}`,
          provider: "perplexity",
        },
      ],
    }));

    const issues = getSectionCoverageIssues(trends);
    expect(issues).toEqual([]);
  });

  it("preserves source/sourceUrl anchors even when one source is over-represented", { timeout: 60000 }, () => {
    const sectionTrends: HomeTrend[] = Array.from({ length: 6 }).map((_, index) => ({
      title: `Trend ${index + 1}`,
      description: "Description",
      source: "House Beautiful",
      imageUrl: `https://images.example.com/hero-${index + 1}.jpg`,
      imageAlt: "alt",
      slug: `trend-${index + 1}`,
      sourceUrl: `https://www.housebeautiful.com/story/${index + 1}`,
      citationUrls: [
        `https://www.housebeautiful.com/story/${index + 1}`,
        `https://www.livingetc.com/feature/${index + 1}`,
        `https://www.dwell.com/article/${index + 1}`,
      ],
      alternativeImages: [
        {
          imageUrl: `https://cdn.example.com/hb-${index + 1}.jpg`,
          originUrl: `https://www.housebeautiful.com/story/${index + 1}`,
          provider: "perplexity",
        },
        {
          imageUrl: `https://cdn.example.com/le-${index + 1}.jpg`,
          originUrl: `https://www.livingetc.com/feature/${index + 1}`,
          provider: "perplexity",
        },
        {
          imageUrl: `https://cdn.example.com/dw-${index + 1}.jpg`,
          originUrl: `https://www.dwell.com/article/${index + 1}`,
          provider: "perplexity",
        },
      ],
    }));

    const input: HomeData = [
      {
        id: "sustained",
        title: "Sustained Trends",
        subtitle: "Subtitle",
        variant: "default",
        trends: sectionTrends,
      },
    ];

    const normalized = normalizeDashboardForRender(input);
    for (const trend of normalized[0].trends) {
      expect(trend.source).toBe("House Beautiful");
      expect(trend.sourceUrl).toMatch(/^https:\/\/www\.housebeautiful\.com\/story\//);
      expect(trend.citationUrls?.[0]).toMatch(/^https:\/\/www\.housebeautiful\.com\/story\//);
    }
  });

  it("rejects low-resolution WxH URL variants when selecting rendered primary images", () => {
    const input: HomeData = [
      {
        id: "sustained",
        title: "Sustained Trends",
        subtitle: "Subtitle",
        variant: "default",
        trends: [
          {
            title: "Low-res test",
            description: "Description",
            source: "Habitus",
            imageUrl:
              "https://cdn.habitusliving.com/wp-content/uploads/04-Auntys-House-Credit-Nguluway-DesignInc-copy-290x160.jpg",
            imageAlt: "alt",
            slug: "low-res-test",
            sourceUrl: "https://www.habitusliving.com/story/1",
            citationUrls: [
              "https://www.habitusliving.com/story/1",
              "https://www.dwell.com/article/1",
            ],
            alternativeImages: [
              {
                imageUrl:
                  "https://cdn.habitusliving.com/wp-content/uploads/04-Auntys-House-Credit-Nguluway-DesignInc-copy-290x160.jpg",
                originUrl: "https://www.habitusliving.com/story/1",
                provider: "perplexity",
              },
              {
                imageUrl:
                  "https://images.dwell.com/photos-6433395277690443776/6434310253000808448-original/modern-garden-lounge.jpg",
                originUrl: "https://www.dwell.com/article/1",
                provider: "perplexity",
              },
            ],
          },
        ],
      },
    ];

    const normalized = normalizeDashboardForRender(input);
    expect(normalized[0].trends[0].imageUrl).toContain("dwell.com");
  });

  it("rejects profile-photo and text-overlay hero assets for rendered primaries", () => {
    const input: HomeData = [
      {
        id: "emerging",
        title: "Emerging Trends",
        subtitle: "Subtitle",
        variant: "default",
        trends: [
          {
            title: "Avatar Leak",
            description: "Description",
            source: "Country Living",
            imageUrl:
              "https://hips.hearstapps.com/rover/profile_photos/example.png?fill=1:1&resize=120:*",
            imageAlt: "alt",
            slug: "avatar-leak",
            sourceUrl: "https://www.countryliving.com/story/1",
            citationUrls: [
              "https://www.countryliving.com/story/1",
              "https://www.livingetc.com/features/quiet-luxury-trend",
            ],
            alternativeImages: [
              {
                imageUrl:
                  "https://cdn.habitusliving.com/wp-content/uploads/2024/02/HAB58-HeroArticle-1170x780-1.jpg",
                originUrl: "https://www.habitusliving.com/story/1",
                provider: "perplexity",
              },
              {
                imageUrl:
                  "https://www.livingetc.com/features/quiet-luxury-trend/image.jpg",
                originUrl: "https://www.livingetc.com/features/quiet-luxury-trend",
                provider: "perplexity",
              },
            ],
          },
        ],
      },
    ];

    const normalized = normalizeDashboardForRender(input);
    expect(normalized[0].trends[0].imageUrl).toContain("livingetc.com");
  });

  it("rejects futurecdn low-size variants like -250-80.jpg.webp", () => {
    const input: HomeData = [
      {
        id: "emerging",
        title: "Emerging Trends",
        subtitle: "Subtitle",
        variant: "default",
        trends: [
          {
            title: "Future low-size",
            description: "Description",
            source: "Living Etc",
            imageUrl:
              "https://images.fie.futurecdn.net/ywtf37uyyyli6loz-17640834840012-250-80.jpg.webp",
            imageAlt: "alt",
            slug: "future-low-size",
            sourceUrl: "https://www.livingetc.com/story/1",
            citationUrls: [
              "https://www.livingetc.com/story/1",
              "https://www.housebeautiful.com/story/1",
            ],
            alternativeImages: [
              {
                imageUrl:
                  "https://images.fie.futurecdn.net/ywtf37uyyyli6loz-17640834840012-250-80.jpg.webp",
                originUrl: "https://www.livingetc.com/story/1",
                provider: "perplexity",
              },
              {
                imageUrl:
                  "https://hips.hearstapps.com/hmg-prod/images/kitchen-trends-2024-2019-09-17-chauncey-boothby-0038-65400e9121a0e.jpeg?crop=0.659xw:1.00xh;0.173xw,0&resize=1120:*",
                originUrl: "https://www.housebeautiful.com/story/1",
                provider: "perplexity",
              },
            ],
          },
        ],
      },
    ];

    const normalized = normalizeDashboardForRender(input);
    expect(normalized[0].trends[0].imageUrl).toContain("hearstapps.com");
  });

  it("rejects URLs with mixed dimensions when a low-res token is present", () => {
    const input: HomeData = [
      {
        id: "sustained",
        title: "Sustained Trends",
        subtitle: "Subtitle",
        variant: "default",
        trends: [
          {
            title: "Mixed dimensions",
            description: "Description",
            source: "Habitus",
            imageUrl:
              "https://cdn.habitusliving.com/wp-content/uploads/The-Milan-Edit-Habitus-1170x780-1-290x160.jpg",
            imageAlt: "alt",
            slug: "mixed-dimensions",
            sourceUrl: "https://www.habitusliving.com/story/1",
            citationUrls: [
              "https://www.habitusliving.com/story/1",
              "https://www.livingetc.com/story/1",
            ],
            alternativeImages: [
              {
                imageUrl:
                  "https://cdn.habitusliving.com/wp-content/uploads/The-Milan-Edit-Habitus-1170x780-1-290x160.jpg",
                originUrl: "https://www.habitusliving.com/story/1",
                provider: "perplexity",
              },
              {
                imageUrl:
                  "https://cdn.mos.cms.futurecdn.net/Fobr5NJvvSTcBG3CbAYhAo.jpg",
                originUrl: "https://www.livingetc.com/story/1",
                provider: "perplexity",
              },
            ],
          },
        ],
      },
    ];

    const normalized = normalizeDashboardForRender(input);
    expect(normalized[0].trends[0].imageUrl).toContain("futurecdn.net");
  });

  it("rejects tiny width query assets like width=300 for rendered primaries", () => {
    const input: HomeData = [
      {
        id: "emerging",
        title: "Emerging Trends",
        subtitle: "Subtitle",
        variant: "default",
        trends: [
          {
            title: "Tiny width query",
            description: "Description",
            source: "Homecourt",
            imageUrl:
              "https://homecourt.co/cdn/shop/products/PDP_1_HC_WABISABI_SHOT04_CECE-HNDWSH_0011_MAIN_A2.jpg?v=1666302589&width=300",
            imageAlt: "alt",
            slug: "tiny-width-query",
            sourceUrl: "https://homecourt.co/story/1",
            citationUrls: [
              "https://homecourt.co/story/1",
              "https://www.housebeautiful.com/story/1",
            ],
            alternativeImages: [
              {
                imageUrl:
                  "https://homecourt.co/cdn/shop/products/PDP_1_HC_WABISABI_SHOT04_CECE-HNDWSH_0011_MAIN_A2.jpg?v=1666302589&width=300",
                originUrl: "https://homecourt.co/story/1",
                provider: "perplexity",
              },
              {
                imageUrl:
                  "https://hips.hearstapps.com/hmg-prod/images/kitchen-trends-2024-2019-09-17-chauncey-boothby-0038-65400e9121a0e.jpeg?crop=0.659xw:1.00xh;0.173xw,0&resize=1120:*",
                originUrl: "https://www.housebeautiful.com/story/1",
                provider: "perplexity",
              },
            ],
          },
        ],
      },
    ];

    const normalized = normalizeDashboardForRender(input);
    expect(normalized[0].trends[0].imageUrl).toContain("hearstapps.com");
  });

  it("rejects lead-style text-overlay candidates for rendered primaries", () => {
    const input: HomeData = [
      {
        id: "emerging",
        title: "Emerging Trends",
        subtitle: "Subtitle",
        variant: "default",
        trends: [
          {
            title: "Lead image",
            description: "Description",
            source: "House Beautiful",
            imageUrl:
              "https://hips.hearstapps.com/hmg-prod/images/cozy-living-room-ideas-lead-65cf795c6e997.jpg?crop=1.00xw:0.753xh;0,0.168xh&resize=1200:*",
            imageAlt: "alt",
            slug: "lead-image",
            sourceUrl: "https://www.housebeautiful.com/story/1",
            citationUrls: [
              "https://www.housebeautiful.com/story/1",
              "https://www.livingetc.com/story/1",
            ],
            alternativeImages: [
              {
                imageUrl:
                  "https://hips.hearstapps.com/hmg-prod/images/cozy-living-room-ideas-lead-65cf795c6e997.jpg?crop=1.00xw:0.753xh;0,0.168xh&resize=1200:*",
                originUrl: "https://www.housebeautiful.com/story/1",
                provider: "perplexity",
              },
              {
                imageUrl:
                  "https://cdn.mos.cms.futurecdn.net/Fobr5NJvvSTcBG3CbAYhAo.jpg",
                originUrl: "https://www.livingetc.com/story/1",
                provider: "perplexity",
              },
            ],
          },
        ],
      },
    ];

    const normalized = normalizeDashboardForRender(input);
    expect(normalized[0].trends[0].imageUrl).toContain("futurecdn.net");
  });

  it("dedupes dwell image variants that share the same underlying photo IDs", () => {
    const input: HomeData = [
      {
        id: "mindset",
        title: "Mindset",
        subtitle: "Subtitle",
        variant: "mindset",
        trends: [
          {
            title: "Cultural Curation",
            description: "Description",
            source: "Dwell",
            imageUrl:
              "https://images2.dwell.com/photos/6575684823601102848/7405929074481934336/original.jpg?auto=format&q=35&w=1920",
            imageAlt: "alt",
            slug: "cultural-curation",
            sourceUrl: "https://www.dwell.com/story/1",
            citationUrls: [
              "https://www.dwell.com/story/1",
              "https://www.kinfolk.com/story/1",
            ],
            alternativeImages: [
              {
                imageUrl:
                  "https://images2.dwell.com/photos/6575684823601102848/7405929074481934336/original.jpg?auto=format&q=35&w=1920",
                originUrl: "https://www.dwell.com/story/1",
                provider: "perplexity",
              },
              {
                imageUrl:
                  "https://www.kinfolk.com/wp-content/uploads/2024/03/kinfolk-interior-story.jpg",
                originUrl: "https://www.kinfolk.com/story/1",
                provider: "perplexity",
              },
            ],
          },
          {
            title: "Multi-Sensory Experiences",
            description: "Description",
            source: "Dwell",
            imageUrl:
              "https://images.dwell.com/photos-6575684823601102848/7405929074481934336-large/a-private-residence-in-brooklyn-ny-by-hans-lorei-that-embraces-a-moody-palette.jpg",
            imageAlt: "alt",
            slug: "multi-sensory-experiences",
            sourceUrl: "https://www.dwell.com/story/2",
            citationUrls: [
              "https://www.dwell.com/story/2",
              "https://www.housebeautiful.com/story/2",
            ],
            alternativeImages: [
              {
                imageUrl:
                  "https://images.dwell.com/photos-6575684823601102848/7405929074481934336-large/a-private-residence-in-brooklyn-ny-by-hans-lorei-that-embraces-a-moody-palette.jpg",
                originUrl: "https://www.dwell.com/story/2",
                provider: "perplexity",
              },
              {
                imageUrl:
                  "https://hips.hearstapps.com/hmg-prod/images/20250423-ltainteriors-18-6881359a4df4b.jpg",
                originUrl: "https://www.housebeautiful.com/story/2",
                provider: "perplexity",
              },
            ],
          },
        ],
      },
    ];

    const normalized = normalizeDashboardForRender(input);
    const first = normalized[0].trends[0].imageUrl;
    const second = normalized[0].trends[1].imageUrl;
    expect(first).not.toEqual(second);
  });

  it("preserves manually pinned image selections across normalization", () => {
    const input: HomeData = [
      {
        id: "mindset",
        title: "Mindset",
        subtitle: "Subtitle",
        variant: "mindset",
        trends: [
          {
            title: "Pinned trend",
            description: "Description",
            source: "Dwell",
            imageUrl:
              "https://images2.dwell.com/photos/6575684823601102848/7405929074481934336/original.jpg?auto=format&q=35&w=1920",
            imageAlt: "alt",
            slug: "pinned-trend",
            imagePinned: true,
            sourceUrl: "https://www.dwell.com/story/pinned",
            citationUrls: [
              "https://www.dwell.com/story/pinned",
              "https://www.kinfolk.com/story/pinned",
            ],
            alternativeImages: [
              {
                imageUrl:
                  "https://images2.dwell.com/photos/6575684823601102848/7405929074481934336/original.jpg?auto=format&q=35&w=1920",
                originUrl: "https://www.dwell.com/story/pinned",
                provider: "perplexity",
              },
              {
                imageUrl:
                  "https://www.kinfolk.com/wp-content/uploads/2024/03/kinfolk-interior-story.jpg",
                originUrl: "https://www.kinfolk.com/story/pinned",
                provider: "perplexity",
              },
            ],
          },
          {
            title: "Unpinned trend",
            description: "Description",
            source: "Dwell",
            imageUrl:
              "https://images.dwell.com/photos-6575684823601102848/7405929074481934336-large/a-private-residence-in-brooklyn-ny-by-hans-lorei-that-embraces-a-moody-palette.jpg",
            imageAlt: "alt",
            slug: "unpinned-trend",
            sourceUrl: "https://www.dwell.com/story/unpinned",
            citationUrls: [
              "https://www.dwell.com/story/unpinned",
              "https://www.housebeautiful.com/story/unpinned",
            ],
            alternativeImages: [
              {
                imageUrl:
                  "https://images.dwell.com/photos-6575684823601102848/7405929074481934336-large/a-private-residence-in-brooklyn-ny-by-hans-lorei-that-embraces-a-moody-palette.jpg",
                originUrl: "https://www.dwell.com/story/unpinned",
                provider: "perplexity",
              },
              {
                imageUrl:
                  "https://hips.hearstapps.com/hmg-prod/images/20250423-ltainteriors-18-6881359a4df4b.jpg",
                originUrl: "https://www.housebeautiful.com/story/unpinned",
                provider: "perplexity",
              },
            ],
          },
        ],
      },
    ];

    const normalized = normalizeDashboardForRender(input);
    expect(normalized[0].trends[0].imageUrl).toContain("images2.dwell.com");
    expect(normalized[0].trends[0].imagePinned).toBe(true);
    expect(normalized[0].trends[1].imageUrl).not.toEqual(
      normalized[0].trends[0].imageUrl
    );
  });

  it("preserves manually uploaded local images across normalization", () => {
    const uploadedUrl =
      "/uploads/trend-images/user-1/beauty/sustained-themes/card-1/upload.png";
    const input: HomeData = [
      {
        id: "sustained-themes",
        title: "Sustained Themes",
        subtitle: "Subtitle",
        variant: "default",
        trends: [
          {
            title: "Uploaded trend",
            description: "Description",
            source: "Cosmetics Business",
            imageUrl: uploadedUrl,
            imageAlt: "Uploaded visual",
            slug: "uploaded-trend",
            imagePinned: true,
            sourceUrl:
              "https://cosmeticsbusiness.com/cosmetics-business-reveals-the-top-5-skin-care-2",
            citationUrls: [
              "https://cosmeticsbusiness.com/cosmetics-business-reveals-the-top-5-skin-care-2",
              "https://www.beautyindependent.com/story/uploaded",
            ],
            alternativeImages: [
              {
                imageUrl: uploadedUrl,
                originUrl: uploadedUrl,
                provider: "upload",
              },
              {
                imageUrl:
                  "https://www.beautyindependent.com/wp-content/uploads/2026/01/skincare-NSQ-2026-scaled.jpg",
                originUrl: "https://www.beautyindependent.com/story/uploaded",
                provider: "perplexity",
              },
            ],
          },
        ],
      },
    ];

    const normalized = normalizeDashboardForRender(input, {
      sourceCategory: "beauty",
    });

    expect(normalized[0].trends[0].imageUrl).toBe(uploadedUrl);
    expect(normalized[0].trends[0].imagePinned).toBe(true);
  });

  it("skips low-signal or non-https Home primary candidates when a cited editorial image exists", () => {
    const input: HomeData = [
      {
        id: "point-in-time",
        title: "Point in Time",
        subtitle: "Subtitle",
        variant: "tinted",
        trends: [
          {
            title: "Eco-Friendly Gardening",
            description: "Description",
            source: "Shoppe Objet",
            imageUrl:
              "http://static1.squarespace.com/static/product-shot.jpg?format=1500w",
            imageAlt: "alt",
            slug: "eco-friendly-gardening",
            sourceUrl: "https://shoppeobject.com/blog/2026/2/16/home/body",
            citationUrls: [
              "https://shoppeobject.com/blog/2026/2/16/home/body",
              "https://info.atlantamarket.com/blog/materials-matter-choosing-the-right-outdoor-furniture-materials-for-modern-living",
            ],
            alternativeImages: [
              {
                imageUrl:
                  "https://ik.imagekit.io/kinfolk/wp-content/uploads/2024/05/KF-Share-Card.jpeg",
                originUrl: "https://shoppeobject.com/blog/2026/2/16/home/body",
                provider: "scraped",
              },
              {
                imageUrl:
                  "https://images.squarespace-cdn.com/content/v1/editorial/home-body_Shoppe+Object+Web+Editorial+1.png",
                originUrl: "https://shoppeobject.com/blog/2026/2/16/home/body",
                provider: "scraped",
              },
              {
                imageUrl:
                  "https://info.atlantamarket.com/hubfs/Armen%20Living%20crop.jpg",
                originUrl:
                  "https://info.atlantamarket.com/blog/materials-matter-choosing-the-right-outdoor-furniture-materials-for-modern-living",
                provider: "scraped",
              },
            ],
          },
        ],
      },
    ];

    const normalized = normalizeDashboardForRender(input, {
      sourceCategory: "home",
    });

    expect(normalized[0].trends[0].imageUrl).toBe(
      "https://images.squarespace-cdn.com/content/v1/editorial/home-body_Shoppe+Object+Web+Editorial+1.png"
    );
    expect(normalized[0].trends[0].alternativeImages?.[0]?.imageUrl).toBe(
      "https://images.squarespace-cdn.com/content/v1/editorial/home-body_Shoppe+Object+Web+Editorial+1.png"
    );
  });

  it("realigns Beauty primary source and citations to the selected primary image origin", () => {
    const input: HomeData = [
      {
        id: "mindset",
        title: "Mindset Shifts",
        subtitle: "Subtitle",
        variant: "mindset",
        trends: [
          {
            title: "Tech-Guided Personalization",
            description: "Description",
            source: "British Beauty Council",
            sourceUrl:
              "https://britishbeautycouncil.com/british-beauty-council-partners-with-pattern-to-explore-ais-role-in-beauty-commerce",
            imageUrl:
              "https://beautymatter.com/uploads/2026/01/example-personalization.jpg",
            imageAlt: "alt",
            slug: "tech-guided-personalization",
            citationUrls: [
              "https://britishbeautycouncil.com/british-beauty-council-partners-with-pattern-to-explore-ais-role-in-beauty-commerce",
              "https://beautymatter.com/articles/how-ai-is-shaping-beauty-personalization",
              "https://www.cosmeticsbusiness.com/ai-and-beauty-personalization-guide",
            ],
            alternativeImages: [
              {
                imageUrl:
                  "https://beautymatter.com/uploads/2026/01/example-personalization.jpg",
                originUrl:
                  "https://beautymatter.com/articles/how-ai-is-shaping-beauty-personalization",
                provider: "scraped",
              },
              {
                imageUrl:
                  "https://www.cosmeticsbusiness.com/uploads/2026/01/example-ai-guide.jpg",
                originUrl:
                  "https://www.cosmeticsbusiness.com/ai-and-beauty-personalization-guide",
                provider: "scraped",
              },
            ],
          },
        ],
      },
    ];

    const normalized = normalizeDashboardForRender(input, {
      sourceCategory: "beauty",
    });
    const trend = normalized[0].trends[0];

    expect(trend.imageUrl).toBe(
      "https://beautymatter.com/uploads/2026/01/example-personalization.jpg"
    );
    expect(trend.source).toBe("Beauty Matter");
    expect(trend.sourceUrl).toBe(
      "https://beautymatter.com/articles/how-ai-is-shaping-beauty-personalization"
    );
    expect(trend.citationUrls?.[0]).toBe(
      "https://beautymatter.com/articles/how-ai-is-shaping-beauty-personalization"
    );
  });

  it("preserves a curated verifier fallback instead of promoting unverified AVIF alternatives", () => {
    const fallback = getCuratedDefaultImageUrl("beauty");
    const input: HomeData = [
      {
        id: "emerging-themes",
        title: "Emerging Themes",
        subtitle: "Subtitle",
        variant: "tinted",
        trends: [
          {
            title: "Treatment Beauty Everywhere",
            description: "Description",
            source: "Spate",
            sourceUrl:
              "https://www.spate.nyc/blog/beauty-industry-trends-2026-innovation-investment-shifting",
            imageUrl: fallback,
            imageAlt: "Treatment Beauty Everywhere",
            slug: "treatment-beauty-everywhere",
            alternativeImages: [
              {
                imageUrl:
                  "https://cdn.prod.website-files.com/687007b9a91ba29ace417424/68befc290fcd858d57a06f8c_cursor%201.avif",
                originUrl:
                  "https://www.spate.nyc/blog/beauty-industry-trends-2026-innovation-investment-shifting",
                provider: "citation-meta",
              },
            ],
          },
        ],
      },
    ];

    const normalized = normalizeDashboardForRender(input, {
      sourceCategory: "beauty",
    });
    const trend = normalized[0].trends[0];

    expect(trend.imageUrl).toBe(fallback);
    expect(trend.alternativeImages || []).toHaveLength(0);
    expect(normalized[0].imageQualityCache).toBeUndefined();
  });

  it("can replace a verifier fallback with a trend-specific cached good alternative", () => {
    const fallback = getCuratedDefaultImageUrl("beauty");
    const spaceNkImage =
      "https://www.spacenk.com/on/demandware.static/-/Library-Sites-spacenk-global/default/dw3fcee63e/dedcool-mineral-milk-perfume-space-nk.jpg";
    const input: HomeData = [
      {
        id: "emerging-themes",
        title: "Emerging Themes",
        subtitle: "Subtitle",
        variant: "tinted",
        imageQualityCache: {
          [urlHash(spaceNkImage)]: {
            verdict: {
              is_low_quality: false,
              quality_score: 88,
              primary_reason: "none",
              details:
                "High-resolution product photography that aligns with Treatment Beauty Everywhere.",
              flags: [],
            },
            classified_at: "2026-05-08T00:00:00.000Z",
            model: "claude-haiku-4-5-20251001",
            attempt: "url",
          },
        },
        trends: [
          {
            title: "Treatment Beauty Everywhere",
            description: "Description",
            source: "Spate",
            sourceUrl:
              "https://www.spate.nyc/blog/beauty-industry-trends-2026-innovation-investment-shifting",
            imageUrl: fallback,
            imageAlt: "Treatment Beauty Everywhere",
            slug: "treatment-beauty-everywhere",
            alternativeImages: [
              {
                imageUrl:
                  "https://cdn.prod.website-files.com/687007b9a91ba29ace417424/68befc290fcd858d57a06f8c_cursor%201.avif",
                originUrl:
                  "https://www.spate.nyc/blog/beauty-industry-trends-2026-innovation-investment-shifting",
                provider: "citation-meta",
              },
              {
                imageUrl: spaceNkImage,
                originUrl:
                  "https://www.spacenk.com/uk/fragrance/personal-fragrance/eau-de-parfum/mineral-milk-eau-de-parfum-MUK200057483.html",
                provider: "claude-agent-sdk",
              },
            ],
          },
        ],
      },
    ];

    const normalized = normalizeDashboardForRender(input, {
      sourceCategory: "beauty",
    });
    const trend = normalized[0].trends[0];

    expect(trend.imageUrl).toBe(spaceNkImage);
    expect(trend.sourceUrl).toContain("spacenk.com");
    expect((trend.alternativeImages || []).some((image) =>
      image.imageUrl.endsWith(".avif")
    )).toBe(false);
    expect(normalized[0].imageQualityCache).toBeUndefined();
  });

  it("does not mutate builder-backed home deep dives with editorial fallback repair", () => {
    const input: DeepDiveHomeData = {
      slug: "branded-packaging-for-independents",
      category: "Home",
      trendLabel: "Emerging Trend",
      title: "Branded Packaging for Independents",
      heroImageUrl: "https://www.glassette.com/image.jpg",
      heroSubtitle: "Independent brands are investing in branded packaging.",
      lastUpdated: "2026-03-23",
      heroCitationUrls: ["https://www.glassette.com/us/discover/the-edited-space/independent-brand-packaging"],
      proofPoints: [],
      marketDynamics: { timestamp: "2026-03-23", metrics: [] },
      palette: { timestamp: "2026-03-23", colors: [] },
      fragranceTrends: { timestamp: "2026-03-23", columns: [] },
      designSignals: {
        timestamp: "2026-03-23",
        signals: [
          {
            title: "Independent brand packs in person",
            description: "Merchandising and packaging are converging in indie retail.",
            imageUrl: "https://www.glassette.com/design-signal.jpg",
            staggered: false,
            alternativeImages: [
              {
                imageUrl: "https://www.glassette.com/design-signal.jpg",
                originUrl: "https://www.glassette.com/us/discover/the-edited-space/why-in-person-markets-supercharge-merchandising",
                provider: "scraped",
              },
            ],
            citationUrls: [
              "https://www.glassette.com/us/discover/the-edited-space/why-in-person-markets-supercharge-merchandising",
            ],
          },
        ],
      },
      lifestyle: { timestamp: "2026-03-23", items: [] },
      newsMedia: { timestamp: "2026-03-23", items: [] },
      retailerObservations: { timestamp: "2026-03-23", items: [] },
      tradeShows: { timestamp: "2026-03-23", shows: [] },
      socialTrends: { timestamp: "2026-03-23", platforms: [] },
      socialGallery: { timestamp: "2026-03-23", images: [] },
      strategicSoWhat: {
        title: "So What",
        summary: "Summary",
        takeaways: [],
        metadata: {
          version: "v1",
          author: "codex",
          status: "draft",
          nextReview: "2026-03-30",
        },
        lastUpdated: "2026-03-23",
      },
      sectionGenerationMetadata: {
        proofPoints: {
          surface: "deep-dive",
          category: "home",
          sectionKey: "proofPoints",
          sourceCategory: "home",
          promptHash: "home-deep-dive-builder:proofPoints:scraped-evidence",
          generatedAtUtc: "2026-03-23T00:00:00.000Z",
        },
      },
    };

    const repaired = repairDeepDiveHomeData(input, input.title);

    expect(repaired).toEqual(input);
  });
});
