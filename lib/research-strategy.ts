import "server-only";

import type { TrendGenerationPolicy } from "@/lib/trend-policies";

export type GroundedResearchStrategyName =
  | "default-grounded"
  | "weighted-critic-rerank";

export interface GroundedResearchStrategy {
  name: GroundedResearchStrategyName;
  articleSelectionLimit: number;
  initialEvidencePerTrend: number;
  finalEvidencePerTrend: number;
  searchExpansionLimitMultiplier: number;
}

interface ResolveGroundedResearchStrategyOptions {
  model: string;
  promptVariant?: "baseline" | "cross-source" | "seasonal-signal" | "strict-grounding";
  policy: TrendGenerationPolicy;
}

function getEffectiveArticleSelectionLimit(model: string, currentLimit: number): number {
  if (!/^gpt-5/i.test(model)) {
    return currentLimit;
  }

  return Math.min(Math.max(currentLimit, Math.round(currentLimit * 1.17)), 420);
}

export function resolveGroundedResearchStrategy(
  options: ResolveGroundedResearchStrategyOptions
): GroundedResearchStrategy {
  const { model, policy } = options;
  const isGpt5Family = /^gpt-5/i.test(model);

  if (!isGpt5Family) {
    return {
      name: "default-grounded",
      articleSelectionLimit: policy.articleSelectionLimit,
      initialEvidencePerTrend: policy.initialEvidencePerTrend,
      finalEvidencePerTrend: policy.finalEvidencePerTrend,
      searchExpansionLimitMultiplier: 1,
    };
  }

  return {
    name: "weighted-critic-rerank",
    articleSelectionLimit: getEffectiveArticleSelectionLimit(
      model,
      policy.articleSelectionLimit
    ),
    initialEvidencePerTrend: Math.max(policy.initialEvidencePerTrend, 6),
    finalEvidencePerTrend: Math.max(policy.finalEvidencePerTrend, 5),
    searchExpansionLimitMultiplier: 2,
  };
}
