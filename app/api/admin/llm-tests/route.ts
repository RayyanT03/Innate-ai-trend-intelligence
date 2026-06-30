import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { listRuns } from "@/lib/llm-test/results-store";
import {
  buildTestMatrix,
  getPhaseMatrix,
  estimateMatrixCost,
  executeRun,
} from "@/lib/llm-test/runner";
import type { GenerationType } from "@/lib/llm-test/types";

/**
 * GET /api/admin/llm-tests — List all test runs
 */
export async function GET(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  const runs = await listRuns();
  return NextResponse.json({ runs });
}

/**
 * POST /api/admin/llm-tests — Trigger a new test run
 *
 * Body: {
 *   phase?: number,
 *   models?: string[],
 *   generationTypes?: GenerationType[],
 *   name?: string,
 *   maxCost?: number,
 *   dryRun?: boolean
 * }
 */
export async function POST(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  const body = await request.json();
  const {
    phase,
    models,
    generationTypes,
    name,
    maxCost = 20,
    dryRun = false,
  } = body as {
    phase?: number;
    models?: string[];
    generationTypes?: GenerationType[];
    name?: string;
    maxCost?: number;
    dryRun?: boolean;
  };

  if (!phase && !models) {
    return NextResponse.json(
      { error: "Specify phase or models" },
      { status: 400 },
    );
  }

  // Build matrix
  const matrixOptions = phase ? getPhaseMatrix(phase) : {
    models: models!,
    generationTypes: generationTypes ?? ["home-overview" as const, "home-deep-dive" as const, "beauty-deep-dive" as const],
    strategies: ["single" as const],
    outputFormats: ["json_object" as const],
    chainOfThought: [false],
    temperatures: [0.7],
    schemaStrictness: ["strict" as const],
    repetitions: 2,
  };

  if (models) matrixOptions.models = models;
  if (generationTypes) matrixOptions.generationTypes = generationTypes;

  const configs = buildTestMatrix(matrixOptions);
  const estimate = estimateMatrixCost(configs);

  if (dryRun) {
    return NextResponse.json({
      dryRun: true,
      totalTests: configs.length,
      estimatedCost: estimate.totalEstimatedCost,
      perModel: estimate.perModel,
    });
  }

  // Start run in background (non-blocking)
  const runName = name ?? `Phase ${phase ?? "custom"} — ${new Date().toISOString().slice(0, 10)}`;

  // Execute and return immediately with run ID
  const runPromise = executeRun(runName, phase ?? 0, configs, { maxCost });

  // Wait a moment for the run to be created
  const run = await runPromise.catch((err) => {
    console.error("Run failed:", err);
    return null;
  });

  if (!run) {
    return NextResponse.json(
      { error: "Failed to start test run" },
      { status: 500 },
    );
  }

  return NextResponse.json({
    runId: run.id,
    status: run.status,
    totalTests: run.results.length,
    totalCostUsd: run.totalCostUsd,
    summary: run.summary,
  });
}
