import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  assessDeepDiveTargetPayloadSafetySync,
  assessHubSectionDeepDiveLinkSafetySync,
  collectHubSectionTrendSlugs,
  filterDeepDiveRefreshNotificationLedgerForClient,
  loadCurrentHubDeepDiveTargetIndex,
} from "@/lib/deep-dive-target-safety";
import type { DeepDiveRefreshNotificationLedger } from "@/lib/deep-dive-refresh-notifications";

async function writeJson(filePath: string, data: unknown): Promise<void> {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  await fs.promises.writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

async function writeActiveDeepDive(input: {
  cacheRoot: string;
  category: "home" | "beauty";
  slug: string;
  version?: string;
  data: Record<string, unknown>;
}): Promise<void> {
  const version = input.version || "v1";
  const dir = path.join(input.cacheRoot, input.category, input.slug);
  await fs.promises.mkdir(dir, { recursive: true });
  await fs.promises.writeFile(path.join(dir, "active.txt"), version, "utf8");
  await writeJson(path.join(dir, `${version}.json`), {
    generatedAt: "2026-06-01T00:00:00.000Z",
    promptHash: "test",
    model: "test",
    data: input.data,
  });
}

async function writeActiveHubSection(input: {
  cacheRoot: string;
  dashboardCategory: string;
  sectionId: string;
  version?: string;
  trends: Array<Record<string, unknown>>;
}): Promise<void> {
  const version = input.version || "v1";
  const dir = path.join(
    input.cacheRoot,
    input.dashboardCategory,
    "sections",
    input.sectionId
  );
  await fs.promises.mkdir(dir, { recursive: true });
  await fs.promises.writeFile(path.join(dir, "active.txt"), version, "utf8");
  await writeJson(path.join(dir, `${version}.json`), {
    data: {
      id: input.sectionId,
      title: "Active Section",
      trends: input.trends,
    },
  });
}

function beautyPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    slug: "food-coded-deodorant",
    title: "Food-Coded Deodorant",
    heroDescription: "Food-coded cues are moving into functional body care.",
    heroCitationUrls: ["https://www.cosmeticsbusiness.com/food-coded-deodorant"],
    keyProofPoints: {
      items: [
        {
          title: "Functional scent becomes playful",
          summary: "Food-coded scent notes show body care becoming more collectible.",
          sourceLabel: "Cosmetics Business",
          citationUrls: ["https://www.cosmeticsbusiness.com/food-coded-deodorant"],
        },
      ],
    },
    marketDynamics: {
      metrics: [
        {
          label: "Body care launches",
          value: "Rising",
          description: "Multiple recent launches use food-coded scent positioning.",
          citationUrls: ["https://www.cosmeticsbusiness.com/food-coded-deodorant"],
        },
      ],
    },
    ...overrides,
  };
}

describe("deep-dive target safety", () => {
  it("builds the current client allowlist from promoted card pools and active versions", async () => {
    const cacheRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "deep-dive-target-index-")
    );
    await writeActiveDeepDive({
      cacheRoot,
      category: "beauty",
      slug: "food-coded-deodorant",
      data: beautyPayload(),
    });
    await writeActiveDeepDive({
      cacheRoot,
      category: "beauty",
      slug: "active-section-only",
      data: beautyPayload({ slug: "active-section-only", title: "Active Section Only" }),
    });
    await writeActiveHubSection({
      cacheRoot,
      dashboardCategory: "beauty-overview",
      sectionId: "active-product-trends",
      trends: [
        {
          slug: "active-section-only",
          title: "Active Section Only",
          deepDiveStatus: "ready",
        },
        {
          slug: "active-section-pending",
          title: "Active Section Pending",
        },
      ],
    });
    await writeJson(
      path.join(cacheRoot, "beauty-overview", "sections", "product-trends", "card-pool.json"),
      {
        cards: [
          {
            slug: "food-coded-deodorant",
            title: "Food-Coded Deodorant",
            status: "promoted",
          },
          {
            slug: "festival-beauty-bold-and-playful",
            title: "Festival Beauty: Bold and Playful",
            status: "hidden",
            deepDiveStatus: "ready",
          },
          {
            slug: "pending-no-active-cache",
            title: "Pending No Active Cache",
            status: "promoted",
          },
        ],
      }
    );

    const index = await loadCurrentHubDeepDiveTargetIndex(cacheRoot);

    expect(index.promotedKeys.has("beauty/food-coded-deodorant")).toBe(true);
    expect(index.readyPromotedKeys.has("beauty/food-coded-deodorant")).toBe(true);
    expect(index.promotedKeys.has("beauty/active-section-only")).toBe(true);
    expect(index.readyPromotedKeys.has("beauty/active-section-only")).toBe(true);
    expect(index.promotedKeys.has("beauty/active-section-pending")).toBe(true);
    expect(index.readyPromotedKeys.has("beauty/active-section-pending")).toBe(false);
    expect(index.readyPromotedKeys.has("beauty/festival-beauty-bold-and-playful")).toBe(false);
    expect(index.readyPromotedKeys.has("beauty/pending-no-active-cache")).toBe(false);
  });

  it("accepts current clean payloads and blocks hidden template payloads", async () => {
    const cacheRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "deep-dive-target-safety-")
    );
    await writeActiveDeepDive({
      cacheRoot,
      category: "beauty",
      slug: "food-coded-deodorant",
      data: beautyPayload(),
    });
    await writeJson(
      path.join(cacheRoot, "beauty-overview", "sections", "product-trends", "card-pool.json"),
      {
        cards: [
          {
            slug: "food-coded-deodorant",
            title: "Food-Coded Deodorant",
            status: "promoted",
          },
        ],
      }
    );
    const index = await loadCurrentHubDeepDiveTargetIndex(cacheRoot);

    expect(
      assessDeepDiveTargetPayloadSafetySync({
        category: "beauty",
        slug: "food-coded-deodorant",
        data: beautyPayload(),
        index,
      })
    ).toMatchObject({ safe: true, realVisibleSourceUrlCount: 1 });

    expect(
      assessDeepDiveTargetPayloadSafetySync({
        category: "beauty",
        slug: "festival-beauty-bold-and-playful",
        data: beautyPayload({
          title: "Festival Beauty: Bold and Playful",
          heroDescription: "Festival Beauty: The New Frontier",
          imageUrl: "https://example.com/temp-image.jpg",
          marketDynamics: {
            metrics: [
              {
                label: "Gen Z Adoption Rate",
                value: "78%",
                description: "Mar 04, 2026 02:12 AM",
                citationUrls: ["https://wokewaves.com/celebs/chappell-roan"],
              },
            ],
          },
        }),
        index,
      }).reasons
    ).toEqual(
      expect.arrayContaining([
        "not-current-hub-promoted",
        "not-current-hub-ready",
        "template-marker:example-placeholder-image",
        "template-marker:template-gen-z-adoption-rate",
        "template-marker:template-mar-04-2026-timestamp",
      ])
    );
  });

  it("filters legacy notification matches that point at hidden or template deep dives", async () => {
    const cacheRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "deep-dive-target-notifications-")
    );
    await writeActiveDeepDive({
      cacheRoot,
      category: "beauty",
      slug: "food-coded-deodorant",
      version: "v2",
      data: beautyPayload(),
    });
    await writeActiveDeepDive({
      cacheRoot,
      category: "beauty",
      slug: "festival-beauty-bold-and-playful",
      version: "v2",
      data: beautyPayload({
        title: "Festival Beauty: Bold and Playful",
        imageUrl: "https://example.com/temp-image.jpg",
      }),
    });
    await writeJson(
      path.join(cacheRoot, "beauty-overview", "sections", "product-trends", "card-pool.json"),
      {
        cards: [
          {
            slug: "food-coded-deodorant",
            title: "Food-Coded Deodorant",
            status: "promoted",
          },
        ],
      }
    );

    const filtered = await filterDeepDiveRefreshNotificationLedgerForClient(
      notificationLedger(),
      { cacheRoot }
    );

    const latest = filtered.runs[0];
    expect(latest.stats.addedMatchCount).toBe(1);
    expect(latest.stats.unmatchedNewSourceCount).toBe(1);
    expect(latest.sources).toHaveLength(1);
    expect(latest.sources[0]).toMatchObject({
      title: "Food-coded deodorants make functional fragrance playful",
      outcome: "added",
    });
    expect(latest.sources[0].matches).toHaveLength(1);
    expect(
      latest.sources.some((source) =>
        source.title.includes("Chappell Roan")
      )
    ).toBe(false);
  });

  it("filters client-excluded M&S sources and White Lotus targets from notifications", async () => {
    const cacheRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "deep-dive-target-client-policy-")
    );
    for (const slug of [
      "food-coded-deodorant",
      "white-lotus-thai-resort-mood",
    ]) {
      await writeActiveDeepDive({
        cacheRoot,
        category: "beauty",
        slug,
        version: "v2",
        data: beautyPayload({
          slug,
          title:
            slug === "white-lotus-thai-resort-mood"
              ? "White Lotus Thai Resort Mood"
              : "Food-Coded Deodorant",
        }),
      });
    }
    await writeJson(
      path.join(cacheRoot, "beauty-overview", "sections", "product-trends", "card-pool.json"),
      {
        cards: [
          {
            slug: "food-coded-deodorant",
            title: "Food-Coded Deodorant",
            status: "promoted",
          },
          {
            slug: "white-lotus-thai-resort-mood",
            title: "White Lotus Thai Resort Mood",
            status: "promoted",
          },
        ],
      }
    );

    const ledger = notificationLedger();
    ledger.runs[0].sources.push(
      {
        id: 3,
        sourceName: "TheIndustry.beauty",
        title: "M&S boss pay cut by £3 million following cyber attack",
        articleUrl: "https://theindustry.beauty/ms-boss-pay-cut",
        normalizedUrl: "https://theindustry.beauty/ms-boss-pay-cut",
        description: "A corporate M&S update.",
        effectiveDate: "2026-05-30T00:00:00.000Z",
        scrapedAtUtc: "2026-06-01T00:00:00.000Z",
        outcome: "added",
        matches: [
          {
            category: "beauty",
            slug: "food-coded-deodorant",
            trendTitle: "Food-Coded Deodorant",
            score: 18,
            matchedTerms: ["retail"],
            insertionPath: "keyProofPoints.items[1]",
            appliedVersion: "v2",
            quality: {
              accepted: true,
              finalVisibleSourceCount: 1,
              decisions: [],
            },
          },
        ],
        rejections: [],
      },
      {
        id: 4,
        sourceName: "Homes & Gardens",
        title: "White Lotus interiors are everywhere",
        articleUrl: "https://example.com/white-lotus-interiors",
        normalizedUrl: "https://example.com/white-lotus-interiors",
        description: "A White Lotus decor recap.",
        effectiveDate: "2026-05-30T00:00:00.000Z",
        scrapedAtUtc: "2026-06-01T00:00:00.000Z",
        outcome: "added",
        matches: [
          {
            category: "beauty",
            slug: "white-lotus-thai-resort-mood",
            trendTitle: "White Lotus Thai Resort Mood",
            score: 18,
            matchedTerms: ["white", "lotus"],
            insertionPath: "keyProofPoints.items[1]",
            appliedVersion: "v2",
            quality: {
              accepted: true,
              finalVisibleSourceCount: 1,
              decisions: [],
            },
          },
        ],
        rejections: [],
      }
    );
    ledger.runs[0].stats.newSourceCount = 4;

    const filtered = await filterDeepDiveRefreshNotificationLedgerForClient(
      ledger,
      { cacheRoot }
    );

    const titles = filtered.runs[0].sources.map((source) => source.title);
    expect(titles).toContain(
      "Food-coded deodorants make functional fragrance playful"
    );
    expect(titles).not.toContain(
      "M&S boss pay cut by £3 million following cyber attack"
    );
    expect(titles).not.toContain("White Lotus interiors are everywhere");
  });

  it("blocks historical hub section versions that link removed deep-dive targets", async () => {
    const cacheRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "hub-section-link-safety-")
    );
    await writeActiveDeepDive({
      cacheRoot,
      category: "beauty",
      slug: "food-coded-deodorant",
      data: beautyPayload(),
    });
    await writeJson(
      path.join(cacheRoot, "beauty-overview", "sections", "product-trends", "card-pool.json"),
      {
        cards: [
          {
            slug: "food-coded-deodorant",
            title: "Food-Coded Deodorant",
            status: "promoted",
          },
        ],
      }
    );
    const index = await loadCurrentHubDeepDiveTargetIndex(cacheRoot);
    const historicalSection = {
      id: "product-trends",
      title: "Historical Product Trends",
      trends: [
        {
          slug: "food-coded-deodorant",
          title: "Food-Coded Deodorant",
        },
        {
          slug: "festival-beauty-bold-and-playful",
          title: "Festival Beauty: Bold and Playful",
        },
      ],
    };

    expect(collectHubSectionTrendSlugs(historicalSection)).toEqual([
      "festival-beauty-bold-and-playful",
      "food-coded-deodorant",
    ]);
    expect(
      assessHubSectionDeepDiveLinkSafetySync({
        category: "beauty",
        data: historicalSection,
        index,
      })
    ).toMatchObject({
      safe: false,
      unsafeTargets: [
        {
          category: "beauty",
          slug: "festival-beauty-bold-and-playful",
          reasons: ["not-current-hub-promoted", "not-current-hub-ready"],
        },
      ],
    });
  });
});

function notificationLedger(): DeepDiveRefreshNotificationLedger {
  return {
    schemaVersion: 1,
    updatedAtUtc: "2026-06-01T00:00:00.000Z",
    runs: [
      {
        schemaVersion: 1,
        runId: "run-latest",
        mode: "post-scrape",
        applied: true,
        status: "warning",
        sinceUtc: "2026-05-25T00:00:00.000Z",
        startedAtUtc: "2026-06-01T00:00:00.000Z",
        completedAtUtc: "2026-06-01T00:01:00.000Z",
        articleCount: 2,
        targetCount: 2,
        acceptedCount: 2,
        rejectedCount: 0,
        stats: {
          newSourceCount: 2,
          addedSourceCount: 2,
          addedMatchCount: 2,
          unmatchedNewSourceCount: 0,
          duplicateSourceCount: 0,
          qualityRejectedSourceCount: 0,
          skippedByCapSourceCount: 0,
          errorSourceCount: 0,
          warningCount: 0,
        },
        targets: [],
        sources: [
          {
            id: 1,
            sourceName: "Beauty Matter",
            title: "Food-coded deodorants make functional fragrance playful",
            articleUrl: "https://beautymatter.com/articles/food-coded-deodorant",
            normalizedUrl: "https://beautymatter.com/articles/food-coded-deodorant",
            description: "",
            effectiveDate: "2026-05-30T00:00:00.000Z",
            scrapedAtUtc: "2026-06-01T00:00:00.000Z",
            outcome: "added",
            matches: [
              {
                category: "beauty",
                slug: "food-coded-deodorant",
                trendTitle: "Food-Coded Deodorant",
                score: 18,
                matchedTerms: ["food", "coded", "deodorant"],
                insertionPath: "keyProofPoints.items[1]",
                appliedVersion: "v2",
                quality: {
                  accepted: true,
                  finalVisibleSourceCount: 1,
                  decisions: [],
                },
              },
            ],
            rejections: [],
          },
          {
            id: 2,
            sourceName: "Woke Waves",
            title: "Chappell Roan - Bio, Age, Net Worth, Career, and Personal Life",
            articleUrl: "https://wokewaves.com/celebs/chappell-roan",
            normalizedUrl: "https://wokewaves.com/celebs/chappell-roan",
            description: "",
            effectiveDate: "2026-05-30T00:00:00.000Z",
            scrapedAtUtc: "2026-06-01T00:00:00.000Z",
            outcome: "added",
            matches: [
              {
                category: "beauty",
                slug: "festival-beauty-bold-and-playful",
                trendTitle: "Festival Beauty: Bold and Playful",
                score: 16,
                matchedTerms: ["festival", "beauty"],
                insertionPath: "keyProofPoints.items[3]",
                appliedVersion: "v2",
                quality: {
                  accepted: true,
                  finalVisibleSourceCount: 1,
                  decisions: [],
                },
              },
            ],
            rejections: [],
          },
        ],
      },
    ],
  };
}
