import type { TrendPipelineProvider } from "@/lib/trend-pipeline/types";
import { generateGroundedHubSection } from "@/lib/grounded-hub-generation";
import { generateGroundedDeepDiveSection } from "@/lib/grounded-deep-dive-generation";
import { generateRuntimeDeepDive } from "@/lib/deep-dive-runtime-generation";

export const runtimeCurrentBrainProvider: TrendPipelineProvider = {
  name: "runtime-current-brain",
  generateHubSection(request) {
    return generateGroundedHubSection(request);
  },
  generateDeepDiveSection(request) {
    return generateGroundedDeepDiveSection(request);
  },
  generateDeepDive(request) {
    return generateRuntimeDeepDive(request);
  },
};
