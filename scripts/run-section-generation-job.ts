import { Agent } from "undici";
import {
  markSectionGenerationFailed,
  markSectionGenerationPending,
  markSectionGenerationReady,
  type SectionGenerationMode,
} from "@/lib/data";
import type { SectionJobApiPath } from "@/lib/section-generation-background";
import {
  formatDurationMs,
  getSectionGenerationWorkerTimeoutMs,
} from "@/lib/section-generation-timeouts";
import { getInternalJobAuthHeaders } from "@/lib/internal-job-auth";

// Override undici's default 300s bodyTimeout. The explicit AbortSignal below
// owns the wall-clock limit so long Agent SDK calls fail with a clear timeout.
const longRunningDispatcher = new Agent({
  bodyTimeout: 0,
  headersTimeout: 0,
  keepAliveTimeout: 60_000,
});

interface CliOptions {
  apiPath: SectionJobApiPath;
  dashboardCategory: "home-overview" | "beauty-overview";
  sectionId: string;
  mode: SectionGenerationMode;
  payload: Record<string, unknown>;
}

function getInternalAppOrigin(): string {
  const explicit =
    process.env.INTERNAL_APP_ORIGIN ||
    process.env.APP_ORIGIN ||
    process.env.NEXT_PUBLIC_APP_ORIGIN;
  if (explicit?.trim()) {
    return explicit.trim().replace(/\/$/, "");
  }

  const port =
    process.env.PORT ||
    process.env.NEXT_PUBLIC_APP_PORT ||
    "8082";
  return `http://127.0.0.1:${port}`;
}

function parseArgs(argv: string[]): CliOptions {
  let apiPath = "" as CliOptions["apiPath"];
  let dashboardCategory = "" as CliOptions["dashboardCategory"];
  let sectionId = "";
  let mode = "full" as SectionGenerationMode;
  let payloadBase64 = "";

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--api-path") {
      apiPath = (argv[index + 1] || "") as CliOptions["apiPath"];
      index += 1;
      continue;
    }
    if (arg === "--dashboard-category") {
      dashboardCategory = (argv[index + 1] || "") as CliOptions["dashboardCategory"];
      index += 1;
      continue;
    }
    if (arg === "--section-id") {
      sectionId = argv[index + 1] || "";
      index += 1;
      continue;
    }
    if (arg === "--mode") {
      mode =
        argv[index + 1] === "incremental" ? "incremental" : "full";
      index += 1;
      continue;
    }
    if (arg === "--payload-base64") {
      payloadBase64 = argv[index + 1] || "";
      index += 1;
    }
  }

  if (
    !apiPath ||
    (dashboardCategory !== "home-overview" &&
      dashboardCategory !== "beauty-overview") ||
    !sectionId ||
    !payloadBase64
  ) {
    throw new Error(
      "Usage: run-section-generation-job.ts --api-path <path> --dashboard-category <home-overview|beauty-overview> --section-id <id> --mode <full|incremental> --payload-base64 <payload>"
    );
  }

  const payload = JSON.parse(
    Buffer.from(payloadBase64, "base64").toString("utf8")
  ) as Record<string, unknown>;

  return { apiPath, dashboardCategory, sectionId, mode, payload };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  await markSectionGenerationPending(
    options.sectionId,
    options.dashboardCategory,
    options.mode
  );

  const workerTimeoutMs = getSectionGenerationWorkerTimeoutMs();
  const response = await fetch(`${getInternalAppOrigin()}${options.apiPath}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-innate-background-job": "1",
      ...getInternalJobAuthHeaders(),
    },
    body: JSON.stringify(options.payload),
    signal: AbortSignal.timeout(workerTimeoutMs),
    // @ts-expect-error — Node's lib.dom fetch types omit dispatcher; undici accepts it at runtime.
    dispatcher: longRunningDispatcher,
  }).catch((error) => {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new Error(
        `Section generation worker timed out after ${formatDurationMs(workerTimeoutMs)}`
      );
    }
    throw error;
  });

  const payload = (await response.json().catch(() => ({}))) as {
    version?: string;
    newCards?: unknown[];
    queuedCards?: unknown[];
    message?: string;
    error?: string;
    issues?: unknown;
  };

  if (!response.ok) {
    const issues = Array.isArray(payload.issues)
      ? payload.issues
          .slice(0, 8)
          .map((issue) =>
            typeof issue === "string" ? issue : JSON.stringify(issue)
          )
          .join("; ")
      : "";
    throw new Error(
      [
        payload.error || `Section generation failed (${response.status})`,
        issues ? `Issues: ${issues}` : "",
      ]
        .filter(Boolean)
        .join(". ")
    );
  }

  await markSectionGenerationReady(options.sectionId, options.dashboardCategory, {
    mode: options.mode,
    version: payload.version,
    pendingCount:
      Array.isArray(payload.newCards) || Array.isArray(payload.queuedCards)
        ? (Array.isArray(payload.newCards) ? payload.newCards.length : 0) +
          (Array.isArray(payload.queuedCards) ? payload.queuedCards.length : 0)
        : undefined,
    message: payload.message,
  });
}

main().catch(async (error) => {
  const args = process.argv.slice(2);
  const dashboardCategory =
    (args[args.indexOf("--dashboard-category") + 1] as
      | "home-overview"
      | "beauty-overview"
      | undefined) || "home-overview";
  const sectionId = args[args.indexOf("--section-id") + 1];
  const mode =
    args[args.indexOf("--mode") + 1] === "incremental"
      ? "incremental"
      : "full";

  if (sectionId) {
    await markSectionGenerationFailed(
      sectionId,
      dashboardCategory,
      error instanceof Error ? error.message : "Section generation failed",
      mode
    );
  }
  console.error(error);
  process.exitCode = 1;
});
