import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import NotificationsClient from "./NotificationsClient";
import type { DeepDiveRefreshNotificationLedger } from "@/lib/deep-dive-refresh-notifications";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

beforeEach(() => {
  // The feed fetches read-state on mount; keep it a quiet, untracked stub.
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            tracked: false,
            unreadCount: 0,
            latestUpdateAtUtc: "2026-05-26T12:00:00.000Z",
          }),
      })
    )
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("NotificationsClient (What's New feed)", () => {
  it("shows a friendly empty state before any updates", async () => {
    render(
      <NotificationsClient
        ledger={{
          schemaVersion: 1,
          updatedAtUtc: "1970-01-01T00:00:00.000Z",
          runs: [],
        }}
      />
    );

    expect(
      await screen.findByRole("heading", { name: /caught up/i })
    ).toBeVisible();
  });

  it("renders additions grouped by trend with a non-technical summary", async () => {
    render(<NotificationsClient ledger={makeLedger()} />);

    // Page identity, no admin jargon.
    expect(
      await screen.findByRole("heading", { name: /What.?s New/i })
    ).toBeVisible();
    expect(screen.queryByText(/dry run/i)).toBeNull();
    expect(screen.queryByText(/LLM/i)).toBeNull();
    expect(screen.queryByText(/quality gate/i)).toBeNull();

    // Soft summary line for the latest update names the single trend.
    expect(
      screen.getByText(/added 1 new source to Outdoor Living Revival/i)
    ).toBeVisible();

    // Trend group links to the deep-dive and lists the added article.
    const trendLink = screen.getByRole("link", { name: /Outdoor Living Revival/i });
    expect(trendLink).toHaveAttribute("href", "/deep-dive/home/outdoor-living-revival?version=v12");
    expect(
      screen.getByText("Outdoor kitchens turn gardens into full living spaces")
    ).toBeVisible();
    expect(screen.getByText("Consumer Trends")).toBeVisible();
  });

  it("keeps reviewed-but-not-added articles collapsed until expanded", async () => {
    render(<NotificationsClient ledger={makeLedger()} />);

    await screen.findByRole("heading", { name: /What.?s New/i });

    // Collapsed by default: the considered article is not shown yet.
    expect(screen.queryByText("Microplastics in bottled water")).toBeNull();

    const toggle = screen.getByRole("button", {
      name: /Also reviewed 2 more articles/i,
    });
    fireEvent.click(toggle);

    expect(screen.getByText("Microplastics in bottled water")).toBeVisible();
    expect(screen.getByText("General decor roundup")).toBeVisible();
  });

  it("excludes sources published outside the 7-day fresh window", async () => {
    const ledger = makeLedger();
    // The added article was published well before the run window (stale publish date,
    // recently re-scraped). It should not surface in the fresh feed.
    ledger.runs[0].sources[0].effectiveDate = "2025-12-12T00:00:00.000Z";
    // Drop the considered sources so the run has nothing fresh left at all.
    ledger.runs[0].sources = [ledger.runs[0].sources[0]];

    render(<NotificationsClient ledger={ledger} />);

    expect(
      await screen.findByRole("heading", { name: /caught up/i })
    ).toBeVisible();
    expect(
      screen.queryByRole("link", { name: /Outdoor Living Revival/i })
    ).toBeNull();
  });

  it("does not present dry-run matches as live deep-dive updates", async () => {
    const ledger = makeLedger();
    ledger.runs[0].applied = false;
    ledger.runs[0].sources[0].matches[0].appliedVersion = undefined;

    render(<NotificationsClient ledger={ledger} />);

    expect(
      await screen.findByRole("heading", { name: /caught up/i })
    ).toBeVisible();
    expect(
      screen.queryByRole("link", { name: /Outdoor Living Revival/i })
    ).toBeNull();
  });
});

function makeLedger(): DeepDiveRefreshNotificationLedger {
  return {
    schemaVersion: 1,
    updatedAtUtc: "2026-05-26T12:00:00.000Z",
    runs: [
      {
        schemaVersion: 1,
        runId: "run-latest",
        mode: "post-scrape",
        applied: true,
        status: "warning",
        trigger: "daily-scrape",
        windowLabel: "Week of 19 May",
        sinceUtc: "2026-05-19T00:00:00.000Z",
        startedAtUtc: "2026-05-26T11:59:00.000Z",
        completedAtUtc: "2026-05-26T12:00:00.000Z",
        articleCount: 3,
        targetCount: 1,
        acceptedCount: 1,
        rejectedCount: 1,
        stats: {
          newSourceCount: 3,
          addedSourceCount: 1,
          addedMatchCount: 1,
          unmatchedNewSourceCount: 1,
          duplicateSourceCount: 0,
          qualityRejectedSourceCount: 1,
          skippedByCapSourceCount: 0,
          errorSourceCount: 0,
          warningCount: 1,
          deferredAcceptedSourceCount: 0,
          notReviewedBudgetSourceCount: 0,
        },
        targets: [
          {
            category: "home",
            slug: "outdoor-living-revival",
            trendTitle: "Outdoor Living Revival",
            version: "v12",
            acceptedCount: 1,
            rejectedCount: 1,
            beforeSourceUrlCount: 2,
            afterSourceUrlCount: 3,
          },
        ],
        sources: [
          {
            id: 1,
            sourceName: "Homes & Gardens",
            title: "Outdoor kitchens turn gardens into full living spaces",
            articleUrl:
              "https://www.homesandgardens.com/interior-design/outdoor-kitchen-trend",
            normalizedUrl:
              "https://www.homesandgardens.com/interior-design/outdoor-kitchen-trend",
            description: "A concise report on outdoor kitchens.",
            effectiveDate: "2026-05-20T00:00:00.000Z",
            scrapedAtUtc: "2026-05-22T00:00:00.000Z",
            outcome: "added",
            matches: [
              {
                category: "home",
                slug: "outdoor-living-revival",
                trendTitle: "Outdoor Living Revival",
                score: 17,
                matchedTerms: ["outdoor", "kitchens"],
                insertionPath: "newsMedia.items[1]",
                appliedVersion: "v12",
                quality: {
                  accepted: true,
                  finalVisibleSourceCount: 1,
                  decisions: [
                    {
                      url: "https://www.homesandgardens.com/interior-design/outdoor-kitchen-trend",
                      action: "keep",
                      reasons: ["fresh and relevant"],
                    },
                  ],
                },
              },
            ],
            rejections: [],
          },
          {
            id: 2,
            sourceName: "Woke Waves",
            title: "Microplastics in bottled water",
            articleUrl: "https://example.com/microplastics",
            normalizedUrl: "https://example.com/microplastics",
            description: "",
            effectiveDate: "2026-05-21T00:00:00.000Z",
            scrapedAtUtc: "2026-05-22T00:00:00.000Z",
            outcome: "quality_rejected",
            matches: [],
            rejections: [
              {
                category: "beauty",
                slug: "matcha-deodorant",
                trendTitle: "Matcha Deodorant",
                score: 10,
                matchedTerms: ["matcha"],
                reason: "source-quality-rejected",
              },
            ],
          },
          {
            id: 3,
            sourceName: "Example",
            title: "General decor roundup",
            articleUrl: "https://example.com/decor",
            normalizedUrl: "https://example.com/decor",
            description: "",
            effectiveDate: "2026-05-23T00:00:00.000Z",
            scrapedAtUtc: "2026-05-22T00:00:00.000Z",
            outcome: "duplicate",
            matches: [],
            rejections: [],
          },
        ],
      },
    ],
  };
}
