import { afterEach, describe, expect, it, vi } from "vitest";

import {
  auditSource,
  extractSourceUrlsFromValue,
  fetchSourceForAudit,
  heuristicSourceRelevance,
  parseCurlHeadResult,
} from "@/lib/source-audit";

describe("source audit helpers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("extracts only client-visible citation/source URL fields", () => {
    const urls = extractSourceUrlsFromValue({
      sourceUrl: "https://example.com/source#section",
      citationUrls: ["https://example.com/citation", "not-a-url"],
      heroCitationUrls: ["https://example.org/hero"],
      articleUrl: "https://example.net/article",
      alternativeImages: [
        {
          imageUrl: "https://cdn.example.com/image.jpg",
          originUrl: "https://example.com/image-origin",
        },
      ],
    });

    expect(urls.sort()).toEqual([
      "https://example.com/citation",
      "https://example.com/source",
      "https://example.net/article",
      "https://example.org/hero",
    ]);
  });

  it("marks unreachable sources as removable", () => {
    const result = heuristicSourceRelevance(
      {
        category: "home",
        trendTitle: "Circular refillable vessels",
        url: "https://example.com/missing",
        sourcePath: "hub.sourceUrl",
      },
      {
        url: "https://example.com/missing",
        reachable: false,
        status: 404,
      }
    );

    expect(result).toMatchObject({
      verdict: "unreachable",
      confidence: 1,
    });
  });

  it("keeps sources with clear title and excerpt overlap", () => {
    const result = heuristicSourceRelevance(
      {
        category: "beauty",
        trendTitle: "Skin-first makeup",
        trendDescription: "Hybrid skincare makeup and complexion products",
        url: "https://example.com/skin-first",
        sourcePath: "deepDive.keyProofPoints[0]",
      },
      {
        url: "https://example.com/skin-first",
        reachable: true,
        status: 200,
        title: "Skin-first makeup brand launches hybrid skincare foundation",
        description: "Complexion and skincare benefits merge.",
      }
    );

    expect(result.verdict).toBe("relevant");
  });

  it("parses curl HEAD fallback status from redirected responses", () => {
    const result = parseCurlHeadResult(
      "https://example.com/source",
      [
        "HTTP/2 301",
        "location: https://example.com/final",
        "",
        "HTTP/2 404",
        "content-type: text/html",
        "EFFECTIVE_URL:https://example.com/final",
      ].join("\n")
    );

    expect(result).toMatchObject({
      url: "https://example.com/source",
      finalUrl: "https://example.com/final",
      status: 404,
      reachable: false,
    });
  });

  it("extracts article body before navigation boilerplate for fetched pages", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        url: "https://example.com/perfume-shop-boutique",
        headers: new Headers({ "content-type": "text/html" }),
        text: async () => `
          <html>
            <head>
              <meta property="og:title" content="The Perfume Shop launches UK boutique stores as demand for niche scents grows" />
              <meta name="description" content="The Perfume Shop is introducing two boutique stores to the UK this summer." />
            </head>
            <body>
              <nav>Most Read Newsletter Subscribe THG Nutrition CEO unrelated navigation</nav>
              <main>
                <h1>The Perfume Shop launches UK boutique stores as demand for niche scents grows</h1>
                <p>The Perfume Shop is introducing two boutique stores to the UK this summer as part of its continued expansion.</p>
                <p>The stores are designed to make luxury perfumes more accessible and will offer high quality and niche perfumes in a personalised shopping experience.</p>
                <p>Recent studies indicated that the global luxury niche perfume market is projected to grow from 1.77bn in 2025 to 3.03bn by 2033.</p>
              </main>
            </body>
          </html>
        `,
      }))
    );

    const result = await fetchSourceForAudit(
      "https://example.com/perfume-shop-boutique"
    );

    expect(result.excerpt).toContain("two boutique stores to the UK");
    expect(result.excerpt).not.toContain("THG Nutrition CEO");
  });

  it("keeps reachable but non-extractable pages for manual review", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        url: "https://example.com/js-app",
        headers: new Headers({ "content-type": "text/html" }),
        text: async () => "<html><body><script>window.app = true</script></body></html>",
      }))
    );

    const result = await auditSource(
      {
        category: "home",
        trendTitle: "Mocha to Espresso Brown",
        url: "https://example.com/js-app",
        sourcePath: "hub.sourceUrl",
      },
      { useAnthropic: true }
    );

    expect(result).toMatchObject({
      verdict: "borderline",
      action: "review",
    });
    expect(result.reason).toContain("content was not extractable");
  });

  it("keeps transient or bot-blocked failures for manual review", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 403,
        url: "https://example.com/blocked",
        headers: new Headers(),
      }))
    );

    const result = await auditSource(
      {
        category: "beauty",
        trendTitle: "Fragrance discovery retail",
        url: "https://example.com/blocked",
        sourcePath: "hub.sourceUrl",
      },
      { useAnthropic: false }
    );

    expect(result).toMatchObject({
      verdict: "borderline",
      action: "review",
    });
    expect(result.reason).toContain("HTTP 403");
  });
});
