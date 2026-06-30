"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";

interface RunEntry {
  id: string;
  name: string;
  phase: number;
  status: string;
  createdAt: string;
  completedAt?: string;
  totalTests: number;
  passRate: number;
  totalCostUsd: number;
}

interface DryRunEstimate {
  totalTests: number;
  estimatedCost: number;
  perModel: Record<string, { count: number; estimatedCost: number }>;
}

export default function LLMTestsPage() {
  const [runs, setRuns] = useState<RunEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [showNewRun, setShowNewRun] = useState(false);
  const [phase, setPhase] = useState(1);
  const [maxCost, setMaxCost] = useState(10);
  const [runName, setRunName] = useState("");
  const [dryRunEstimate, setDryRunEstimate] = useState<DryRunEstimate | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchRuns = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/llm-tests");
      if (res.status === 401) {
        localStorage.removeItem("innate-admin-auth");
        window.location.reload();
        return;
      }
      if (!res.ok) throw new Error("Failed to fetch runs");
      const data = await res.json();
      setRuns(data.runs ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load runs");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRuns();
  }, [fetchRuns]);

  const [configuredProviders, setConfiguredProviders] = useState<string[]>([]);
  useEffect(() => {
    fetch("/api/admin/llm-tests/playground")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.configuredProviders)) {
          setConfiguredProviders(data.configuredProviders);
        }
      })
      .catch(() => {
        // Banner is informational only.
      });
  }, []);

  async function handleDryRun() {
    setDryRunEstimate(null);
    try {
      const res = await fetch("/api/admin/llm-tests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phase, dryRun: true }),
      });
      if (!res.ok) throw new Error("Dry run failed");
      const data = await res.json();
      setDryRunEstimate(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Dry run failed");
    }
  }

  async function handleStartRun() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/llm-tests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phase,
          maxCost,
          name: runName || undefined,
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to start run");
      }
      setShowNewRun(false);
      setDryRunEstimate(null);
      await fetchRuns();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start run");
    } finally {
      setSubmitting(false);
    }
  }

  const formatDate = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const statusBadge = (status: string) => {
    const colors: Record<string, string> = {
      completed: "bg-green-100 text-green-800",
      running: "bg-blue-100 text-blue-800",
      failed: "bg-red-100 text-red-800",
      aborted: "bg-yellow-100 text-yellow-800",
      pending: "bg-gray-100 text-gray-600",
    };
    return colors[status] ?? "bg-gray-100 text-gray-600";
  };

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-display font-bold text-primary">
            LLM Tests
          </h1>
          <p className="text-sm text-gray-500 mt-1 font-body">
            Compare models, strategies, and prompt approaches
          </p>
          {configuredProviders.length > 0 && (
            <p className="text-xs text-gray-400 mt-1 font-body">
              Configured providers: {configuredProviders.join(", ")}. Test phases that
              include other providers&apos; models will fail those tests until a key is
              added to .env.local.
            </p>
          )}
        </div>
        <button
          onClick={() => setShowNewRun(!showNewRun)}
          className="px-4 py-2 bg-primary text-white text-sm font-body hover:bg-primary/90 transition-colors"
        >
          <span className="material-symbols-outlined text-[18px] align-middle mr-1">
            add
          </span>
          New Test Run
        </button>
      </div>

      {/* Error */}
      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 text-sm font-body">
          {error}
          <button
            onClick={() => setError(null)}
            className="ml-2 text-red-500 hover:text-red-700"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* New Run Panel */}
      {showNewRun && (
        <div className="mb-8 bg-white border border-gray-100 shadow-sm p-6">
          <h2 className="text-lg font-display font-semibold text-primary mb-4">
            Configure Test Run
          </h2>

          <div className="grid grid-cols-3 gap-4 mb-4">
            <div>
              <label className="block text-sm font-body text-gray-600 mb-1">
                Phase
              </label>
              <select
                value={phase}
                onChange={(e) => {
                  setPhase(Number(e.target.value));
                  setDryRunEstimate(null);
                }}
                className="w-full px-3 py-2 border border-gray-200 text-sm font-body focus:outline-none focus:border-primary"
              >
                <option value={1}>Phase 1: Model Shootout (48 calls)</option>
                <option value={2}>Phase 2: Strategy Comparison (72 calls)</option>
                <option value={3}>Phase 3: Prompt Optimization (48 calls)</option>
                <option value={4}>Phase 4: Budget Tier (18 calls)</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-body text-gray-600 mb-1">
                Max Cost (USD)
              </label>
              <input
                type="number"
                value={maxCost}
                onChange={(e) => setMaxCost(Number(e.target.value))}
                className="w-full px-3 py-2 border border-gray-200 text-sm font-body focus:outline-none focus:border-primary"
                min={1}
                step={1}
              />
            </div>
            <div>
              <label className="block text-sm font-body text-gray-600 mb-1">
                Run Name (optional)
              </label>
              <input
                type="text"
                value={runName}
                onChange={(e) => setRunName(e.target.value)}
                placeholder={`Phase ${phase} — ${new Date().toISOString().slice(0, 10)}`}
                className="w-full px-3 py-2 border border-gray-200 text-sm font-body focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          {/* Dry Run Estimate */}
          {dryRunEstimate && (
            <div className="mb-4 p-4 bg-cream border border-gray-100">
              <h3 className="text-sm font-semibold font-body text-primary mb-2">
                Cost Estimate
              </h3>
              <p className="text-sm font-body text-gray-700">
                <strong>{dryRunEstimate.totalTests}</strong> tests |{" "}
                <strong>${dryRunEstimate.estimatedCost.toFixed(2)}</strong>{" "}
                estimated
              </p>
              <div className="mt-2 grid grid-cols-4 gap-2">
                {Object.entries(dryRunEstimate.perModel).map(([model, stats]) => (
                  <div
                    key={model}
                    className="text-xs font-body text-gray-500 p-2 bg-white border border-gray-50"
                  >
                    <div className="font-medium text-gray-700">{model}</div>
                    <div>
                      {stats.count} tests · ${stats.estimatedCost.toFixed(4)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex gap-3">
            <button
              onClick={handleDryRun}
              className="px-4 py-2 border border-primary text-primary text-sm font-body hover:bg-primary/5 transition-colors"
            >
              Estimate Cost
            </button>
            <button
              onClick={handleStartRun}
              disabled={submitting}
              className="px-4 py-2 bg-primary text-white text-sm font-body hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              {submitting ? "Running..." : "Start Run"}
            </button>
            <button
              onClick={() => {
                setShowNewRun(false);
                setDryRunEstimate(null);
              }}
              className="px-4 py-2 text-gray-500 text-sm font-body hover:text-gray-700 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Runs Table */}
      {loading ? (
        <div className="text-center py-12 text-gray-400 font-body text-sm">
          Loading runs...
        </div>
      ) : runs.length === 0 ? (
        <div className="text-center py-12 bg-white border border-gray-100 shadow-sm">
          <span className="material-symbols-outlined text-4xl text-gray-300 mb-2 block">
            science
          </span>
          <p className="text-gray-500 font-body text-sm">
            No test runs yet. Click &ldquo;New Test Run&rdquo; to start.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-gray-100 shadow-sm overflow-hidden">
          <table className="w-full text-sm font-body">
            <thead>
              <tr className="border-b border-gray-100 bg-cream/50">
                <th className="px-4 py-3 text-left font-medium text-gray-600">
                  Run
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-600">
                  Phase
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-600">
                  Date
                </th>
                <th className="px-4 py-3 text-center font-medium text-gray-600">
                  Tests
                </th>
                <th className="px-4 py-3 text-center font-medium text-gray-600">
                  Pass Rate
                </th>
                <th className="px-4 py-3 text-right font-medium text-gray-600">
                  Cost
                </th>
                <th className="px-4 py-3 text-center font-medium text-gray-600">
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {runs
                .sort(
                  (a, b) =>
                    new Date(b.createdAt).getTime() -
                    new Date(a.createdAt).getTime(),
                )
                .map((run) => (
                  <tr
                    key={run.id}
                    className="border-b border-gray-50 hover:bg-cream/30 transition-colors"
                  >
                    <td className="px-4 py-3">
                      <Link
                        href={`/admin/llm-tests/${run.id}`}
                        className="text-primary hover:underline font-medium"
                      >
                        {run.name}
                      </Link>
                      <div className="text-xs text-gray-400 mt-0.5">
                        {run.id}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {run.phase || "—"}
                    </td>
                    <td className="px-4 py-3 text-gray-500">
                      {formatDate(run.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-center text-gray-700">
                      {run.totalTests}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span
                        className={`font-medium ${
                          run.passRate >= 0.8
                            ? "text-green-700"
                            : run.passRate >= 0.5
                              ? "text-yellow-700"
                              : "text-red-700"
                        }`}
                      >
                        {(run.passRate * 100).toFixed(0)}%
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-gray-600">
                      ${run.totalCostUsd.toFixed(4)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 text-xs ${statusBadge(run.status)}`}
                      >
                        {run.status}
                      </span>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
