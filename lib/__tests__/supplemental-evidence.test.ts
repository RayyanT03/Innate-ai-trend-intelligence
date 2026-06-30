import { beforeEach, describe, expect, it, vi } from "vitest";

let mockOutputText =
  '{"urls":["https://www.housebeautiful.com/design-inspiration/a1/story","https://not-approved.example.com/story"]}';
const mockCache = new Map<string, string>();

vi.mock("fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("fs/promises")>();
  return {
    ...actual,
    default: actual,
    mkdir: vi.fn(async () => undefined),
    readFile: vi.fn(async (filePath: string) => {
      const value = mockCache.get(filePath);
      if (typeof value !== "string") {
        throw new Error("ENOENT");
      }
      return value;
    }),
    writeFile: vi.fn(async (filePath: string, contents: string) => {
      mockCache.set(filePath, contents);
    }),
  };
});

vi.mock("@/lib/openai", () => ({
  getOpenAIClient: () => ({
    responses: {
      create: vi.fn(async () => ({
        output_text: mockOutputText,
      })),
    },
  }),
}));

vi.mock("@/lib/trend-evidence", () => ({
  getArticlesByUrls: vi.fn(async (urls: string[]) =>
    urls.includes("https://www.dwell.com/article/already-indexed")
      ? [
          {
            id: 42,
            articleUrl: "https://www.dwell.com/article/already-indexed",
            sourceName: "Dwell",
            title: "Indexed article",
            description: "Indexed description",
            body: "Indexed body",
            effectiveDate: "2026-03-21T00:00:00.000Z",
            effectiveDateUnix: Date.parse("2026-03-21T00:00:00.000Z"),
            weight: 0,
            relevanceScore: 0,
            imageUrls: ["https://images.dwell.com/indexed.jpg"],
            sourceUrl: "https://www.dwell.com/",
            listingUrl: "https://www.dwell.com/",
            rawHtmlPath: "",
            runId: "test",
          },
        ]
      : []),
}));

import { collectSupplementalEvidence } from "@/lib/supplemental-evidence";

describe("supplemental-evidence", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockOutputText =
      '{"urls":["https://www.housebeautiful.com/design-inspiration/a1/story","https://not-approved.example.com/story"]}';
    mockCache.clear();
  });

  it("rejects non-approved supplemental URLs and normalizes fetched approved articles", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        `<!doctype html><html><head>
          <title>Fetched article</title>
          <meta name="description" content="A relevant article">
          <meta property="og:image" content="https://www.housebeautiful.com/fetched.jpg">
          <meta property="article:published_time" content="2026-03-20T12:00:00Z">
        </head><body><article>Strong supporting article body.</article></body></html>`,
        {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        }
      ) as Response
    );

    const result = await collectSupplementalEvidence({
      category: "home",
      trendTitle: "Warm Minimalism",
      provider: "openai",
      maxUrls: 4,
    });

    expect(result.records).toHaveLength(1);
    expect(result.records[0].articleUrl).toBe(
      "https://www.housebeautiful.com/design-inspiration/a1/story"
    );
    expect(result.records[0].title).toBe("Fetched article");
    expect(result.rejectedUrls).toEqual(
      expect.arrayContaining([
        {
          url: "https://not-approved.example.com/story",
          reason: "non-approved source domain",
        },
      ])
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("extracts JSON-LD dates and inline article images from fetched citations", async () => {
    mockOutputText = '{"urls":["https://www.housebeautiful.com/design-inspiration/2025/07/story"]}';
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        `<!doctype html><html><head>
          <title>Fetched article</title>
          <script type="application/ld+json">
            {"@context":"https://schema.org","datePublished":"2025-07-14T10:00:00Z"}
          </script>
        </head><body>
          <article>
            <img src="/images/hero.jpg">
            <img data-src="https://cdn.example.com/detail.jpg">
            Strong supporting article body.
          </article>
        </body></html>`,
        {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        }
      ) as Response
    );

    const result = await collectSupplementalEvidence({
      category: "home",
      trendTitle: "Warm Minimalism",
      provider: "openai",
      maxUrls: 1,
    });

    expect(result.records).toHaveLength(1);
    expect(result.records[0].effectiveDate).toBe("2025-07-14T10:00:00.000Z");
    expect(result.records[0].imageUrls).toEqual([
      "https://www.housebeautiful.com/images/hero.jpg",
      "https://cdn.example.com/detail.jpg",
    ]);
  });

  it("reuses indexed evidence records before attempting remote fetches", async () => {
    mockOutputText = '{"urls":["https://www.dwell.com/article/already-indexed"]}';
    const fetchMock = vi.spyOn(globalThis, "fetch");

    const result = await collectSupplementalEvidence({
      category: "home",
      trendTitle: "Biophilic Design",
      provider: "openai",
      maxUrls: 2,
    });

    expect(result.records[0]?.articleUrl).toBe(
      "https://www.dwell.com/article/already-indexed"
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
