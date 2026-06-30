import { spawn } from "node:child_process";
import path from "node:path";

import { NextResponse } from "next/server";

import {
  getDefaultGenerationInput,
  getDefaultHydrationInput,
} from "@/lib/agent-research/playground-runtime";
import { requireAdmin } from "@/lib/admin-auth";
import {
  createPlaygroundJob,
  listPlaygroundJobs,
} from "@/lib/agent-research/playground-store";
import type {
  PlaygroundGenerationInput,
  PlaygroundHydrationInput,
} from "@/lib/agent-research/playground-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

function spawnWorker(jobId: string) {
  const scriptPath = path.join(
    process.cwd(),
    "scripts",
    "agent-research-playground-worker.ts"
  );

  const child = spawn("npx", ["tsx", scriptPath, jobId], {
    cwd: process.cwd(),
    env: ensureNodeOptions(process.env),
    detached: true,
    stdio: "ignore",
  });
  child.unref();
}

export async function GET(request: Request) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  const jobs = await listPlaygroundJobs(30);
  return NextResponse.json({ jobs });
}

export async function POST(request: Request) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  const body = (await request.json()) as
    | {
        kind: "generation";
        input?: Partial<PlaygroundGenerationInput>;
      }
    | {
        kind: "hydration";
        input?: Partial<PlaygroundHydrationInput>;
      };

  if (!body?.kind) {
    return NextResponse.json(
      { error: "kind is required" },
      { status: 400 }
    );
  }

  if (body.kind === "generation") {
    const defaults = getDefaultGenerationInput();
    const input: PlaygroundGenerationInput = {
      ...defaults,
      ...(body.input ?? {}),
      provider: "claude-agent-sdk",
    };
    const job = await createPlaygroundJob({
      kind: "generation",
      title: "Home sustained generation prompt run",
      providerLabel: "Claude Agent SDK",
      model: input.model,
      input,
    });
    spawnWorker(job.id);
    return NextResponse.json({ jobId: job.id, job });
  }

  const defaults = getDefaultHydrationInput();
  const input: PlaygroundHydrationInput = {
    ...defaults,
    ...(body.input ?? {}),
    provider: "claude-agent-sdk",
    repairOrder:
      body.input?.repairOrder && body.input.repairOrder.length > 0
        ? body.input.repairOrder
        : defaults.repairOrder,
  };
  const job = await createPlaygroundJob({
    kind: "hydration",
    title: "Citation image hydration pipeline run",
    providerLabel: "Claude Agent SDK",
    model: input.model,
    input,
  });
  spawnWorker(job.id);
  return NextResponse.json({ jobId: job.id, job });
}
