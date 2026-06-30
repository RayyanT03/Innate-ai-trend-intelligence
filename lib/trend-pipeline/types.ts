import type {
  GroundedHubGenerationOptions,
  GroundedHubGenerationResult,
} from "@/lib/grounded-hub-generation";
import type {
  GroundedDeepDiveSectionOptions,
  GroundedDeepDiveSectionResult,
} from "@/lib/grounded-deep-dive-generation";
import type {
  RuntimeDeepDiveGenerationRequest,
  RuntimeDeepDiveGenerationResult,
} from "@/lib/deep-dive-runtime-generation";

export type TrendPipelineProviderName =
  | "runtime-current-brain"
  | "claude-code-sdk";

export type TrendPipelineArtifactKind =
  | "hub-section-generation"
  | "hub-section-hydration"
  | "deep-dive-section-generation"
  | "deep-dive-generation"
  | "deep-dive-hydration";

export interface TrendPipelineArtifactEnvelope<TPayload = unknown> {
  version: 1;
  provider: TrendPipelineProviderName;
  kind: TrendPipelineArtifactKind;
  category: string;
  entityKey: string;
  generatedAtUtc: string;
  model?: string;
  promptHash?: string;
  metadata?: Record<string, unknown>;
  payload: TPayload;
}

export interface TrendPipelineProvider {
  readonly name: TrendPipelineProviderName;
  generateHubSection(
    request: GroundedHubGenerationOptions
  ): Promise<GroundedHubGenerationResult>;
  generateDeepDiveSection(
    request: GroundedDeepDiveSectionOptions
  ): Promise<GroundedDeepDiveSectionResult>;
  generateDeepDive(
    request: RuntimeDeepDiveGenerationRequest
  ): Promise<RuntimeDeepDiveGenerationResult>;
}
