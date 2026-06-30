import { spawn } from "node:child_process";
import path from "node:path";

import {
  getDeepDiveGenerationState,
  markDeepDiveGenerationPending,
} from "@/lib/data";

type DeepDiveCategory = "home" | "beauty";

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

function spawnDeepDiveWorker(category: DeepDiveCategory, slug: string) {
  const scriptPath = path.join(process.cwd(), "scripts", "run-deep-dive-job.ts");
  const child = spawn(resolveLocalTsxBin(), [scriptPath, "--category", category, "--slug", slug], {
    cwd: process.cwd(),
    env: ensureNodeOptions(process.env),
    detached: true,
    stdio: "ignore",
  });
  child.unref();
}

export async function enqueueDeepDiveGeneration(
  category: DeepDiveCategory,
  slug: string
): Promise<{ queued: boolean; status: "pending" | "ready" }> {
  const current = await getDeepDiveGenerationState(category, slug);
  if (current.status === "ready") {
    return { queued: false, status: "ready" };
  }
  if (current.status === "pending" && !isPendingStateStale(current)) {
    return { queued: false, status: "pending" };
  }

  await markDeepDiveGenerationPending(category, slug);
  spawnDeepDiveWorker(category, slug);
  return { queued: true, status: "pending" };
}
