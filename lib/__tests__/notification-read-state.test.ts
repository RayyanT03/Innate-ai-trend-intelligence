import { describe, expect, it } from "vitest";

import {
  computeUnreadCount,
  getLatestUpdateAtUtc,
} from "@/lib/hub-state/notification-read-state";
import type {
  DeepDiveRefreshNotificationLedger,
  DeepDiveRefreshNotificationRun,
} from "@/lib/deep-dive-refresh-notifications";

function run(runId: string, completedAtUtc: string): DeepDiveRefreshNotificationRun {
  return {
    schemaVersion: 1,
    runId,
    mode: "post-scrape",
    applied: false,
    status: "success",
    sinceUtc: completedAtUtc,
    startedAtUtc: completedAtUtc,
    completedAtUtc,
    articleCount: 0,
    targetCount: 0,
    acceptedCount: 0,
    rejectedCount: 0,
    stats: {
      newSourceCount: 0,
      addedSourceCount: 0,
      addedMatchCount: 0,
      unmatchedNewSourceCount: 0,
      duplicateSourceCount: 0,
      qualityRejectedSourceCount: 0,
      skippedByCapSourceCount: 0,
      errorSourceCount: 0,
      warningCount: 0,
      deferredAcceptedSourceCount: 0,
      notReviewedBudgetSourceCount: 0,
    },
    targets: [],
    sources: [],
  };
}

function ledger(...runs: DeepDiveRefreshNotificationRun[]): DeepDiveRefreshNotificationLedger {
  return { schemaVersion: 1, updatedAtUtc: "2026-05-26T00:00:00.000Z", runs };
}

describe("notification read-state helpers", () => {
  it("returns the newest completion timestamp regardless of order", () => {
    const result = getLatestUpdateAtUtc(
      ledger(
        run("a", "2026-05-20T00:00:00.000Z"),
        run("c", "2026-05-26T00:00:00.000Z"),
        run("b", "2026-05-22T00:00:00.000Z")
      )
    );
    expect(result).toBe("2026-05-26T00:00:00.000Z");
  });

  it("returns null for an empty ledger", () => {
    expect(getLatestUpdateAtUtc(ledger())).toBeNull();
  });

  it("counts every run as unread when there is no last-seen marker", () => {
    const l = ledger(
      run("a", "2026-05-20T00:00:00.000Z"),
      run("b", "2026-05-26T00:00:00.000Z")
    );
    expect(computeUnreadCount(l, null)).toBe(2);
  });

  it("counts only runs newer than the last-seen marker", () => {
    const l = ledger(
      run("a", "2026-05-20T00:00:00.000Z"),
      run("b", "2026-05-22T00:00:00.000Z"),
      run("c", "2026-05-26T00:00:00.000Z")
    );
    expect(computeUnreadCount(l, "2026-05-21T00:00:00.000Z")).toBe(2);
    expect(computeUnreadCount(l, "2026-05-26T00:00:00.000Z")).toBe(0);
  });
});
