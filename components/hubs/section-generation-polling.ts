"use client";

import type { SectionGenerationState } from "@/lib/data";

interface StartSectionGenerationPollingOptions {
  statusEndpoint: string;
  onPending?: (state: SectionGenerationState) => void;
  onReady: (state: SectionGenerationState) => void;
  onFailed: (state: SectionGenerationState) => void;
  onError?: (error: Error) => void;
  intervalMs?: number;
  maxAttempts?: number;
}

export function startSectionGenerationPolling(
  options: StartSectionGenerationPollingOptions
): () => void {
  const intervalMs = options.intervalMs ?? 3000;
  const maxAttempts = options.maxAttempts ?? 200;
  let stopped = false;
  let attempts = 0;

  const poll = async () => {
    if (stopped) {
      return;
    }

    attempts += 1;

    try {
      const response = await fetch(options.statusEndpoint, {
        cache: "no-store",
      });
      const payload = (await response.json()) as {
        generationState?: SectionGenerationState;
      };

      if (!response.ok) {
        throw new Error("Failed to read generation status");
      }

      const state = payload.generationState;
      if (!state) {
        throw new Error("Missing generation state");
      }

      if (state.status === "ready") {
        stopped = true;
        options.onReady(state);
        return;
      }

      if (state.status === "failed") {
        stopped = true;
        options.onFailed(state);
        return;
      }

      options.onPending?.(state);
    } catch (error) {
      if (attempts >= maxAttempts) {
        stopped = true;
        options.onError?.(
          error instanceof Error
            ? error
            : new Error("Generation status polling failed")
        );
        return;
      }
    }

    if (!stopped && attempts < maxAttempts) {
      window.setTimeout(poll, intervalMs);
    }
  };

  void poll();

  return () => {
    stopped = true;
  };
}
