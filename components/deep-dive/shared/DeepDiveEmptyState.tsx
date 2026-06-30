"use client";

import { useState } from "react";
import MaterialIcon from "@/components/shared/MaterialIcon";
import GenerationProgress from "./GenerationProgress";

interface DeepDiveEmptyStateProps {
  trendName: string;
  category: string;
  slug: string;
  status?: "absent" | "pending" | "failed";
  statusMessage?: string | null;
}

export default function DeepDiveEmptyState({
  trendName,
  category,
  slug,
  status = "absent",
  statusMessage = null,
}: DeepDiveEmptyStateProps) {
  const backHref = category === "beauty" ? "/beauty" : "/home";
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleGenerate() {
    setGenerating(true);
    setError(null);

    try {
      const response = await fetch("/api/deep-dive/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, slug, trendName }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || `Generation failed (${response.status})`);
      }

      // Reload so the page can render either the pending or ready state.
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Generation failed");
      setGenerating(false);
    }
  }

  const showPending = status === "pending";
  const showFailed = status === "failed";

  return (
    <div
      data-theme="deep-dive-home"
      className="bg-cream min-h-screen flex flex-col"
    >
      {/* Header */}
      <header className="border-b border-primary/10 bg-cream">
        <div className="max-w-[1400px] mx-auto px-8 py-6 flex items-center justify-between">
          <a href={backHref} className="flex items-center gap-2 text-primary/60 hover:text-primary transition-colors text-[10px] uppercase font-bold tracking-widest">
            <MaterialIcon name="arrow_back" className="text-lg" />
            Back to Dashboard
          </a>
        </div>
      </header>

      {/* Empty State */}
      <div className="flex-1 flex items-center justify-center px-8">
        <div className="max-w-lg text-center">
          {/* Decorative icon */}
          <div className="mb-8 inline-flex items-center justify-center w-20 h-20 rounded-full bg-primary/5">
            <MaterialIcon
              name="insights"
              className="text-4xl text-primary/30"
            />
          </div>

          {/* Title */}
          <h1 className="font-display text-4xl text-primary mb-4">
            {trendName}
          </h1>

          {/* Description */}
          <p className="text-sm text-gray-500 leading-relaxed mb-8 max-w-md mx-auto">
            {showPending
              ? "This deep dive is currently being generated in the background. Please check back in a few minutes."
              : showFailed
                ? "A previous deep-dive generation attempt failed. You can retry generation below."
                : "A comprehensive deep-dive analysis hasn&apos;t been generated for this trend yet. Generate one to see proof points, market dynamics, colour palettes, fragrance trends, and strategic recommendations."}
          </p>

          {statusMessage && (
            <p className="text-xs text-gray-400 uppercase tracking-widest font-bold mb-6">
              {statusMessage}
            </p>
          )}

          {/* Generate button or progress */}
          {generating ? (
            <div className="flex flex-col items-center gap-4">
              <GenerationProgress />
              <p className="text-[10px] uppercase tracking-widest text-gray-400 font-bold">
                This may take 30-60 seconds
              </p>
            </div>
          ) : showPending ? (
            <div className="flex flex-col items-center gap-4">
              <GenerationProgress />
              <button
                onClick={() => window.location.reload()}
                className="text-[10px] uppercase tracking-widest font-bold text-primary hover:text-primary/70"
              >
                Refresh Status
              </button>
            </div>
          ) : (
            <button
              onClick={handleGenerate}
              className="inline-flex items-center gap-2 bg-primary text-white px-8 py-3 text-[11px] uppercase font-bold tracking-widest hover:bg-primary/90 transition-colors"
              data-testid="generate-deep-dive"
            >
              <MaterialIcon name="auto_awesome" className="text-lg" />
              Generate Deep Dive
            </button>
          )}

          {/* Error state */}
          {error && (
            <div className="mt-6 text-sm text-red-600 bg-red-50 border border-red-100 px-4 py-3 rounded">
              <p className="font-medium mb-1">Generation failed</p>
              <p className="text-xs text-red-500">{error}</p>
              <button
                onClick={handleGenerate}
                className="mt-2 text-[10px] uppercase tracking-widest font-bold text-red-600 hover:text-red-800"
              >
                Try Again
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
