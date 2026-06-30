import { describe, expect, it } from "vitest";

import {
  runDeepDiveSourceQualityGate,
  runDeepDiveSourceQualityGateOrThrow,
  type DeepDiveSourceQualityJudgeClient,
  type DeepDiveSourceQualityJudgeRequest,
} from "@/lib/deep-dive-source-quality-gate";
import type { EvidenceArticleRecord } from "@/lib/trend-evidence";

const TEST_FRESHNESS_NOW = "2026-05-27T00:00:00.000Z";

function article(
  url: string,
  overrides: Partial<EvidenceArticleRecord> = {}
): EvidenceArticleRecord {
  return {
    id: 1,
    articleUrl: url,
    sourceName: "Example",
    title: "Fresh 2026 fragrance trend",
    description: "Fresh 2026 fragrance trend context.",
    body:
      "Fresh 2026 fragrance trend context with enough detail to support the visible claim. ".repeat(
        12
      ),
    effectiveDate: "2026-03-01T00:00:00.000Z",
    effectiveDateUnix: 1772323200,
    weight: 1,
    relevanceScore: 1,
    imageUrls: [],
    sourceUrl: url,
    listingUrl: url,
    rawHtmlPath: "",
    runId: "test",
    ...overrides,
  };
}

function payload(urls: string[]) {
  return {
    slug: "test-trend",
    title: "Test Trend",
    heroDescription: "Fresh fragrance trend.",
    heroCitationUrls: urls.slice(0, 1),
    keyProofPoints: {
      title: "Key Sources",
      timestamp: "2026-05-18",
      items: urls.slice(1).map((url, index) => ({
        title: `Source ${index + 1}`,
        summary: "Fresh fragrance trend proof.",
        sourceLabel: "Example",
        citationUrls: [url],
      })),
    },
  };
}

function captureJudge(action: "keep" | "review" | "remove" = "keep"): {
  client: DeepDiveSourceQualityJudgeClient;
  requests: DeepDiveSourceQualityJudgeRequest[];
} {
  const requests: DeepDiveSourceQualityJudgeRequest[] = [];
  return {
    requests,
    client: {
      async judge(request) {
        requests.push(request);
        return JSON.stringify({
          sources: request.payload.sources.map((source) => ({
            id: source.id,
            action,
            freshnessBasis: "published",
            relevance: action === "remove" ? "irrelevant" : "direct",
            sourceRole: "market-proof",
            claimSupported: action !== "remove",
            supportedAtoms: [],
            unsupportedAtoms: [],
            replacementClaim: "",
            reason: `${action} from test judge`,
          })),
        });
      },
    },
  };
}

describe("deep-dive source-quality gate", () => {
  it("restores missing visible source citations from image provenance before judging", async () => {
    const wgsn = "https://www.wgsn.com/en/blog/key-colours-w-26-27";
    const judge = captureJudge("keep");

    const result = await runDeepDiveSourceQualityGate({
      category: "home",
      slug: "still-ground",
      freshnessNow: TEST_FRESHNESS_NOW,
      payload: {
        slug: "still-ground",
        title: "Still Ground",
        heroDescription: "Grounded colour and material signals.",
        keyProofPoints: {
          title: "Key Sources",
          timestamp: "2026-05-18",
          items: [
            {
              title: "Key Colours A/W 26/27",
              sourceLabel: "WGSN",
              summary: "WGSN colour direction supports grounded browns.",
              citationUrls: [],
              alternativeImages: [
                {
                  imageUrl: "https://example-cdn.test/wgsn.jpg",
                  originUrl: wgsn,
                },
              ],
            },
          ],
        },
      },
      fetchMissing: false,
      articlesByUrl: new Map([
        [
          wgsn,
          article(wgsn, {
            sourceName: "WGSN",
            title: "Key Colours A/W 26/27",
            description: "WGSN colour direction for A/W 26/27.",
            effectiveDate: "2026-01-10T00:00:00.000Z",
          }),
        ],
      ]),
      judgeClient: judge.client,
    });

    expect(judge.requests[0].payload.sources.map((source) => source.url)).toEqual([
      wgsn,
    ]);
    expect(result.report.citationIntegrity).toMatchObject({
      recoveredCount: 1,
      initialViolationCount: 0,
      finalViolationCount: 0,
    });
    expect(result.data.keyProofPoints.items[0].citationUrls).toEqual([wgsn]);
  });

  it("removes citationless visible source cards that have no recoverable provenance", async () => {
    const fresh = "https://example.com/fresh";

    const result = await runDeepDiveSourceQualityGate({
      category: "home",
      slug: "source-card-without-url",
      freshnessNow: TEST_FRESHNESS_NOW,
      payload: {
        slug: "source-card-without-url",
        title: "Source Card Without URL",
        heroDescription: "Fresh fragrance trend.",
        heroCitationUrls: [fresh],
        keyProofPoints: {
          title: "Key Sources",
          timestamp: "2026-05-18",
          items: [
            {
              title: "NY NOW Unveils 2026 Winter Market Lineup",
              sourceLabel: "NY NOW",
              summary: "A source card with no clickable URL.",
              citationUrls: [],
            },
          ],
        },
      },
      fetchMissing: false,
      useLlm: false,
      articlesByUrl: new Map([[fresh, article(fresh)]]),
    });

    expect(result.data.keyProofPoints.items).toEqual([]);
    expect(result.removedItems.map((item) => item.path)).toContain(
      "keyProofPoints.items[0]"
    );
    expect(result.report.citationIntegrity).toMatchObject({
      initialViolationCount: 1,
      finalViolationCount: 0,
    });
    expect(result.report.status).toBe("passed");
  });

  it("throws when citationless visible source cards leave no usable source evidence", async () => {
    await expect(
      runDeepDiveSourceQualityGateOrThrow({
        category: "home",
        slug: "empty-source-card-only",
        freshnessNow: TEST_FRESHNESS_NOW,
        payload: {
          slug: "empty-source-card-only",
          title: "Empty Source Card Only",
          keyProofPoints: {
            title: "Key Sources",
            timestamp: "2026-05-18",
            items: [
              {
                title: "NY NOW Unveils 2026 Winter Market Lineup",
                sourceLabel: "NY NOW",
                summary: "A source card with no clickable URL.",
                citationUrls: [],
              },
            ],
          },
        },
        fetchMissing: false,
        useLlm: false,
      })
    ).rejects.toThrow("No acceptable fresh/relevant deep-dive sources");
  });

  it("sends every visible source to the LLM judge before publishing", async () => {
    const fresh = "https://example.com/fresh";
    const second = "https://example.com/second";
    const judge = captureJudge("keep");

    const result = await runDeepDiveSourceQualityGate({
      category: "home",
      slug: "test-trend",
      freshnessNow: TEST_FRESHNESS_NOW,
      payload: payload([fresh, second]),
      fetchMissing: false,
      articlesByUrl: new Map([
        [fresh, article(fresh)],
        [second, article(second)],
      ]),
      judgeClient: judge.client,
    });

    expect(judge.requests).toHaveLength(1);
    expect(judge.requests[0].payload.sources.map((source) => source.url)).toEqual([
      fresh,
      second,
    ]);
    expect(judge.requests[0].system).toContain("Paywalled, subscription, or auth-blocked");
    expect(judge.requests[0].system).not.toContain("Updated 2025/2026");
    expect(judge.requests[0].payload.policy.freshnessCutoffUtc).toBe(
      "2025-10-29T00:00:00.000Z"
    );
    expect(judge.requests[0].payload.policy.freshness).toContain("2025-10-29");
    expect(judge.requests[0].payload.policy.sourceScope).toContain(
      "visibleTitle, visibleClaim, and claimAtoms"
    );
    expect(judge.requests[0].payload.sources[0]).toHaveProperty("claimAtoms");
    expect(result.report.llm).toMatchObject({
      attempted: true,
      judged: 2,
      keep: 2,
    });
    expect(result.report.finalVisibleSourceCount).toBe(2);
    expect(result.data).toMatchObject({
      sourceQuality: {
        status: "passed",
      },
    });
  });

  it("keeps a fresh relevant source without editing broad copy just because exact atoms are unsupported", async () => {
    const fresh = "https://example.com/body-mists";
    const requests: DeepDiveSourceQualityJudgeRequest[] = [];
    const result = await runDeepDiveSourceQualityGate({
      category: "beauty",
      slug: "body-mists",
      freshnessNow: TEST_FRESHNESS_NOW,
      payload: {
        slug: "body-mists",
        title: "Body Mist Momentum",
        heroDescription: "Body mists are gaining relevance.",
        heroCitationUrls: [fresh],
        keyProofPoints: {
          title: "Key Sources",
          timestamp: "2026-05-18",
          items: [
            {
              title: "Body mist proof",
              summary:
                "Body mists are gaining mainstream relevance with +107% European growth and Sol de Janeiro ranking first.",
              sourceLabel: "Example",
              citationUrls: [fresh],
            },
          ],
        },
      },
      fetchMissing: false,
      articlesByUrl: new Map([
        [
          fresh,
          article(fresh, {
            title: "Body mists gain mainstream relevance",
            body:
              "Body mists are gaining mainstream relevance in 2026 with shoppers seeking lighter scent formats. ".repeat(
                14
              ),
          }),
        ],
      ]),
      judgeClient: {
        async judge(request) {
          requests.push(request);
          return JSON.stringify({
            sources: request.payload.sources.map((source) => ({
              id: source.id,
              action: "keep",
              freshnessBasis: "published",
              relevance: "direct",
              sourceRole: "market-proof",
              claimSupported: true,
              supportedAtoms: ["2026"],
              unsupportedAtoms: ["+107%", "Sol de Janeiro"],
              replacementClaim:
                "Body mists are gaining mainstream relevance as shoppers seek lighter scent formats.",
              reason:
                "Fresh source supports the general body-mist trend but not the exact growth figure or named ranking.",
            })),
          });
        },
      },
    });

    expect(requests[0].payload.sources[1].claimAtoms).toEqual(
      expect.arrayContaining(["+107%", "Sol de Janeiro"])
    );
    expect(result.data.keyProofPoints.items[0].summary).toBe(
      "Body mists are gaining mainstream relevance with +107% European growth and Sol de Janeiro ranking first."
    );
    expect(result.report.finalVisibleSourceCount).toBe(2);
  });

  it("removes a metric when its exact value is unsupported", async () => {
    const fresh = "https://example.com/pdrn";

    const result = await runDeepDiveSourceQualityGate({
      category: "beauty",
      slug: "pdrn",
      freshnessNow: TEST_FRESHNESS_NOW,
      payload: {
        slug: "pdrn",
        title: "PDRN Repair",
        heroDescription: "PDRN is appearing in repair-led skincare.",
        heroCitationUrls: [fresh],
        marketDynamics: {
          title: "Market Dynamics",
          timestamp: "2026-05-18",
          metrics: [
            {
              label: "UK searches",
              value: "+700%",
              description: "Searches rose +700% in the UK.",
              citationUrls: [fresh],
            },
          ],
        },
      },
      fetchMissing: false,
      articlesByUrl: new Map([
        [
          fresh,
          article(fresh, {
            title: "PDRN repair skincare trend",
            body:
              "PDRN is appearing in repair-led skincare routines in 2026. ".repeat(
                16
              ),
          }),
        ],
      ]),
      judgeClient: {
        async judge(request) {
          return JSON.stringify({
            sources: request.payload.sources.map((source) => ({
              id: source.id,
              action: "keep",
              freshnessBasis: "published",
              relevance: "direct",
              sourceRole: "market-proof",
              claimSupported: true,
              supportedAtoms: ["PDRN", "2026"],
              unsupportedAtoms: ["+700%"],
              replacementClaim: "PDRN is appearing in repair-led skincare.",
              reason: "The source supports PDRN repair, but not +700%.",
            })),
          });
        },
      },
    });

    expect(result.data.marketDynamics.metrics).toEqual([]);
    expect(result.removedItems.map((item) => item.path)).toContain(
      "marketDynamics.metrics[0]"
    );
  });

  it("keeps a direct fresh source when the LLM flags only unsupported neighboring hero specifics", async () => {
    const fresh = "https://example.com/art-deco-2026";

    const result = await runDeepDiveSourceQualityGate({
      category: "home",
      slug: "neo-deco",
      freshnessNow: TEST_FRESHNESS_NOW,
      payload: {
        slug: "neo-deco",
        title: "Neo Deco Glamour Revival",
        heroDescription:
          "Art Deco is mounting a comeback in 2026 with searches up 22% and 144%, plus separate Pinterest and Lalique examples.",
        heroCitationUrls: [fresh],
      },
      fetchMissing: false,
      articlesByUrl: new Map([
        [
          fresh,
          article(fresh, {
            title: "Art Deco interiors return in 2026",
            body:
              "Art Deco interiors are returning in 2026, with searches up 22% and Art Deco bathroom searches up 144%. ".repeat(
                12
              ),
          }),
        ],
      ]),
      judgeClient: {
        async judge(request) {
          return JSON.stringify({
            sources: request.payload.sources.map((source) => ({
              id: source.id,
              action: "remove",
              freshnessBasis: "published",
              relevance: "direct",
              sourceRole: "market-proof",
              claimSupported: false,
              supportedAtoms: ["22%", "144%", "2026"],
              unsupportedAtoms: ["805%", "494%", "Lalique Beauty"],
              replacementClaim: "",
              reason:
                "The source supports only the Art Deco search data, not every adjacent example in the hero claim.",
            })),
          });
        },
      },
    });

    expect(result.report.finalVisibleSourceCount).toBe(1);
    expect(result.decisions[0]).toMatchObject({
      action: "keep",
    });
    expect(result.data.heroDescription).toContain("Lalique");
  });

  it("keeps a direct supported source when the judge reason uses negated hard-failure language", async () => {
    const fresh = "https://example.com/heimtextil-2026";
    const result = await runDeepDiveSourceQualityGate({
      category: "home",
      slug: "digital-hand",
      freshnessNow: TEST_FRESHNESS_NOW,
      payload: payload([fresh]),
      fetchMissing: false,
      articlesByUrl: new Map([
        [
          fresh,
          article(fresh, {
            title: "Conscious Living with Character: Heimtextil 2026",
            description:
              "Natural materials, craftsmanship, and artificial intelligence at Heimtextil 2026.",
            effectiveDate: "2025-12-05T00:00:00.000Z",
          }),
        ],
      ]),
      judgeClient: {
        async judge(request) {
          return JSON.stringify({
            sources: request.payload.sources.map((source) => ({
              id: source.id,
              action: "remove",
              freshnessBasis: "published",
              relevance: "direct",
              sourceRole: "market-proof",
              claimSupported: true,
              supportedAtoms: ["2026"],
              unsupportedAtoms: [],
              replacementClaim: "",
              reason:
                "Fresh and direct: AI and craftsmanship are complementary, not contradictory, and visibly support the trend.",
            })),
          });
        },
      },
    });

    expect(result.report.finalVisibleSourceCount).toBe(1);
    expect(result.report.llm.remove).toBe(1);
    expect(result.decisions[0]).toMatchObject({
      action: "keep",
    });
    expect(result.removedItems).toHaveLength(0);
  });

  it("does not let stale wording remove a deterministic-fresh directly supported source", async () => {
    const fresh = "https://example.com/wgsn-luminous-blue-2027";
    const result = await runDeepDiveSourceQualityGate({
      category: "home",
      slug: "luminous-blue",
      freshnessNow: TEST_FRESHNESS_NOW,
      payload: payload([fresh]),
      fetchMissing: false,
      articlesByUrl: new Map([
        [
          fresh,
          article(fresh, {
            title: "WGSN and Coloro reveal Colour of the Year 2027: Luminous Blue",
            description: "WGSN announces Luminous Blue as a 2027 colour direction.",
            effectiveDate: "2026-01-15T00:00:00.000Z",
          }),
        ],
      ]),
      judgeClient: {
        async judge(request) {
          return JSON.stringify({
            sources: request.payload.sources.map((source) => ({
              id: source.id,
              action: "remove",
              freshnessBasis: "published",
              relevance: "direct",
              sourceRole: "market-proof",
              claimSupported: true,
              supportedAtoms: ["WGSN", "2027"],
              unsupportedAtoms: [],
              replacementClaim: "",
              reason:
                "Stale source: published 2027-01-01, before the freshness cutoff. It is otherwise direct and supports the WGSN Luminous Blue trend.",
            })),
          });
        },
      },
    });

    expect(result.report.finalVisibleSourceCount).toBe(1);
    expect(result.decisions[0]).toMatchObject({
      action: "keep",
    });
  });

  it("removes review verdicts that explicitly do not substantively support the claim", async () => {
    const weak = "https://example.com/weak-market-context";
    const result = await runDeepDiveSourceQualityGate({
      category: "home",
      slug: "rituals",
      freshnessNow: TEST_FRESHNESS_NOW,
      payload: payload([weak]),
      fetchMissing: false,
      articlesByUrl: new Map([[weak, article(weak)]]),
      judgeClient: {
        async judge(request) {
          return JSON.stringify({
            sources: request.payload.sources.map((source) => ({
              id: source.id,
              action: "review",
              freshnessBasis: "published",
              relevance: "market-context",
              sourceRole: "market-proof",
              claimSupported: false,
              supportedAtoms: ["2026"],
              unsupportedAtoms: [],
              replacementClaim: "",
              reason:
                "Fresh and adjacent, but no specific evidence for this trend and insufficient to serve as key-source proof.",
            })),
          });
        },
      },
    });

    expect(result.report.finalVisibleSourceCount).toBe(0);
    expect(result.decisions[0]).toMatchObject({
      action: "remove",
    });
    expect(result.decisions[0].reasons).toContain("llm-remove");
  });

  it("does not let the LLM resurrect deterministic hard removals", async () => {
    const gated = "https://example.com/events/uk-home-fragrance-market";
    const judge = captureJudge("keep");

    const result = await runDeepDiveSourceQualityGate({
      category: "home",
      slug: "test-trend",
      freshnessNow: TEST_FRESHNESS_NOW,
      payload: payload([gated]),
      fetchMissing: false,
      articlesByUrl: new Map([[gated, article(gated)]]),
      judgeClient: judge.client,
    });

    expect(judge.requests[0].payload.sources).toHaveLength(1);
    expect(result.report.finalVisibleSourceCount).toBe(0);
    expect(result.decisions[0]).toMatchObject({
      action: "remove",
      reasons: ["landing-or-event"],
    });
  });

  it("does not let the LLM resurrect exact stale dates", async () => {
    const stale = "https://example.com/stale-fragrance";
    const judge = captureJudge("keep");

    const result = await runDeepDiveSourceQualityGate({
      category: "beauty",
      slug: "test-trend",
      freshnessNow: TEST_FRESHNESS_NOW,
      payload: payload([stale]),
      fetchMissing: false,
      articlesByUrl: new Map([
        [
          stale,
          article(stale, {
            effectiveDate: "2025-09-30T00:00:00.000Z",
            effectiveDateUnix: 1759190400,
          }),
        ],
      ]),
      judgeClient: judge.client,
    });

    expect(result.report.finalVisibleSourceCount).toBe(0);
    expect(result.decisions[0]).toMatchObject({
      action: "remove",
      reasons: ["stale-source"],
      freshness: {
        date: "2025-09-30T00:00:00.000Z",
        passes: false,
      },
    });
  });

  it("does not hard-remove paywalled or subscription reports when metadata is fresh and relevant", async () => {
    const report = "https://knowledge-sourcing.com/report/uk-home-fragrance-market";
    const judge = captureJudge("review");

    const result = await runDeepDiveSourceQualityGate({
      category: "home",
      slug: "test-trend",
      freshnessNow: TEST_FRESHNESS_NOW,
      payload: payload([report]),
      fetchMissing: false,
      articlesByUrl: new Map([
        [
          report,
          article(report, {
            title: "UK home fragrance market outlook 2026",
            description: "Home fragrance market context and vessel packaging signals.",
            effectiveDate: "2026-02-01T00:00:00.000Z",
          }),
        ],
      ]),
      judgeClient: judge.client,
    });

    expect(result.report.finalVisibleSourceCount).toBe(1);
    expect(result.decisions[0]).toMatchObject({
      action: "keep",
    });
    expect(result.decisions[0].reasons).toContain("llm-keep");
  });

  it("treats proxied image URLs as deterministic direct assets", async () => {
    const proxied =
      "https://coveteur.com/_next/image?url=https%3A%2F%2Fassets.coveteur.com%2Fwp-content%2Fuploads%2F2026%2F02%2F64964721.png&w=1080&q=75";
    const judge = captureJudge("keep");

    const result = await runDeepDiveSourceQualityGate({
      category: "beauty",
      slug: "test-trend",
      freshnessNow: TEST_FRESHNESS_NOW,
      payload: payload([proxied]),
      fetchMissing: false,
      articlesByUrl: new Map([[proxied, article(proxied)]]),
      judgeClient: judge.client,
    });

    expect(result.report.finalVisibleSourceCount).toBe(0);
    expect(result.decisions[0]).toMatchObject({
      action: "remove",
      reasons: ["direct-asset"],
    });
  });

  it("removes unresolved LLM review verdicts when freshness is still not proven", async () => {
    const undated = "https://example.com/undated";
    const judge = captureJudge("review");

    const result = await runDeepDiveSourceQualityGate({
      category: "beauty",
      slug: "test-trend",
      freshnessNow: TEST_FRESHNESS_NOW,
      payload: payload([undated]),
      fetchMissing: false,
      articlesByUrl: new Map([
        [
          undated,
          article(undated, {
            effectiveDate: "",
            effectiveDateUnix: 0,
            title: "Fresh fragrance 2026 but no reliable page date",
          }),
        ],
      ]),
      judgeClient: judge.client,
    });

    expect(result.report.llm.review).toBe(1);
    expect(result.report.finalVisibleSourceCount).toBe(0);
    expect(result.decisions[0].reasons).toContain("llm-remove");
  });

  it("publishes deterministic-pruned output with an ops warning when the LLM fails", async () => {
    const fresh = "https://example.com/fresh";
    const result = await runDeepDiveSourceQualityGate({
      category: "home",
      slug: "test-trend",
      freshnessNow: TEST_FRESHNESS_NOW,
      payload: payload([fresh]),
      fetchMissing: false,
      articlesByUrl: new Map([[fresh, article(fresh)]]),
      judgeClient: {
        async judge() {
          throw new Error("simulated judge outage");
        },
      },
    });

    expect(result.report.status).toBe("warning");
    expect(result.report.warning).toMatchObject({
      code: "llm-judge-unavailable",
    });
    expect(result.report.finalVisibleSourceCount).toBe(1);
  });

  it("throws when no fresh or relevant sources survive", async () => {
    const gated = "https://example.com/events/uk-home-fragrance-market";
    const judge = captureJudge("keep");

    await expect(
      runDeepDiveSourceQualityGateOrThrow({
        category: "home",
        slug: "test-trend",
        freshnessNow: TEST_FRESHNESS_NOW,
        payload: payload([gated]),
        fetchMissing: false,
        articlesByUrl: new Map([[gated, article(gated)]]),
        judgeClient: judge.client,
      })
    ).rejects.toThrow("No acceptable fresh/relevant deep-dive sources");
  });
});
