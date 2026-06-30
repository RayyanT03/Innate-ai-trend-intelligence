import { describe, expect, it } from "vitest";

import { resolveGroundedResearchStrategy } from "@/lib/research-strategy";
import type { TrendGenerationPolicy } from "@/lib/trend-policies";

const basePolicy: TrendGenerationPolicy = {
  surface: "hub",
  category: "home-overview",
  sourceCategory: "home",
  sectionKey: "emerging",
  retrievalMode: "scraped",
  lookback: { unit: "month", value: 12 },
  freshnessMaxAgeDays: 45,
  defaultSourceGroups: ["online"],
  minArticleCount: 20,
  minDistinctSources: 6,
  minCitationsPerTrend: 3,
  articleSelectionLimit: 360,
  initialEvidencePerTrend: 4,
  finalEvidencePerTrend: 4,
  autoRefreshOnInsufficient: false,
};

describe("resolveGroundedResearchStrategy", () => {
  it("keeps the default grounded budget for non-GPT-5 models", () => {
    const strategy = resolveGroundedResearchStrategy({
      model: "gpt-4o",
      policy: basePolicy,
    });

    expect(strategy.name).toBe("default-grounded");
    expect(strategy.articleSelectionLimit).toBe(360);
    expect(strategy.initialEvidencePerTrend).toBe(4);
    expect(strategy.finalEvidencePerTrend).toBe(4);
    expect(strategy.searchExpansionLimitMultiplier).toBe(1);
  });

  it("expands the evidence budget for GPT-5 family models", () => {
    const strategy = resolveGroundedResearchStrategy({
      model: "gpt-5.4",
      promptVariant: "strict-grounding",
      policy: basePolicy,
    });

    expect(strategy.name).toBe("weighted-critic-rerank");
    expect(strategy.articleSelectionLimit).toBeGreaterThan(360);
    expect(strategy.initialEvidencePerTrend).toBeGreaterThanOrEqual(6);
    expect(strategy.finalEvidencePerTrend).toBeGreaterThanOrEqual(5);
    expect(strategy.searchExpansionLimitMultiplier).toBe(2);
  });
});
