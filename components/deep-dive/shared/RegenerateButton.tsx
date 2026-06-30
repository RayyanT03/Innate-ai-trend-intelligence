"use client";

import { useState } from "react";
import MaterialIcon from "@/components/shared/MaterialIcon";
import GenerationProgress from "./GenerationProgress";
import useVersionManagement from "./useVersionManagement";

interface RegenerateButtonProps {
  category: string;
  slug: string;
  trendName: string;
  generateEndpoint?: string;
  generateBody?: Record<string, string>;
}

export default function RegenerateButton({
  category,
  slug,
  trendName,
  generateEndpoint,
  generateBody,
}: RegenerateButtonProps) {
  const {
    versions,
    active,
    loading,
    restoring,
    busy,
    error,
    handleRegenerate,
    handleRestore,
    handleDelete,
    handleVersionSwitch,
  } = useVersionManagement(category, slug, {
    generateEndpoint,
    generateBody,
    trendName,
  });

  const [showPromptPanel, setShowPromptPanel] = useState(false);
  const [promptText, setPromptText] = useState("");
  const [loadingPrompt, setLoadingPrompt] = useState(false);
  const [promptError, setPromptError] = useState<string | null>(null);

  async function loadPrompt() {
    const params = new URLSearchParams(
      generateBody ?? { category, slug, trendName }
    );

    setLoadingPrompt(true);
    setPromptError(null);
    try {
      const res = await fetch(`${generateEndpoint || "/api/deep-dive/generate"}?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to load prompt");
      }
      setPromptText(data.prompt || "");
    } catch (error) {
      setPromptError(
        error instanceof Error ? error.message : "Failed to load prompt"
      );
    } finally {
      setLoadingPrompt(false);
    }
  }

  async function openPromptPanel() {
    setShowPromptPanel(true);
    await loadPrompt();
  }

  if (loading) {
    return (
      <div className="flex items-center gap-3 justify-end">
        <GenerationProgress />
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3">
        <button
          onClick={handleRestore}
          disabled={busy || active === "seed"}
          className="flex items-center gap-1.5 text-gray-400 hover:text-primary transition-colors text-[9px] sm:text-[10px] uppercase font-bold tracking-widest disabled:opacity-50 whitespace-nowrap"
          title="Restore original seed data"
        >
          <MaterialIcon
            name="history"
            className={`text-lg ${restoring ? "animate-spin" : ""}`}
          />
          {restoring ? "Restoring..." : "Restore Original"}
        </button>

        {versions.length > 0 && (
          <>
            <span className="hidden sm:inline text-gray-300">|</span>
            <div className="flex items-center gap-1.5">
              <MaterialIcon name="layers" className="text-lg text-gray-400" />
              <select
                value={active}
                onChange={(e) => handleVersionSwitch(e.target.value)}
                disabled={busy}
                className="bg-transparent text-[9px] sm:text-[10px] uppercase font-bold tracking-widest text-gray-400 hover:text-primary cursor-pointer disabled:opacity-50 border-none outline-none appearance-none pr-4 bg-[url('data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2210%22%20height%3D%225%22%3E%3Cpath%20d%3D%22M0%200l5%205%205-5z%22%20fill%3D%22%239ca3af%22%2F%3E%3C%2Fsvg%3E')] bg-[position:right_center] bg-no-repeat"
              >
                <option value="seed">Seed (Original)</option>
                {versions.map((v) => (
                  <option key={v.version} value={v.version}>
                    {v.version.toUpperCase()} — {new Date(v.generatedAt).toLocaleDateString()}
                  </option>
                ))}
              </select>
              {active !== "seed" && (
                <button
                  onClick={handleDelete}
                  disabled={busy}
                  className="text-gray-400 hover:text-red-500 transition-colors disabled:opacity-50"
                  title={`Delete ${active}`}
                  data-testid="delete-version"
                >
                  <MaterialIcon name="delete" className="text-lg" />
                </button>
              )}
            </div>
          </>
        )}

        <span className="hidden sm:inline text-gray-300">|</span>
        <button
          onClick={() => {
            if (showPromptPanel) {
              setShowPromptPanel(false);
              return;
            }
            void openPromptPanel();
          }}
          disabled={busy}
          className="flex items-center gap-1.5 text-gray-400 hover:text-primary transition-colors text-[9px] sm:text-[10px] uppercase font-bold tracking-widest disabled:opacity-50 whitespace-nowrap"
          title={`Regenerate deep dive for ${trendName}`}
        >
          <MaterialIcon
            name="refresh"
            className={`text-lg ${loading ? "animate-spin" : ""}`}
          />
          Regenerate
        </button>

        {error && (
          <span className="text-red-500 text-[10px]">{error}</span>
        )}
      </div>

      {/* Prompt customization panel */}
      {showPromptPanel && (
        <div
          className="fixed top-24 left-4 right-4 sm:left-auto sm:right-8 sm:w-96 max-h-[calc(100vh-7rem)] overflow-y-auto bg-white shadow-lg border border-gray-200 p-4 z-[60]"
          data-testid="deep-dive-regenerate-panel"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <MaterialIcon name="auto_awesome" className="text-lg text-primary/60" />
              <span className="text-[10px] uppercase tracking-widest font-bold text-primary/60">
                Regenerate Full Deep Dive
              </span>
            </div>
            <button
              onClick={() => setShowPromptPanel(false)}
              className="text-gray-400 hover:text-primary transition-colors"
            >
              <MaterialIcon name="close" className="text-lg" />
            </button>
          </div>

          {loadingPrompt ? (
            <div className="text-xs text-gray-400 py-4">Loading prompt...</div>
          ) : (
            <textarea
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder="Editable regeneration prompt"
              rows={10}
              className="w-full bg-gray-50 border border-gray-200 focus:border-primary/30 focus:outline-none px-3 py-2 text-sm text-gray-700 leading-relaxed resize-y placeholder:text-gray-400 placeholder:text-xs mb-3 font-mono"
            />
          )}
          {promptError && (
            <div className="text-xs text-red-500 mb-3">{promptError}</div>
          )}

          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                handleRegenerate(promptText.trim() || undefined);
                setShowPromptPanel(false);
              }}
              disabled={loadingPrompt || !!promptError}
              className="flex items-center gap-1.5 bg-primary text-white px-4 py-1.5 text-[10px] uppercase tracking-widest font-bold hover:bg-primary/90 transition-colors"
              data-testid="deep-dive-regenerate-generate"
            >
              <MaterialIcon name="auto_awesome" className="text-sm" />
              Generate
            </button>
            <button
              onClick={() => {
                handleRegenerate();
                setShowPromptPanel(false);
              }}
              className="text-[10px] uppercase tracking-widest font-bold text-gray-400 hover:text-primary transition-colors"
              data-testid="deep-dive-regenerate-quick"
            >
              Quick Regenerate
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
