import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScrapeJobSummarySnapshot } from "@/types/scraping";

const FIXTURE_ROOT = path.join(__dirname, "fixtures", "scraping-root");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

// DATA_ROOT and the aggregation cache are module-level, so tests that need
// the fixture tree must stub the env BEFORE importing the module.
async function importWithFixtureRoot() {
  vi.stubEnv("SCRAPING_DATA_ROOT", FIXTURE_ROOT);
  vi.resetModules();
  return import("@/lib/scraping-data");
}

const JOB_SNAPSHOT: ScrapeJobSummarySnapshot = {
  generated_at_utc: "2026-06-10T01:28:54.244Z",
  counts: {
    queued: 0,
    running: 0,
    retry_waiting: 0,
    completed: 44,
    // Lifetime failure count — must never leak into the recent-health stats.
    failed: 9,
    needs_repair: 0,
    total: 53,
    stale_manual_queued: 0,
  },
  latest_schedule_jobs: [
    {
      schedule_id: "beauty-priority-fast",
      job_id: "job-b1",
      label: "Beauty priority fast refresh",
      status: "completed",
      created_at_utc: "2026-06-10T01:20:06.335Z",
      completed_at_utc: "2026-06-10T01:28:54.237Z",
      source_count: 13,
      task_count: 13,
      result_summary: {
        total_tasks: 13,
        succeeded_tasks: 13,
        failed_tasks: 0,
        verification_enabled_tasks: 13,
        verification_failed_tasks: 0,
      },
    },
    {
      schedule_id: "all-active-weekly",
      job_id: "job-w1",
      label: "All active sources weekly refresh",
      status: "completed",
      created_at_utc: "2026-06-07T01:20:02.834Z",
      completed_at_utc: "2026-06-07T02:19:03.320Z",
      source_count: 138,
      task_count: 138,
      result_summary: {
        total_tasks: 138,
        succeeded_tasks: 136,
        failed_tasks: 2,
        verification_enabled_tasks: 138,
        verification_failed_tasks: 0,
      },
    },
  ],
  recent_jobs: [
    {
      job_id: "job-b1",
      label: "Beauty priority fast refresh",
      status: "completed",
      created_at_utc: "2026-06-10T01:20:06.335Z",
      completed_at_utc: "2026-06-10T01:28:54.237Z",
      source_count: 13,
      task_count: 13,
    },
    {
      job_id: "job-old-failed",
      label: "Old failed job",
      status: "failed",
      created_at_utc: "2026-06-01T01:00:00.000Z",
      completed_at_utc: null,
      source_count: 5,
      task_count: 5,
    },
  ],
};

describe("parseRunDirTimestamp", () => {
  it("parses run dir names with milliseconds", async () => {
    const { parseRunDirTimestamp } = await import("@/lib/scraping-data");
    expect(parseRunDirTimestamp("2026-06-10T01-21-43-594Z")).toBe(
      "2026-06-10T01:21:43.594Z"
    );
  });

  it("parses names without milliseconds and rejects garbage", async () => {
    const { parseRunDirTimestamp } = await import("@/lib/scraping-data");
    expect(parseRunDirTimestamp("2026-06-10T01-21-43Z")).toBe(
      "2026-06-10T01:21:43.000Z"
    );
    expect(parseRunDirTimestamp("not-a-run-dir")).toBeNull();
    expect(parseRunDirTimestamp("2026-99-99T99-99-99-999Z")).toBeNull();
  });
});

describe("deriveScrapeJobStats", () => {
  it("returns nulls for a missing snapshot", async () => {
    const { deriveScrapeJobStats } = await import("@/lib/scraping-data");
    expect(deriveScrapeJobStats(null)).toEqual({
      last_collection: null,
      scrape_jobs: null,
    });
  });

  it("picks the newest completed job as last_collection", async () => {
    const { deriveScrapeJobStats } = await import("@/lib/scraping-data");
    const { last_collection } = deriveScrapeJobStats(JOB_SNAPSHOT);
    expect(last_collection).toMatchObject({
      run_id: "job-b1",
      label: "Beauty priority fast refresh",
      completed_at: "2026-06-10T01:28:54.237Z",
      sources: 13,
      total_tasks: 13,
      succeeded_tasks: 13,
      failed_tasks: 0,
    });
  });

  it("derives health from the recent-jobs window, not lifetime counts", async () => {
    const { deriveScrapeJobStats } = await import("@/lib/scraping-data");
    const { scrape_jobs } = deriveScrapeJobStats(JOB_SNAPSHOT);
    expect(scrape_jobs).toMatchObject({
      recent_total: 2,
      recent_completed: 1,
      recent_failed: 1,
      needs_repair: 0,
      running: 0,
    });
    // The lifetime counts.failed (9) must not appear anywhere.
    expect(scrape_jobs!.recent_failed).not.toBe(9);
  });

  it("sums verification across completed schedule jobs and picks the weekly refresh", async () => {
    const { deriveScrapeJobStats } = await import("@/lib/scraping-data");
    const { scrape_jobs } = deriveScrapeJobStats(JOB_SNAPSHOT);
    expect(scrape_jobs!.verification_enabled).toBe(151);
    expect(scrape_jobs!.verification_failed).toBe(0);
    expect(scrape_jobs!.weekly_refresh).toMatchObject({
      label: "All active sources weekly refresh",
      completed_at: "2026-06-07T02:19:03.320Z",
      sources: 138,
      succeeded_tasks: 136,
      total_tasks: 138,
    });
  });
});

describe("getAggregatedSources with fixture tree", () => {
  it("overrides stale snapshot last_run fields with the newest collected run", async () => {
    const { getAggregatedSources } = await importWithFixtureRoot();
    const { sources } = await getAggregatedSources();

    const one = sources.find((s) => s.slug === "test-source-one")!;
    expect(one).toBeDefined();
    // Snapshot said 2026-03-10; the collected run dir from 2026-06-10 wins.
    expect(one.last_run_completed_at_utc).toBe("2026-06-10T01:21:43.594Z");
    expect(one.last_run_successful_articles).toBe(3);
    expect(one.last_collection_run).toBe("2026-06-10T01-21-43-594Z");
  });

  it("keeps snapshot values when they are newer than the collected run dir", async () => {
    const { getAggregatedSources } = await importWithFixtureRoot();
    const { sources } = await getAggregatedSources();

    const two = sources.find((s) => s.slug === "test-source-two")!;
    expect(two).toBeDefined();
    // Snapshot last_run (2026-06-09T20:00) is newer than the run dir (12:00).
    expect(two.last_run_completed_at_utc).toBe("2026-06-09T20:00:00.000Z");
    expect(two.last_run_successful_articles).toBe(7);
  });

  it("builds last_collection and scrape_jobs stats from the job summary", async () => {
    const { getAggregatedSources } = await importWithFixtureRoot();
    const { stats } = await getAggregatedSources();

    expect(stats.last_collection).toMatchObject({
      label: "Beauty priority fast refresh",
      completed_at: "2026-06-10T01:28:54.237Z",
      sources: 13,
    });
    expect(stats.scrape_jobs).toMatchObject({
      generated_at: "2026-06-10T01:28:54.244Z",
      recent_failed: 0,
    });
    expect(stats.scrape_jobs!.weekly_refresh).toMatchObject({ sources: 138 });
  });
});
