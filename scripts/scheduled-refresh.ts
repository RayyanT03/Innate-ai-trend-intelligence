/**
 * Scheduled Deep Reasoning Refresh
 *
 * Runs incremental refresh (Agent SDK brain) for all hub sections.
 * Designed to be triggered by crontab weekly.
 *
 * Usage:
 *   scripts/run-scheduled-refresh.sh
 *   scripts/run-scheduled-refresh.sh --preflight
 *   scripts/run-scheduled-refresh.sh --sections home/colour-aesthetics
 *   scripts/run-scheduled-refresh.sh --sections home/colour-aesthetics,beauty/fragrance
 */

import { writeFileSync, readFileSync, existsSync } from "fs";

import {
  getNextSundayAt2300London,
  SCHEDULED_REFRESH_SECTIONS,
  buildScheduledRefreshPayload,
  getScheduledRefreshApiPath,
  getScheduledRefreshLogPath,
  getScheduledRefreshRepoRoot,
  getSectionGenerationStatusPath,
  getScheduledRefreshStatusEndpoint,
  type ScheduledRefreshSection,
} from "@/lib/scheduled-refresh";
import {
  formatDurationMs,
  getScheduledRefreshPollTimeoutMs,
} from "@/lib/section-generation-timeouts";
import { getInternalJobAuthHeaders } from "@/lib/internal-job-auth";

const REPO_ROOT = getScheduledRefreshRepoRoot(import.meta.url);
if (process.cwd() !== REPO_ROOT) {
  process.chdir(REPO_ROOT);
}
const REFRESH_LOG_PATH = getScheduledRefreshLogPath(REPO_ROOT);

interface SectionRefreshResult {
  status: "success" | "failed" | "skipped";
  lastRefreshedAt: string;
  newCardsCount: number;
  latencyMs: number;
  error: string | null;
}

interface RefreshLog {
  lastRunAt: string;
  lastRunStatus: "success" | "partial" | "failed";
  nextScheduledAt: string;
  timezone: string;
  sections: Record<string, SectionRefreshResult>;
}

// All sections to refresh.
const ALL_SECTIONS = SCHEDULED_REFRESH_SECTIONS;

function getAppOrigin(): string {
  return (
    process.env.INTERNAL_APP_ORIGIN ||
    process.env.APP_ORIGIN ||
    process.env.NEXT_PUBLIC_APP_ORIGIN ||
    `http://127.0.0.1:${process.env.PORT || process.env.NEXT_PUBLIC_APP_PORT || "8082"}`
  );
}

function loadExistingLog(): RefreshLog {
  if (existsSync(REFRESH_LOG_PATH)) {
    try {
      return JSON.parse(readFileSync(REFRESH_LOG_PATH, "utf-8"));
    } catch {
      // Start fresh
    }
  }
  return {
    lastRunAt: "",
    lastRunStatus: "failed",
    nextScheduledAt: getNextSundayAt2300London(),
    timezone: "Europe/London",
    sections: {},
  };
}

function saveLog(log: RefreshLog): void {
  writeFileSync(REFRESH_LOG_PATH, JSON.stringify(log, null, 2));
}

function parseFilterArg(): Set<string> | null {
  const idx = process.argv.indexOf("--sections");
  if (idx === -1 || !process.argv[idx + 1]) return null;
  return new Set(process.argv[idx + 1].split(",").map((s) => s.trim()));
}

function isPreflightRun(): boolean {
  return process.argv.includes("--preflight");
}

async function runPreflight(
  origin: string,
  sections: ScheduledRefreshSection[]
): Promise<void> {
  console.log(`Preflight: cwd-independent scheduled refresh check`);
  console.log(`Repo root: ${REPO_ROOT}`);
  console.log(`Refresh log: ${REFRESH_LOG_PATH}`);

  const refreshStatusResponse = await fetch(`${origin}/refresh-status`, {
    cache: "no-store",
  });
  if (!refreshStatusResponse.ok) {
    throw new Error(
      `Refresh status page check failed (${refreshStatusResponse.status})`
    );
  }

  for (const section of sections) {
    const endpoint = getScheduledRefreshStatusEndpoint(origin, section);
    const response = await fetch(endpoint, { cache: "no-store" });
    if (!response.ok) {
      throw new Error(
        `Section status check failed for ${section.hub}/${section.sectionId} (${response.status})`
      );
    }
  }

  console.log(`Preflight OK: ${sections.length} section status endpoint(s) reachable`);
}

async function pollSectionStatus(
  origin: string,
  hub: string,
  sectionId: string,
  maxWaitMs: number = getScheduledRefreshPollTimeoutMs()
): Promise<{ status: string; pendingCount?: number; error?: string }> {
  const endpoint = `${origin}/api/${hub}/section-generation-status?sectionId=${encodeURIComponent(sectionId)}`;
  const startTime = Date.now();
  const pollInterval = 10_000; // 10s

  while (Date.now() - startTime < maxWaitMs) {
    await new Promise((r) => setTimeout(r, pollInterval));
    try {
      const res = await fetch(endpoint, { cache: "no-store" });
      const data = (await res.json()) as { generationState?: { status: string; pendingCount?: number; error?: string } };
      const state = data.generationState;
      if (state?.status === "ready") return { status: "ready", pendingCount: state.pendingCount };
      if (state?.status === "failed") return { status: "failed", error: state.error };
    } catch { /* keep polling */ }
  }
  return {
    status: "failed",
    error: `Polling timeout exceeded after ${formatDurationMs(maxWaitMs)}`,
  };
}

async function refreshSection(
  section: ScheduledRefreshSection,
  origin: string
): Promise<SectionRefreshResult> {
  const key = `${section.hub}/${section.sectionId}`;
  const apiPath = getScheduledRefreshApiPath(section);

  console.log(`  [${key}] Starting (background + Agent SDK)...`);
  const startTime = Date.now();

  try {
    // Clear stale pending status from prior runs
    const dashboardCategory = `${section.hub}-overview`;
    const statusPath = getSectionGenerationStatusPath(
      REPO_ROOT,
      dashboardCategory,
      section.sectionId
    );
    if (existsSync(statusPath)) {
      try {
        const staleState = JSON.parse(readFileSync(statusPath, "utf-8"));
        if (staleState.status === "pending") {
          const age = Date.now() - new Date(staleState.updatedAtUtc || 0).getTime();
          if (age > 30 * 60 * 1000) { // older than 30 min
            console.log(`  [${key}] Clearing stale pending status (${(age / 60000).toFixed(0)} min old)`);
            writeFileSync(statusPath, JSON.stringify({ status: "idle", updatedAtUtc: new Date().toISOString() }));
          }
        }
      } catch { /* ignore */ }
    }

    // Trigger as background job — returns 202 immediately
    const response = await fetch(`${origin}${apiPath}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...getInternalJobAuthHeaders(),
      },
      body: JSON.stringify(buildScheduledRefreshPayload(section)),
    });

    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;

    if (!response.ok && response.status !== 202) {
      const error = String(body.error || `HTTP ${response.status}`);
      console.log(`  [${key}] FAILED to queue: ${error}`);
      return { status: "failed", lastRefreshedAt: new Date().toISOString(), newCardsCount: 0, latencyMs: Date.now() - startTime, error };
    }

    if (body.skipped === true) {
      const message = String(body.message || "Skipped by refresh guard");
      console.log(`  [${key}] SKIPPED: ${message}`);
      return {
        status: "skipped",
        lastRefreshedAt: new Date().toISOString(),
        newCardsCount: 0,
        latencyMs: Date.now() - startTime,
        error: message,
      };
    }

    console.log(
      `  [${key}] Queued. Polling for completion for up to ${formatDurationMs(getScheduledRefreshPollTimeoutMs())}...`
    );

    // Poll until complete
    const pollResult = await pollSectionStatus(origin, section.hub, section.sectionId);
    const elapsed = Date.now() - startTime;

    if (pollResult.status === "ready") {
      const newCards = pollResult.pendingCount || 0;
      console.log(`  [${key}] OK (${(elapsed / 1000).toFixed(0)}s) — ${newCards} new card${newCards !== 1 ? "s" : ""}`);
      return { status: "success", lastRefreshedAt: new Date().toISOString(), newCardsCount: newCards, latencyMs: elapsed, error: null };
    }

    console.log(`  [${key}] FAILED (${(elapsed / 1000).toFixed(0)}s): ${pollResult.error || "Unknown"}`);
    return { status: "failed", lastRefreshedAt: new Date().toISOString(), newCardsCount: 0, latencyMs: elapsed, error: pollResult.error || "Generation failed" };
  } catch (error) {
    const elapsed = Date.now() - startTime;
    const message = error instanceof Error ? error.message : "Unknown error";
    console.log(`  [${key}] ERROR (${(elapsed / 1000).toFixed(0)}s): ${message}`);
    return { status: "failed", lastRefreshedAt: new Date().toISOString(), newCardsCount: 0, latencyMs: elapsed, error: message };
  }
}

async function main() {
  const origin = getAppOrigin();
  const filter = parseFilterArg();
  const sections = filter
    ? ALL_SECTIONS.filter((s) => filter.has(`${s.hub}/${s.sectionId}`))
    : ALL_SECTIONS;

  console.log(`\n=== Deep Reasoning Refresh ===`);
  console.log(`Time: ${new Date().toISOString()}`);
  console.log(`Origin: ${origin}`);
  console.log(`Sections: ${sections.length} of ${ALL_SECTIONS.length}`);
  if (filter) console.log(`Filter: ${[...filter].join(", ")}`);
  console.log("");

  if (isPreflightRun()) {
    await runPreflight(origin, sections);
    return;
  }

  const log = loadExistingLog();
  log.lastRunAt = new Date().toISOString();

  let successCount = 0;
  let skippedCount = 0;
  let failCount = 0;

  for (const section of sections) {
    const key = `${section.hub}/${section.sectionId}`;
    const result = await refreshSection(section, origin);
    log.sections[key] = result;
    if (result.status === "success") successCount++;
    else if (result.status === "skipped") skippedCount++;
    else failCount++;
  }

  log.lastRunStatus =
    failCount === 0 ? "success" : successCount === 0 ? "failed" : "partial";
  log.nextScheduledAt = getNextSundayAt2300London();
  log.timezone = "Europe/London";
  saveLog(log);

  console.log(`\n=== Summary ===`);
  console.log(
    `Success: ${successCount}, Skipped: ${skippedCount}, Failed: ${failCount}`
  );
  console.log(`Status: ${log.lastRunStatus}`);
  console.log(`Next scheduled: ${log.nextScheduledAt}`);
  console.log(`Log saved to: ${REFRESH_LOG_PATH}\n`);
}

main().catch((error) => {
  console.error("Scheduled refresh fatal error:", error);
  process.exitCode = 1;
});
