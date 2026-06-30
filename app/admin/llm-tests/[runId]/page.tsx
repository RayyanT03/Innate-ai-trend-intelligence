"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import type { TestRun, TestResult } from "@/lib/llm-test/types";

type SortKey =
  | "model"
  | "genType"
  | "strategy"
  | "pass"
  | "quality"
  | "latency"
  | "cost"
  | "arrayComp"
  | "enumAdh"
  | "sourceAcc"
  | "hallucinations";

export default function RunDetailPage({
  params,
}: {
  params: Promise<{ runId: string }>;
}) {
  const { runId } = use(params);
  const [run, setRun] = useState<TestRun | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("model");
  const [sortAsc, setSortAsc] = useState(true);
  const [selectedResult, setSelectedResult] = useState<TestResult | null>(null);
  const [viewMode, setViewMode] = useState<"table" | "pivot">("table");

  useEffect(() => {
    async function fetchRun() {
      try {
        const res = await fetch(`/api/admin/llm-tests/${runId}`);
        if (!res.ok) throw new Error("Failed to load run");
        const data = await res.json();
        setRun(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load run");
      } finally {
        setLoading(false);
      }
    }
    fetchRun();
  }, [runId]);

  if (loading) {
    return (
      <div className="text-center py-12 text-gray-400 font-body text-sm">
        Loading run details...
      </div>
    );
  }

  if (error || !run) {
    return (
      <div className="text-center py-12">
        <p className="text-red-600 font-body text-sm">{error ?? "Run not found"}</p>
        <Link
          href="/admin/llm-tests"
          className="text-primary hover:underline text-sm font-body mt-2 inline-block"
        >
          Back to runs
        </Link>
      </div>
    );
  }

  const { summary, results } = run;

  // Sort results
  const sortedResults = [...results].sort((a, b) => {
    const dir = sortAsc ? 1 : -1;
    switch (sortKey) {
      case "model":
        return a.config.model.localeCompare(b.config.model) * dir;
      case "genType":
        return a.config.generationType.localeCompare(b.config.generationType) * dir;
      case "strategy":
        return a.config.strategy.localeCompare(b.config.strategy) * dir;
      case "pass":
        return ((a.evaluation.schema.pass ? 1 : 0) - (b.evaluation.schema.pass ? 1 : 0)) * dir;
      case "quality":
        return (a.evaluation.contentQuality.score - b.evaluation.contentQuality.score) * dir;
      case "latency":
        return (a.response.latencyMs - b.response.latencyMs) * dir;
      case "cost":
        return (a.costUsd - b.costUsd) * dir;
      case "arrayComp":
        return (a.evaluation.arrayCompliance.complianceRate - b.evaluation.arrayCompliance.complianceRate) * dir;
      case "enumAdh":
        return (a.evaluation.enumAdherence.adherenceRate - b.evaluation.enumAdherence.adherenceRate) * dir;
      case "sourceAcc":
        return (a.evaluation.sourceAccuracy.accuracyRate - b.evaluation.sourceAccuracy.accuracyRate) * dir;
      case "hallucinations":
        return (a.evaluation.hallucination.flagCount - b.evaluation.hallucination.flagCount) * dir;
      default:
        return 0;
    }
  });

  // Pivot data: models as columns, gen types as rows
  const models = [...new Set(results.map((r) => r.config.model))];
  const genTypes = [...new Set(results.map((r) => r.config.generationType))];

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
  }

  const SortHeader = ({ label, sortKeyName }: { label: string; sortKeyName: SortKey }) => (
    <th
      className="px-3 py-2 text-left font-medium text-gray-600 cursor-pointer hover:text-primary select-none"
      onClick={() => handleSort(sortKeyName)}
    >
      {label}
      {sortKey === sortKeyName && (
        <span className="ml-1 text-xs">{sortAsc ? "\u25B2" : "\u25BC"}</span>
      )}
    </th>
  );

  return (
    <div>
      {/* Breadcrumb */}
      <div className="mb-6">
        <Link
          href="/admin/llm-tests"
          className="text-sm text-gray-500 hover:text-primary font-body transition-colors"
        >
          <span className="material-symbols-outlined text-[16px] align-middle mr-1">
            arrow_back
          </span>
          All Runs
        </Link>
      </div>

      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-2xl font-display font-bold text-primary">
            {run.name}
          </h1>
          <p className="text-sm text-gray-500 font-body mt-1">
            {run.id} | Phase {run.phase || "—"} |{" "}
            {new Date(run.createdAt).toLocaleDateString("en-GB")}
          </p>
        </div>
        <span
          className={`px-3 py-1 text-sm ${
            run.status === "completed"
              ? "bg-green-100 text-green-800"
              : run.status === "running"
                ? "bg-blue-100 text-blue-800"
                : run.status === "aborted"
                  ? "bg-yellow-100 text-yellow-800"
                  : "bg-red-100 text-red-800"
          }`}
        >
          {run.status}
        </span>
      </div>

      {/* Summary Cards */}
      {summary && (
        <div className="grid grid-cols-6 gap-4 mb-8">
          <SummaryCard
            label="Tests"
            value={`${summary.passedTests}/${summary.totalTests}`}
            subtext={`${summary.failedTests} failed, ${summary.errorTests} errors`}
          />
          <SummaryCard
            label="Pass Rate"
            value={`${(summary.passRate * 100).toFixed(0)}%`}
            color={summary.passRate >= 0.8 ? "green" : summary.passRate >= 0.5 ? "yellow" : "red"}
          />
          <SummaryCard
            label="Avg Quality"
            value={`${summary.avgContentQuality}/100`}
          />
          <SummaryCard
            label="Avg Latency"
            value={`${(summary.avgLatencyMs / 1000).toFixed(1)}s`}
          />
          <SummaryCard
            label="Total Cost"
            value={`$${summary.totalCostUsd.toFixed(4)}`}
          />
          <SummaryCard
            label="Best Model"
            value={summary.bestModel || "—"}
            subtext={`${(summary.bestModelPassRate * 100).toFixed(0)}% pass rate`}
          />
        </div>
      )}

      {/* View Toggle */}
      <div className="flex gap-2 mb-4">
        <button
          onClick={() => setViewMode("table")}
          className={`px-3 py-1.5 text-sm font-body transition-colors ${
            viewMode === "table"
              ? "bg-primary text-white"
              : "bg-white text-gray-600 border border-gray-200 hover:border-primary"
          }`}
        >
          Table View
        </button>
        <button
          onClick={() => setViewMode("pivot")}
          className={`px-3 py-1.5 text-sm font-body transition-colors ${
            viewMode === "pivot"
              ? "bg-primary text-white"
              : "bg-white text-gray-600 border border-gray-200 hover:border-primary"
          }`}
        >
          Model Pivot
        </button>
      </div>

      {/* Comparison Table */}
      {viewMode === "table" && (
        <div className="bg-white border border-gray-100 shadow-sm overflow-x-auto">
          <table className="w-full text-xs font-body">
            <thead>
              <tr className="border-b border-gray-100 bg-cream/50">
                <SortHeader label="Model" sortKeyName="model" />
                <SortHeader label="Gen Type" sortKeyName="genType" />
                <SortHeader label="Strategy" sortKeyName="strategy" />
                <SortHeader label="Pass" sortKeyName="pass" />
                <SortHeader label="Quality" sortKeyName="quality" />
                <SortHeader label="Array %" sortKeyName="arrayComp" />
                <SortHeader label="Enum %" sortKeyName="enumAdh" />
                <SortHeader label="Source %" sortKeyName="sourceAcc" />
                <SortHeader label="Halluc." sortKeyName="hallucinations" />
                <SortHeader label="Latency" sortKeyName="latency" />
                <SortHeader label="Cost" sortKeyName="cost" />
                <th className="px-3 py-2 text-left font-medium text-gray-600">
                  Details
                </th>
              </tr>
            </thead>
            <tbody>
              {sortedResults.map((r) => (
                <tr
                  key={r.id}
                  className={`border-b border-gray-50 hover:bg-cream/30 transition-colors ${
                    r.error ? "bg-red-50/30" : ""
                  }`}
                >
                  <td className="px-3 py-2 font-medium text-gray-800">
                    {r.config.model}
                  </td>
                  <td className="px-3 py-2 text-gray-600">
                    {r.config.generationType}
                  </td>
                  <td className="px-3 py-2 text-gray-600">
                    {r.config.strategy}
                    {r.config.chainOfThought && " +CoT"}
                    {r.config.schemaStrictness === "relaxed" && " (relaxed)"}
                  </td>
                  <td className="px-3 py-2 text-center">
                    {r.error ? (
                      <span className="text-red-600" title={r.error}>ERR</span>
                    ) : r.evaluation.schema.pass ? (
                      <span className="text-green-700 font-bold">PASS</span>
                    ) : (
                      <span className="text-red-600 font-bold">FAIL</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-center text-gray-700">
                    {r.evaluation.contentQuality.score}
                  </td>
                  <td className="px-3 py-2 text-center">
                    <RateCell rate={r.evaluation.arrayCompliance.complianceRate} />
                  </td>
                  <td className="px-3 py-2 text-center">
                    <RateCell rate={r.evaluation.enumAdherence.adherenceRate} />
                  </td>
                  <td className="px-3 py-2 text-center">
                    <RateCell rate={r.evaluation.sourceAccuracy.accuracyRate} />
                  </td>
                  <td className="px-3 py-2 text-center">
                    <span
                      className={
                        r.evaluation.hallucination.flagCount > 0
                          ? "text-red-600 font-bold"
                          : "text-green-700"
                      }
                    >
                      {r.evaluation.hallucination.flagCount}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right text-gray-600">
                    {(r.response.latencyMs / 1000).toFixed(1)}s
                  </td>
                  <td className="px-3 py-2 text-right text-gray-600">
                    ${r.costUsd.toFixed(4)}
                  </td>
                  <td className="px-3 py-2">
                    <button
                      onClick={() => setSelectedResult(r)}
                      className="text-primary hover:underline"
                    >
                      View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pivot View */}
      {viewMode === "pivot" && (
        <div className="bg-white border border-gray-100 shadow-sm overflow-x-auto">
          <table className="w-full text-xs font-body">
            <thead>
              <tr className="border-b border-gray-100 bg-cream/50">
                <th className="px-3 py-2 text-left font-medium text-gray-600">
                  Gen Type
                </th>
                {models.map((model) => (
                  <th
                    key={model}
                    className="px-3 py-2 text-center font-medium text-gray-600"
                  >
                    {model}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {genTypes.map((gt) => (
                <tr key={gt} className="border-b border-gray-50">
                  <td className="px-3 py-3 font-medium text-gray-800">{gt}</td>
                  {models.map((model) => {
                    const modelResults = results.filter(
                      (r) =>
                        r.config.model === model &&
                        r.config.generationType === gt,
                    );
                    if (modelResults.length === 0) {
                      return (
                        <td key={model} className="px-3 py-3 text-center text-gray-300">
                          —
                        </td>
                      );
                    }
                    const passed = modelResults.filter(
                      (r) => r.evaluation.schema.pass && !r.error,
                    ).length;
                    const passRate = passed / modelResults.length;
                    const avgQuality =
                      modelResults.reduce(
                        (s, r) => s + r.evaluation.contentQuality.score,
                        0,
                      ) / modelResults.length;
                    const totalCost = modelResults.reduce(
                      (s, r) => s + r.costUsd,
                      0,
                    );

                    return (
                      <td key={model} className="px-3 py-3 text-center">
                        <div
                          className={`font-bold ${
                            passRate >= 0.8
                              ? "text-green-700"
                              : passRate >= 0.5
                                ? "text-yellow-700"
                                : "text-red-700"
                          }`}
                        >
                          {(passRate * 100).toFixed(0)}%
                        </div>
                        <div className="text-gray-500 mt-0.5">
                          Q:{avgQuality.toFixed(0)} | ${totalCost.toFixed(3)}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Detail Modal */}
      {selectedResult && (
        <DetailModal
          result={selectedResult}
          onClose={() => setSelectedResult(null)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function SummaryCard({
  label,
  value,
  subtext,
  color,
}: {
  label: string;
  value: string;
  subtext?: string;
  color?: "green" | "yellow" | "red";
}) {
  const colorClass =
    color === "green"
      ? "text-green-700"
      : color === "yellow"
        ? "text-yellow-700"
        : color === "red"
          ? "text-red-700"
          : "text-gray-900";

  return (
    <div className="bg-white border border-gray-100 shadow-sm p-4">
      <div className="text-xs text-gray-500 font-body mb-1">{label}</div>
      <div className={`text-lg font-display font-bold ${colorClass}`}>
        {value}
      </div>
      {subtext && (
        <div className="text-xs text-gray-400 font-body mt-1">{subtext}</div>
      )}
    </div>
  );
}

function RateCell({ rate }: { rate: number }) {
  const pct = (rate * 100).toFixed(0);
  return (
    <span
      className={
        rate >= 0.95
          ? "text-green-700"
          : rate >= 0.75
            ? "text-yellow-700"
            : "text-red-600"
      }
    >
      {pct}%
    </span>
  );
}

function DetailModal({
  result,
  onClose,
}: {
  result: TestResult;
  onClose: () => void;
}) {
  const [activeTab, setActiveTab] = useState<
    "overview" | "schema" | "quality" | "hallucination" | "raw"
  >("overview");

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-white w-[900px] max-h-[85vh] overflow-y-auto shadow-lg">
        {/* Modal Header */}
        <div className="flex items-center justify-between p-4 border-b border-gray-100 sticky top-0 bg-white">
          <div>
            <h2 className="text-lg font-display font-bold text-primary">
              {result.config.model} — {result.config.generationType}
            </h2>
            <p className="text-xs text-gray-500 font-body mt-0.5">
              {result.config.strategy} | temp {result.config.temperature} |{" "}
              {result.config.outputFormat}
              {result.config.chainOfThought ? " | CoT" : ""}
              {result.config.schemaStrictness === "relaxed" ? " | relaxed" : ""}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 transition-colors"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-gray-100 px-4">
          {(
            [
              "overview",
              "schema",
              "quality",
              "hallucination",
              "raw",
            ] as const
          ).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-3 py-2 text-sm font-body capitalize transition-colors ${
                activeTab === tab
                  ? "text-primary border-b-2 border-primary"
                  : "text-gray-500 hover:text-gray-700"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        <div className="p-4">
          {result.error && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 text-sm font-body">
              <strong>Error:</strong> {result.error}
            </div>
          )}

          {activeTab === "overview" && (
            <div className="grid grid-cols-3 gap-4">
              <MetricBox
                label="Schema"
                value={result.evaluation.schema.pass ? "PASS" : "FAIL"}
                valueColor={result.evaluation.schema.pass ? "green" : "red"}
                detail={`${result.evaluation.schema.issueCount} issues`}
              />
              <MetricBox
                label="Content Quality"
                value={`${result.evaluation.contentQuality.score}/100`}
                detail={`R:${result.evaluation.contentQuality.richness} U:${result.evaluation.contentQuality.uniqueness} S:${result.evaluation.contentQuality.specificity}`}
              />
              <MetricBox
                label="Source Accuracy"
                value={`${(result.evaluation.sourceAccuracy.accuracyRate * 100).toFixed(0)}%`}
                detail={`${result.evaluation.sourceAccuracy.validCitations}/${result.evaluation.sourceAccuracy.totalCitations} valid`}
              />
              <MetricBox
                label="Array Compliance"
                value={`${(result.evaluation.arrayCompliance.complianceRate * 100).toFixed(0)}%`}
                detail={`${result.evaluation.arrayCompliance.compliantArrays}/${result.evaluation.arrayCompliance.totalArrays}`}
              />
              <MetricBox
                label="Enum Adherence"
                value={`${(result.evaluation.enumAdherence.adherenceRate * 100).toFixed(0)}%`}
                detail={`${result.evaluation.enumAdherence.compliantFields}/${result.evaluation.enumAdherence.totalEnumFields}`}
              />
              <MetricBox
                label="Hallucinations"
                value={`${result.evaluation.hallucination.flagCount}`}
                valueColor={result.evaluation.hallucination.flagCount > 0 ? "red" : "green"}
              />
              <MetricBox
                label="Latency"
                value={`${(result.response.latencyMs / 1000).toFixed(1)}s`}
              />
              <MetricBox
                label="Tokens"
                value={`${(result.response.inputTokens + result.response.outputTokens).toLocaleString()}`}
                detail={`In: ${result.response.inputTokens.toLocaleString()} | Out: ${result.response.outputTokens.toLocaleString()}`}
              />
              <MetricBox
                label="Cost"
                value={`$${result.costUsd.toFixed(4)}`}
              />
            </div>
          )}

          {activeTab === "schema" && (
            <div>
              <h3 className="text-sm font-semibold font-body text-primary mb-2">
                Validation Issues ({result.evaluation.schema.issueCount})
              </h3>
              {result.evaluation.schema.issues.length === 0 ? (
                <p className="text-sm text-green-700 font-body">
                  No schema validation issues.
                </p>
              ) : (
                <div className="space-y-1">
                  {result.evaluation.schema.issues.map((issue, i) => (
                    <div
                      key={i}
                      className="text-xs font-mono p-2 bg-red-50 border border-red-100 text-red-700"
                    >
                      {issue}
                    </div>
                  ))}
                </div>
              )}

              {result.evaluation.arrayCompliance.violations.length > 0 && (
                <div className="mt-4">
                  <h3 className="text-sm font-semibold font-body text-primary mb-2">
                    Array Length Violations
                  </h3>
                  {result.evaluation.arrayCompliance.violations.map((v, i) => (
                    <div
                      key={i}
                      className="text-xs font-mono p-2 bg-yellow-50 border border-yellow-100 text-yellow-800"
                    >
                      {v.path}: expected {v.expected}, got {v.actual}
                    </div>
                  ))}
                </div>
              )}

              {result.evaluation.enumAdherence.violations.length > 0 && (
                <div className="mt-4">
                  <h3 className="text-sm font-semibold font-body text-primary mb-2">
                    Enum Violations
                  </h3>
                  {result.evaluation.enumAdherence.violations.map((v, i) => (
                    <div
                      key={i}
                      className="text-xs font-mono p-2 bg-yellow-50 border border-yellow-100 text-yellow-800"
                    >
                      {v.path}: got &ldquo;{v.actual}&rdquo;, expected one of [{v.expected.join(", ")}]
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === "quality" && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-4">
                <MetricBox
                  label="Richness"
                  value={`${result.evaluation.contentQuality.richness}/100`}
                  detail="Avg description length"
                />
                <MetricBox
                  label="Uniqueness"
                  value={`${result.evaluation.contentQuality.uniqueness}/100`}
                  detail="Pairwise Jaccard distance"
                />
                <MetricBox
                  label="Specificity"
                  value={`${result.evaluation.contentQuality.specificity}/100`}
                  detail="Numbers, dates, names"
                />
              </div>

              <div>
                <h3 className="text-sm font-semibold font-body text-primary mb-2">
                  Source Accuracy
                </h3>
                <p className="text-sm font-body text-gray-700">
                  {result.evaluation.sourceAccuracy.validCitations} of{" "}
                  {result.evaluation.sourceAccuracy.totalCitations} citations match
                  known sources (
                  {(result.evaluation.sourceAccuracy.accuracyRate * 100).toFixed(0)}%)
                </p>
                {result.evaluation.sourceAccuracy.invalidSources.length > 0 && (
                  <div className="mt-2 space-y-1">
                    <p className="text-xs text-gray-500">Unknown sources:</p>
                    {result.evaluation.sourceAccuracy.invalidSources.map(
                      (s, i) => (
                        <span
                          key={i}
                          className="inline-block text-xs bg-yellow-50 text-yellow-700 px-2 py-0.5 mr-1 mb-1"
                        >
                          {s}
                        </span>
                      ),
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === "hallucination" && (
            <div>
              {result.evaluation.hallucination.flagCount === 0 ? (
                <p className="text-sm text-green-700 font-body">
                  No hallucination flags detected.
                </p>
              ) : (
                <div className="space-y-2">
                  {result.evaluation.hallucination.flags.map((flag, i) => (
                    <div
                      key={i}
                      className="p-3 bg-red-50 border border-red-100"
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-xs font-bold text-red-700 uppercase">
                          {flag.type}
                        </span>
                        <span className="text-xs text-gray-500 font-mono">
                          {flag.path}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-red-800 break-all">
                        {flag.value}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === "raw" && (
            <div>
              <h3 className="text-sm font-semibold font-body text-primary mb-2">
                Raw LLM Output
              </h3>
              <pre className="text-xs font-mono bg-gray-50 border border-gray-100 p-4 overflow-x-auto max-h-[400px] overflow-y-auto whitespace-pre-wrap">
                {result.response.rawOutput
                  ? (() => {
                      try {
                        return JSON.stringify(
                          JSON.parse(result.response.rawOutput),
                          null,
                          2,
                        );
                      } catch {
                        return result.response.rawOutput;
                      }
                    })()
                  : "No output captured"}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MetricBox({
  label,
  value,
  detail,
  valueColor,
}: {
  label: string;
  value: string;
  detail?: string;
  valueColor?: "green" | "red";
}) {
  const colorClass =
    valueColor === "green"
      ? "text-green-700"
      : valueColor === "red"
        ? "text-red-600"
        : "text-gray-900";

  return (
    <div className="p-3 bg-cream/50 border border-gray-100">
      <div className="text-xs text-gray-500 font-body">{label}</div>
      <div className={`text-sm font-bold font-body mt-0.5 ${colorClass}`}>
        {value}
      </div>
      {detail && (
        <div className="text-xs text-gray-400 font-body mt-0.5">{detail}</div>
      )}
    </div>
  );
}
