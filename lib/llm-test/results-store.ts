/**
 * Results Store — File-based storage for test runs
 *
 * Stores results as JSON in data/llm-test-results/
 */

import { promises as fs } from "fs";
import path from "path";
import type { TestRun, RunSummary } from "./types";

const RESULTS_DIR = path.join(process.cwd(), "data", "llm-test-results");
const RUNS_DIR = path.join(RESULTS_DIR, "runs");
const SUMMARY_PATH = path.join(RESULTS_DIR, "summary.json");

interface RunIndex {
  runs: RunIndexEntry[];
}

interface RunIndexEntry {
  id: string;
  name: string;
  phase: number | string;
  status: string;
  createdAt: string;
  completedAt?: string;
  totalTests: number;
  passRate: number;
  totalCostUsd: number;
}

async function ensureDirs(): Promise<void> {
  await fs.mkdir(RUNS_DIR, { recursive: true });
}

export async function saveRun(run: TestRun): Promise<void> {
  await ensureDirs();
  const runPath = path.join(RUNS_DIR, `${run.id}.json`);
  await fs.writeFile(runPath, JSON.stringify(run, null, 2));
  await updateIndex(run);
}

export async function loadRun(runId: string): Promise<TestRun | null> {
  const runPath = path.join(RUNS_DIR, `${runId}.json`);
  try {
    const content = await fs.readFile(runPath, "utf-8");
    return JSON.parse(content) as TestRun;
  } catch {
    return null;
  }
}

export async function listRuns(): Promise<RunIndexEntry[]> {
  try {
    const content = await fs.readFile(SUMMARY_PATH, "utf-8");
    const index = JSON.parse(content) as RunIndex;
    return index.runs;
  } catch {
    return [];
  }
}

export async function deleteRun(runId: string): Promise<boolean> {
  const runPath = path.join(RUNS_DIR, `${runId}.json`);
  try {
    await fs.unlink(runPath);
    // Update index
    const runs = await listRuns();
    const filtered = runs.filter((r) => r.id !== runId);
    await fs.writeFile(SUMMARY_PATH, JSON.stringify({ runs: filtered }, null, 2));
    return true;
  } catch {
    return false;
  }
}

async function updateIndex(run: TestRun): Promise<void> {
  const runs = await listRuns();

  const entry: RunIndexEntry = {
    id: run.id,
    name: run.name,
    phase: run.phase,
    status: run.status,
    createdAt: run.createdAt,
    completedAt: run.completedAt,
    totalTests: run.results.length,
    passRate: run.summary?.passRate ?? 0,
    totalCostUsd: run.totalCostUsd,
  };

  const existingIdx = runs.findIndex((r) => r.id === run.id);
  if (existingIdx >= 0) {
    runs[existingIdx] = entry;
  } else {
    runs.push(entry);
  }

  await fs.writeFile(SUMMARY_PATH, JSON.stringify({ runs }, null, 2));
}

export function computeSummary(run: TestRun): RunSummary {
  const results = run.results;
  const passed = results.filter((r) => r.evaluation.schema.pass && !r.error);
  const failed = results.filter((r) => !r.evaluation.schema.pass && !r.error);
  const errors = results.filter((r) => !!r.error);

  const avgLatency = results.length
    ? results.reduce((sum, r) => sum + r.response.latencyMs, 0) / results.length
    : 0;

  const avgQuality = results.length
    ? results.reduce((sum, r) => sum + r.evaluation.contentQuality.score, 0) / results.length
    : 0;

  const avgSourceAcc = results.length
    ? results.reduce((sum, r) => sum + r.evaluation.sourceAccuracy.accuracyRate, 0) / results.length
    : 0;

  // Find best model by pass rate
  const modelStats = new Map<string, { pass: number; total: number }>();
  for (const r of results) {
    const model = r.config.model;
    const stats = modelStats.get(model) ?? { pass: 0, total: 0 };
    stats.total++;
    if (r.evaluation.schema.pass && !r.error) stats.pass++;
    modelStats.set(model, stats);
  }

  let bestModel = "";
  let bestModelPassRate = 0;
  for (const [model, stats] of modelStats) {
    const rate = stats.total ? stats.pass / stats.total : 0;
    if (rate > bestModelPassRate) {
      bestModelPassRate = rate;
      bestModel = model;
    }
  }

  return {
    totalTests: results.length,
    passedTests: passed.length,
    failedTests: failed.length,
    errorTests: errors.length,
    passRate: results.length ? passed.length / results.length : 0,
    avgLatencyMs: Math.round(avgLatency),
    avgContentQuality: Math.round(avgQuality * 10) / 10,
    avgSourceAccuracy: Math.round(avgSourceAcc * 1000) / 1000,
    totalCostUsd: run.totalCostUsd,
    bestModel,
    bestModelPassRate: Math.round(bestModelPassRate * 1000) / 1000,
  };
}
