import type {
  TrendPipelineProvider,
  TrendPipelineProviderName,
} from "@/lib/trend-pipeline/types";
import { runtimeCurrentBrainProvider } from "@/lib/trend-pipeline/providers/runtime-current-brain";
import { claudeCodeSdkProvider } from "@/lib/trend-pipeline/providers/claude-code-sdk";

const PROVIDERS: Record<TrendPipelineProviderName, TrendPipelineProvider> = {
  "runtime-current-brain": runtimeCurrentBrainProvider,
  "claude-code-sdk": claudeCodeSdkProvider,
};

export const DEFAULT_TREND_PIPELINE_PROVIDER: TrendPipelineProviderName =
  "runtime-current-brain";

export function resolveTrendPipelineProviderName(
  requested?: string | null
): TrendPipelineProviderName {
  const candidate =
    requested ||
    process.env.TREND_PIPELINE_PROVIDER ||
    DEFAULT_TREND_PIPELINE_PROVIDER;

  if (candidate in PROVIDERS) {
    return candidate as TrendPipelineProviderName;
  }

  throw new Error(
    `Unknown trend pipeline provider "${candidate}". Expected one of: ${Object.keys(PROVIDERS).join(", ")}`
  );
}

export function getTrendPipelineProvider(
  requested?: string | null
): TrendPipelineProvider {
  return PROVIDERS[resolveTrendPipelineProviderName(requested)];
}
