"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";

interface ModelInfo {
  id: string;
  displayName: string;
  provider: string;
  tier: number;
  inputCostPer1M: number;
  outputCostPer1M: number;
  available?: boolean;
}

interface PlaygroundResult {
  model: string;
  displayName: string;
  content: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  costUsd: number;
  finishReason: string;
  citations?: string[];
  searchResults?: { title: string; url: string; snippet: string }[];
  error?: string;
}

// Preferred default selection, filtered to configured providers at load time.
const DEFAULT_SELECTED = ["sonar-pro", "claude-sonnet-4-6", "gpt-4.1-web"];

export default function PlaygroundPage() {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [systemPrompt, setSystemPrompt] = useState("");
  const [userPrompt, setUserPrompt] = useState("");
  const [defaultSystemPrompt, setDefaultSystemPrompt] = useState("");
  const [defaultUserPrompt, setDefaultUserPrompt] = useState("");
  const [selectedModels, setSelectedModels] = useState<Set<string>>(
    new Set(DEFAULT_SELECTED),
  );
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(8000);
  const [results, setResults] = useState<PlaygroundResult[]>([]);
  const [running, setRunning] = useState(false);
  const [configuredProviders, setConfiguredProviders] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedSections, setExpandedSections] = useState<
    Record<string, Set<string>>
  >({});

  const fetchDefaults = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/llm-tests/playground");
      if (res.status === 401) {
        // Cookie expired — clear localStorage and force re-auth
        localStorage.removeItem("innate-admin-auth");
        window.location.reload();
        return;
      }
      if (!res.ok) throw new Error("Failed to load defaults");
      const data = await res.json();
      setModels(data.models);
      setConfiguredProviders(data.configuredProviders || []);
      // Drop defaults whose provider has no API key configured.
      const availableIds = new Set(
        (data.models as ModelInfo[])
          .filter((model) => model.available !== false)
          .map((model) => model.id)
      );
      setSelectedModels(
        (prev) => new Set([...prev].filter((id) => availableIds.has(id)))
      );
      setSystemPrompt(data.defaultSystemPrompt);
      setUserPrompt(data.defaultUserPrompt);
      setDefaultSystemPrompt(data.defaultSystemPrompt);
      setDefaultUserPrompt(data.defaultUserPrompt);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDefaults();
  }, [fetchDefaults]);

  function toggleModel(id: string) {
    setSelectedModels((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSection(model: string, section: string) {
    setExpandedSections((prev) => {
      const modelSections = prev[model] ?? new Set<string>();
      const next = new Set(modelSections);
      if (next.has(section)) next.delete(section);
      else next.add(section);
      return { ...prev, [model]: next };
    });
  }

  function isSectionExpanded(model: string, section: string): boolean {
    return expandedSections[model]?.has(section) ?? false;
  }

  function resetDefaults() {
    setSystemPrompt(defaultSystemPrompt);
    setUserPrompt(defaultUserPrompt);
    setTemperature(0.7);
    setMaxTokens(8000);
  }

  async function handleRun() {
    const selected = Array.from(selectedModels);
    if (selected.length === 0) {
      setError("Select at least one model");
      return;
    }

    setRunning(true);
    setError(null);
    setResults([]);

    try {
      const res = await fetch("/api/admin/llm-tests/playground", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemPrompt,
          userPrompt,
          models: selected,
          temperature,
          maxTokens,
          outputFormat: "json_object",
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Run failed");
      }
      const data = await res.json();
      setResults(data.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Run failed");
    } finally {
      setRunning(false);
    }
  }

  // Estimate cost for selected models (rough estimate: ~8K input, ~4K output)
  function estimateCost(): number {
    let total = 0;
    for (const id of selectedModels) {
      const model = models.find((m) => m.id === id);
      if (model) {
        total +=
          (8000 / 1_000_000) * model.inputCostPer1M +
          (4000 / 1_000_000) * model.outputCostPer1M;
      }
    }
    return total;
  }

  // Count URLs found in raw JSON content
  function countUrlsInContent(content: string): number {
    const urlPattern = /https?:\/\/[^\s"',}\]]+/g;
    const matches = content.match(urlPattern);
    if (!matches) return 0;
    // Filter out placeholder URLs
    return matches.filter(
      (u) => !u.includes("placeholder.co"),
    ).length;
  }

  if (loading) {
    return (
      <div className="text-center py-12 text-gray-400 font-body text-sm">
        Loading playground...
      </div>
    );
  }

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <Link
            href="/admin/llm-tests"
            className="text-gray-400 hover:text-primary transition-colors"
          >
            <span className="material-symbols-outlined text-[20px]">
              arrow_back
            </span>
          </Link>
          <div>
            <h1 className="text-2xl font-display font-bold text-primary">
              LLM Playground
            </h1>
            <p className="text-sm text-gray-500 mt-0.5 font-body">
              Experiment with prompts, compare models, inspect citations
            </p>
          </div>
        </div>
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

      {/* Prompt Editors */}
      <div className="grid grid-cols-2 gap-4 mb-4">
        <div className="bg-white border border-gray-100 shadow-sm p-4">
          <div className="flex items-center justify-between mb-2">
            <label className="text-sm font-body font-medium text-gray-700">
              System Prompt
            </label>
            <button
              onClick={resetDefaults}
              className="text-xs text-gray-400 hover:text-primary font-body transition-colors"
            >
              Reset defaults
            </button>
          </div>
          <textarea
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            rows={10}
            className="w-full px-3 py-2 border border-gray-200 text-xs font-mono focus:outline-none focus:border-primary resize-y"
          />
        </div>
        <div className="bg-white border border-gray-100 shadow-sm p-4">
          <label className="block text-sm font-body font-medium text-gray-700 mb-2">
            User Prompt
          </label>
          <textarea
            value={userPrompt}
            onChange={(e) => setUserPrompt(e.target.value)}
            rows={10}
            className="w-full px-3 py-2 border border-gray-200 text-xs font-mono focus:outline-none focus:border-primary resize-y"
          />
        </div>
      </div>

      {/* Model Selection + Controls */}
      <div className="bg-white border border-gray-100 shadow-sm p-4 mb-4">
        <label className="block text-sm font-body font-medium text-gray-700 mb-2">
          Models
        </label>
        <div className="flex flex-wrap gap-2 mb-3">
          {models.map((model) => (
            <label
              key={model.id}
              title={
                model.available === false
                  ? "No API key configured for this provider"
                  : undefined
              }
              className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-body border transition-colors ${
                model.available === false
                  ? "bg-gray-50 border-gray-200 text-gray-400 cursor-not-allowed"
                  : selectedModels.has(model.id)
                    ? "bg-primary/5 border-primary text-primary cursor-pointer"
                    : "bg-white border-gray-200 text-gray-600 hover:border-gray-300 cursor-pointer"
              }`}
            >
              <input
                type="checkbox"
                checked={selectedModels.has(model.id)}
                disabled={model.available === false}
                onChange={() => toggleModel(model.id)}
                className="sr-only"
              />
              <span
                className={`w-3 h-3 border flex items-center justify-center ${
                  selectedModels.has(model.id)
                    ? "bg-primary border-primary"
                    : "border-gray-300"
                }`}
              >
                {selectedModels.has(model.id) && (
                  <span className="material-symbols-outlined text-white text-[10px]">
                    check
                  </span>
                )}
              </span>
              {model.displayName}
              {model.available === false && (
                <span className="ml-1 px-1 py-0.5 text-[9px] uppercase tracking-wide bg-gray-200 text-gray-500">
                  no API key
                </span>
              )}
            </label>
          ))}
        </div>
        {models.some((model) => model.available === false) && (
          <p className="mt-2 text-[11px] font-body text-gray-400">
            Models marked &quot;no API key&quot; need their provider&apos;s key added to{" "}
            <span className="font-mono">.env.local</span> (e.g.{" "}
            <span className="font-mono">OPENAI_API_KEY</span>,{" "}
            <span className="font-mono">GEMINI_API_KEY</span>)
            {configuredProviders.length > 0 && (
              <> — currently configured: {configuredProviders.join(", ")}</>
            )}
            .
          </p>
        )}

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <label className="text-xs font-body text-gray-500">
              Temperature:
            </label>
            <input
              type="number"
              value={temperature}
              onChange={(e) => setTemperature(Number(e.target.value))}
              className="w-16 px-2 py-1 border border-gray-200 text-xs font-body focus:outline-none focus:border-primary"
              min={0}
              max={2}
              step={0.1}
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs font-body text-gray-500">
              Max tokens:
            </label>
            <input
              type="number"
              value={maxTokens}
              onChange={(e) => setMaxTokens(Number(e.target.value))}
              className="w-20 px-2 py-1 border border-gray-200 text-xs font-body focus:outline-none focus:border-primary"
              min={100}
              max={65536}
              step={500}
            />
          </div>
          <div className="flex-1" />
          <button
            onClick={handleRun}
            disabled={running || selectedModels.size === 0}
            className="px-5 py-2 bg-primary text-white text-sm font-body hover:bg-primary/90 transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            <span className="material-symbols-outlined text-[18px]">
              {running ? "hourglass_top" : "play_arrow"}
            </span>
            {running
              ? "Running..."
              : `Run ${selectedModels.size} model${selectedModels.size !== 1 ? "s" : ""} (est. ~$${estimateCost().toFixed(3)})`}
          </button>
        </div>
      </div>

      {/* Results */}
      {results.length > 0 && (
        <>
          {/* Result Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
            {results.map((result) => (
              <div
                key={result.model}
                className={`bg-white border shadow-sm ${
                  result.error
                    ? "border-red-200"
                    : "border-gray-100"
                }`}
              >
                {/* Card Header */}
                <div className="p-4 border-b border-gray-50">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display font-semibold text-primary text-sm">
                      {result.displayName}
                    </h3>
                    {result.error && (
                      <span className="text-xs bg-red-100 text-red-700 px-2 py-0.5">
                        Error
                      </span>
                    )}
                  </div>
                  {result.error ? (
                    <p className="text-xs text-red-600 mt-1 font-body">
                      {result.error}
                    </p>
                  ) : (
                    <div className="flex items-center gap-3 mt-1 text-xs font-body text-gray-500">
                      <span>
                        <span className="material-symbols-outlined text-[12px] align-middle mr-0.5">
                          timer
                        </span>
                        {(result.latencyMs / 1000).toFixed(1)}s
                      </span>
                      <span>
                        <span className="material-symbols-outlined text-[12px] align-middle mr-0.5">
                          payments
                        </span>
                        ${result.costUsd.toFixed(4)}
                      </span>
                      <span>
                        {result.inputTokens.toLocaleString()} in /{" "}
                        {result.outputTokens.toLocaleString()} out
                      </span>
                      {result.citations && result.citations.length > 0 && (
                        <span className="text-green-700 font-medium">
                          <span className="material-symbols-outlined text-[12px] align-middle mr-0.5">
                            link
                          </span>
                          {result.citations.length} citation
                          {result.citations.length !== 1 ? "s" : ""}
                        </span>
                      )}
                      {countUrlsInContent(result.content) > 0 && (
                        <span className="text-blue-600">
                          {countUrlsInContent(result.content)} URL
                          {countUrlsInContent(result.content) !== 1
                            ? "s"
                            : ""}{" "}
                          in JSON
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Expandable Sections */}
                {!result.error && (
                  <div className="divide-y divide-gray-50">
                    {/* Citations */}
                    {result.citations && result.citations.length > 0 && (
                      <div>
                        <button
                          onClick={() =>
                            toggleSection(result.model, "citations")
                          }
                          className="w-full px-4 py-2 flex items-center gap-2 text-xs font-body text-gray-600 hover:bg-cream/30 transition-colors"
                        >
                          <span className="material-symbols-outlined text-[14px]">
                            {isSectionExpanded(result.model, "citations")
                              ? "expand_more"
                              : "chevron_right"}
                          </span>
                          Citations ({result.citations.length})
                        </button>
                        {isSectionExpanded(result.model, "citations") && (
                          <div className="px-4 pb-3">
                            <ol className="list-decimal list-inside space-y-1">
                              {result.citations.map((url, i) => (
                                <li
                                  key={i}
                                  className="text-xs font-mono text-blue-600 truncate"
                                >
                                  <a
                                    href={url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="hover:underline"
                                  >
                                    {url}
                                  </a>
                                </li>
                              ))}
                            </ol>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Search Results */}
                    {result.searchResults &&
                      result.searchResults.length > 0 && (
                        <div>
                          <button
                            onClick={() =>
                              toggleSection(result.model, "searchResults")
                            }
                            className="w-full px-4 py-2 flex items-center gap-2 text-xs font-body text-gray-600 hover:bg-cream/30 transition-colors"
                          >
                            <span className="material-symbols-outlined text-[14px]">
                              {isSectionExpanded(
                                result.model,
                                "searchResults",
                              )
                                ? "expand_more"
                                : "chevron_right"}
                            </span>
                            Search Results ({result.searchResults.length})
                          </button>
                          {isSectionExpanded(
                            result.model,
                            "searchResults",
                          ) && (
                            <div className="px-4 pb-3 space-y-2">
                              {result.searchResults.map((sr, i) => (
                                <div
                                  key={i}
                                  className="text-xs font-body"
                                >
                                  <a
                                    href={sr.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-blue-600 hover:underline font-medium"
                                  >
                                    {sr.title || sr.url}
                                  </a>
                                  {sr.snippet && (
                                    <p className="text-gray-500 mt-0.5">
                                      {sr.snippet}
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                    {/* Raw Output */}
                    <div>
                      <button
                        onClick={() =>
                          toggleSection(result.model, "raw")
                        }
                        className="w-full px-4 py-2 flex items-center gap-2 text-xs font-body text-gray-600 hover:bg-cream/30 transition-colors"
                      >
                        <span className="material-symbols-outlined text-[14px]">
                          {isSectionExpanded(result.model, "raw")
                            ? "expand_more"
                            : "chevron_right"}
                        </span>
                        Raw Output (
                        {result.content.length.toLocaleString()} chars)
                      </button>
                      {isSectionExpanded(result.model, "raw") && (
                        <div className="px-4 pb-3">
                          <pre className="text-xs font-mono bg-gray-50 p-3 overflow-auto max-h-96 whitespace-pre-wrap break-words">
                            {formatJson(result.content)}
                          </pre>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Synthesis Table */}
          <div className="bg-white border border-gray-100 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-gray-50">
              <h2 className="font-display font-semibold text-primary text-sm">
                Comparison
              </h2>
            </div>
            <table className="w-full text-xs font-body">
              <thead>
                <tr className="border-b border-gray-100 bg-cream/50">
                  <th className="px-4 py-2.5 text-left font-medium text-gray-600">
                    Model
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium text-gray-600">
                    Latency
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium text-gray-600">
                    Cost
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium text-gray-600">
                    Tokens (in/out)
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium text-gray-600">
                    Citations
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium text-gray-600">
                    URLs in JSON
                  </th>
                  <th className="px-4 py-2.5 text-center font-medium text-gray-600">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {results.map((result) => (
                  <tr
                    key={result.model}
                    className="border-b border-gray-50 hover:bg-cream/30 transition-colors"
                  >
                    <td className="px-4 py-2.5 font-medium text-gray-800">
                      {result.displayName}
                    </td>
                    <td className="px-4 py-2.5 text-right text-gray-600">
                      {result.error
                        ? "—"
                        : `${(result.latencyMs / 1000).toFixed(1)}s`}
                    </td>
                    <td className="px-4 py-2.5 text-right text-gray-600">
                      {result.error
                        ? "—"
                        : `$${result.costUsd.toFixed(4)}`}
                    </td>
                    <td className="px-4 py-2.5 text-right text-gray-600">
                      {result.error
                        ? "—"
                        : `${result.inputTokens.toLocaleString()} / ${result.outputTokens.toLocaleString()}`}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {result.citations && result.citations.length > 0 ? (
                        <span className="text-green-700 font-medium">
                          {result.citations.length}
                        </span>
                      ) : (
                        <span className="text-gray-300">0</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {result.error ? (
                        "—"
                      ) : countUrlsInContent(result.content) > 0 ? (
                        <span className="text-blue-600">
                          {countUrlsInContent(result.content)}
                        </span>
                      ) : (
                        <span className="text-gray-300">0</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      {result.error ? (
                        <span className="inline-block px-2 py-0.5 bg-red-100 text-red-700 text-xs">
                          Error
                        </span>
                      ) : (
                        <span className="inline-block px-2 py-0.5 bg-green-100 text-green-800 text-xs">
                          {result.finishReason}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

/** Try to pretty-print JSON, fallback to raw string. Strips markdown code fences. */
function formatJson(content: string): string {
  // Strip markdown code fences (```json ... ```) that some models add in text mode
  let cleaned = content.trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\s*\n?/, "").replace(/\n?```\s*$/, "");
  }
  try {
    return JSON.stringify(JSON.parse(cleaned), null, 2);
  } catch {
    return content;
  }
}
