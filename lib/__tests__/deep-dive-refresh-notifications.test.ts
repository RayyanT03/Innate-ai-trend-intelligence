import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  buildDeepDiveRefreshNotificationRun,
  loadDeepDiveRefreshNotificationLedger,
  recordDeepDiveRefreshNotificationRun,
  summarizeDeepDiveRefreshArticle,
} from "@/lib/deep-dive-refresh-notifications";
import {
  normalizeScrapedArticle,
  type DeepDiveRefreshArticle,
  type DeepDiveRefreshRunResult,
} from "@/lib/deep-dive-source-refresh";

function article(overrides: Partial<DeepDiveRefreshArticle> = {}): DeepDiveRefreshArticle {
  const base = normalizeScrapedArticle({
    source_name: "Homes & Gardens",
    article_url: "https://www.homesandgardens.com/interior-design/outdoor-kitchen-trend",
    title: "Outdoor kitchens turn gardens into full living spaces",
    description: "Outdoor kitchens and garden rooms are changing summer hosting.",
    text: "Outdoor kitchens, garden rooms, and hosting are reshaping home design.",
    published_at: "2026-05-20T00:00:00.000Z",
    scraped_at_utc: "2026-05-22T00:00:00.000Z",
    run_id: "scrape-1",
  });
  if (!base) throw new Error("missing article");
  return { ...base, ...overrides };
}

function resultFor(input: {
  runId: string;
  articles: DeepDiveRefreshArticle[];
  acceptedArticle?: DeepDiveRefreshArticle;
  rejectedArticle?: DeepDiveRefreshArticle;
  rejectedReason?: string;
}): DeepDiveRefreshRunResult {
  const acceptedArticle = input.acceptedArticle;
  const rejectedArticle = input.rejectedArticle;
  return {
    runId: input.runId,
    mode: "post-scrape",
    applied: false,
    sinceUtc: "2026-05-19T00:00:00.000Z",
    trigger: "daily-scrape",
    windowLabel: "Week of 19 May",
    config: {
      categories: ["home", "beauty"],
      priorityOnly: false,
      useLlm: true,
      fetchMissing: false,
      minMatchScore: 10,
      highConfidenceScore: 14,
      maxAdditionsPerDeepDive: 2,
      maxCandidatesPerTarget: 8,
      maxTotalAdditions: 30,
      maxQualityChecksPerRun: 60,
      requireLlmForApply: true,
      recordDeferred: true,
    },
    articles: input.articles.map(summarizeDeepDiveRefreshArticle),
    articleCount: input.articles.length,
    targetCount: 1,
    acceptedCount: acceptedArticle ? 1 : 0,
    rejectedCount: rejectedArticle ? 1 : 0,
    targets: [
      {
        category: "home",
        slug: "outdoor-living-revival",
        trendTitle: "Outdoor Living Revival",
        version: "v1",
        beforeSourceUrlCount: 2,
        afterSourceUrlCount: acceptedArticle ? 3 : 2,
        unchanged: !acceptedArticle,
        accepted: acceptedArticle
          ? [
              {
                category: "home",
                slug: "outdoor-living-revival",
                article: acceptedArticle,
                score: 17,
                anchorMatches: 2,
                matchedTerms: ["outdoor", "kitchens"],
                existingUrl: false,
                insertionPath: "newsMedia.items[1]",
                quality: {
                  accepted: true,
                  finalVisibleSourceCount: 1,
                  decisions: [
                    {
                      url: acceptedArticle.articleUrl,
                      action: "keep",
                      reasons: ["fresh and relevant"],
                    },
                  ],
                },
              },
            ]
          : [],
        rejected: rejectedArticle
          ? [
              {
                category: "home",
                slug: "outdoor-living-revival",
                article: rejectedArticle,
                score: 12,
                anchorMatches: 1,
                matchedTerms: ["outdoor"],
                existingUrl: false,
                reason: input.rejectedReason || "source-quality-rejected",
                quality: {
                  accepted: false,
                  warning: "llm-remove",
                  finalVisibleSourceCount: 0,
                  decisions: [
                    {
                      url: rejectedArticle.articleUrl,
                      action: "remove",
                      reasons: ["off topic"],
                    },
                  ],
                },
              },
            ]
          : [],
      },
    ],
  };
}

describe("deep-dive refresh notifications", () => {
  it("summarizes added, unmatched, and quality-rejected sources", () => {
    const accepted = article();
    const rejected = article({
      articleUrl: "https://example.com/microplastics-water",
      normalizedUrl: "https://example.com/microplastics-water",
      sourceName: "Woke Waves",
      title: "Microplastics in bottled water",
    });
    const unmatched = article({
      articleUrl: "https://example.com/unmatched",
      normalizedUrl: "https://example.com/unmatched",
      title: "A general decor roundup",
    });

    const run = buildDeepDiveRefreshNotificationRun(
      resultFor({
        runId: "run-1",
        articles: [accepted, rejected, unmatched],
        acceptedArticle: accepted,
        rejectedArticle: rejected,
      }),
      { completedAtUtc: "2026-05-26T12:00:00.000Z" }
    );

    expect(run.stats).toMatchObject({
      newSourceCount: 3,
      addedSourceCount: 1,
      addedMatchCount: 1,
      unmatchedNewSourceCount: 1,
      qualityRejectedSourceCount: 1,
      warningCount: 1,
    });
    expect(run.sources.map((source) => source.outcome)).toEqual([
      "added",
      "quality_rejected",
      "not_matched",
    ]);
    expect(run.trigger).toBe("daily-scrape");
    expect(run.windowLabel).toBe("Week of 19 May");
    expect(run.config).toMatchObject({
      useLlm: true,
      maxCandidatesPerTarget: 8,
      highConfidenceScore: 14,
      maxQualityChecksPerRun: 60,
      requireLlmForApply: true,
      recordDeferred: true,
    });
  });

  it("counts quality-check caps as skipped sources", () => {
    const capped = article({
      articleUrl: "https://example.com/capped",
      normalizedUrl: "https://example.com/capped",
      title: "Relevant but capped",
    });

    const run = buildDeepDiveRefreshNotificationRun(
      resultFor({
        runId: "run-capped",
        articles: [capped],
        rejectedArticle: capped,
        rejectedReason: "quality-check-cap-reached",
      }),
      { completedAtUtc: "2026-05-26T12:00:00.000Z" }
    );

    expect(run.sources[0].outcome).toBe("skipped_by_cap");
    expect(run.stats.skippedByCapSourceCount).toBe(1);
  });

  it("distinguishes not-reviewed budgets from quality-accepted deferred write caps", () => {
    const notReviewed = article({
      articleUrl: "https://example.com/not-reviewed",
      normalizedUrl: "https://example.com/not-reviewed",
      title: "Relevant but not reviewed by budget",
    });
    const deferred = article({
      articleUrl: "https://example.com/deferred",
      normalizedUrl: "https://example.com/deferred",
      title: "Relevant and quality accepted but deferred",
    });
    const runResult = resultFor({
      runId: "run-budget-taxonomy",
      articles: [notReviewed, deferred],
      rejectedArticle: notReviewed,
      rejectedReason: "not-reviewed-quality-budget",
    });
    runResult.targets[0].rejected.push({
      category: "home",
      slug: "outdoor-living-revival",
      article: deferred,
      score: 18,
      anchorMatches: 2,
      matchedTerms: ["outdoor", "kitchens"],
      existingUrl: false,
      reason: "quality-accepted-deferred-global-cap",
      quality: {
        accepted: true,
        finalVisibleSourceCount: 1,
        decisions: [{ url: deferred.articleUrl, action: "keep", reasons: ["fresh"] }],
      },
    });

    const run = buildDeepDiveRefreshNotificationRun(runResult, {
      completedAtUtc: "2026-05-26T12:00:00.000Z",
    });

    expect(run.sources.map((source) => source.outcome)).toEqual([
      "skipped_by_cap",
      "skipped_by_cap",
    ]);
    expect(run.stats).toMatchObject({
      skippedByCapSourceCount: 2,
      notReviewedBudgetSourceCount: 1,
      deferredAcceptedSourceCount: 1,
    });
  });

  it("keeps only the five most recent runs in the ledger", async () => {
    const tempRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "deep-dive-refresh-notifications-")
    );
    const ledgerPath = path.join(tempRoot, "ledger.json");
    const accepted = article();

    for (let index = 0; index < 6; index += 1) {
      await recordDeepDiveRefreshNotificationRun(
        resultFor({
          runId: `run-${index}`,
          articles: [accepted],
          acceptedArticle: accepted,
        }),
        {
          ledgerPath,
          completedAtUtc: `2026-05-26T12:0${index}:00.000Z`,
        }
      );
    }

    const ledger = await loadDeepDiveRefreshNotificationLedger(ledgerPath);
    expect(ledger.runs).toHaveLength(5);
    expect(ledger.runs.map((run) => run.runId)).toEqual([
      "run-5",
      "run-4",
      "run-3",
      "run-2",
      "run-1",
    ]);
  });

  it("recovers to an empty ledger when the file is malformed", async () => {
    const tempRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "deep-dive-refresh-notifications-bad-")
    );
    const ledgerPath = path.join(tempRoot, "ledger.json");
    await fs.promises.writeFile(ledgerPath, "{bad json", "utf8");

    const ledger = await loadDeepDiveRefreshNotificationLedger(ledgerPath);
    expect(ledger.runs).toEqual([]);
  });
});
