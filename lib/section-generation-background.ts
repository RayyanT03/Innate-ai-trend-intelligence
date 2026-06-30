import { spawn } from "node:child_process";
import path from "node:path";

import {
  getSectionGenerationState,
  markSectionGenerationPending,
  type SectionGenerationMode,
} from "@/lib/data";
import { shouldApplyGenerationBackpressure } from "@/lib/generation-concurrency";

export type SectionJobApiPath =
  | "/api/home/generate-section"
  | "/api/beauty/generate-section"
  | "/api/home/generate-themes"
  | "/api/beauty/generate-themes";

interface EnqueueSectionGenerationOptions {
  apiPath: SectionJobApiPath;
  dashboardCategory: "home-overview" | "beauty-overview";
  sectionId: string;
  mode: SectionGenerationMode;
  payload: Record<string, unknown>;
}

function ensureNodeOptions(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const existing = env.NODE_OPTIONS?.trim();
  const flag = "--conditions=react-server";
  return {
    ...env,
    NODE_OPTIONS: existing?.includes(flag)
      ? existing
      : [existing, flag].filter(Boolean).join(" "),
  };
}

function resolveLocalTsxBin(): string {
  return path.join(
    process.cwd(),
    "node_modules",
    ".bin",
    process.platform === "win32" ? "tsx.cmd" : "tsx"
  );
}

function getStalePendingMinutes(): number {
  const parsed = Number.parseInt(process.env.STALE_PENDING_MINUTES || "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 20;
}

function isPendingStateStale(state: {
  status: string;
  startedAtUtc?: string;
  queuedAtUtc?: string;
  updatedAtUtc?: string;
}): boolean {
  if (state.status !== "pending") {
    return false;
  }
  const timestamp =
    state.startedAtUtc || state.queuedAtUtc || state.updatedAtUtc || "";
  const startedAtMs = Date.parse(timestamp);
  if (!Number.isFinite(startedAtMs)) {
    return false;
  }
  return Date.now() - startedAtMs > getStalePendingMinutes() * 60_000;
}

function spawnSectionWorker(
  options: EnqueueSectionGenerationOptions
): void {
  const scriptPath = path.join(
    process.cwd(),
    "scripts",
    "run-section-generation-job.ts"
  );
  const payload = Buffer.from(JSON.stringify(options.payload), "utf8").toString(
    "base64"
  );
  const child = spawn(
    resolveLocalTsxBin(),
    [
      scriptPath,
      "--api-path",
      options.apiPath,
      "--dashboard-category",
      options.dashboardCategory,
      "--section-id",
      options.sectionId,
      "--mode",
      options.mode,
      "--payload-base64",
      payload,
    ],
    {
      cwd: process.cwd(),
      env: ensureNodeOptions(process.env),
      detached: true,
      stdio: "ignore",
    }
  );
  child.unref();
}

export async function enqueueSectionGeneration(
  options: EnqueueSectionGenerationOptions
): Promise<{ queued: boolean; status: "pending" | "ready" | "busy"; message?: string }> {
  if (shouldApplyGenerationBackpressure()) {
    return {
      queued: false,
      status: "busy",
      message: "The generation system is busy - please try again shortly.",
    };
  }

  const current = await getSectionGenerationState(
    options.sectionId,
    options.dashboardCategory
  );

  if (current.status === "pending" && !isPendingStateStale(current)) {
    return { queued: false, status: "pending" };
  }

  await markSectionGenerationPending(
    options.sectionId,
    options.dashboardCategory,
    options.mode
  );
  spawnSectionWorker(options);
  return { queued: true, status: "pending" };
}
