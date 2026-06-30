import { describe, expect, it } from "vitest";

import {
  buildEmptyHydrationResult,
  hydrateWithTimeoutFallback,
} from "@/lib/category-deep-dive-builder-core";
import type { SeedTrend } from "@/lib/trend-pipeline/providers/citation-image-hydration";

const SEED_TRENDS: SeedTrend[] = [
  {
    trend_name: "Example Trend",
    summary: "Example summary",
    evidence: [
      {
        source: "Example Source",
        url: "https://example.com/article",
        date: "2026-04-10T00:00:00.000Z",
        finding: "Example finding",
      },
    ],
  },
];

describe("category-deep-dive-builder-core hydration helpers", () => {
  it("returns an empty deterministic hydration result when the hydrate function throws", async () => {
    await expect(
      hydrateWithTimeoutFallback({
        seedTrends: SEED_TRENDS,
        timeoutMs: 5,
        hydrate: async () => {
          throw new Error("boom");
        },
      })
    ).resolves.toEqual(buildEmptyHydrationResult(SEED_TRENDS));
  });

  it("returns an empty deterministic hydration result when the hydrate function times out", async () => {
    await expect(
      hydrateWithTimeoutFallback({
        seedTrends: SEED_TRENDS,
        timeoutMs: 5,
        hydrate: async () => new Promise(() => {}),
      })
    ).resolves.toEqual(buildEmptyHydrationResult(SEED_TRENDS));
  });
});
