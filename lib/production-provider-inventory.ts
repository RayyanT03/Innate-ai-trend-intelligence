export type ProductionProviderName =
  | "anthropic"
  | "openai"
  | "perplexity"
  | "google";

export type ProductionProviderScope =
  | "client-facing-production"
  | "server-background-production"
  | "admin-production"
  | "research-tooling"
  | "script-or-test"
  | "optional-production-provider";

export type ProductionProviderMigrationStatus =
  | "anthropic-native"
  | "non-anthropic-active"
  | "non-anthropic-optional"
  | "non-anthropic-admin-or-research";

export interface ProductionProviderUsage {
  id: string;
  provider: ProductionProviderName;
  label: string;
  envKeys: readonly string[];
  packageNames: readonly string[];
  scopes: readonly ProductionProviderScope[];
  defaultActive: boolean;
  productionCritical: boolean;
  migrationStatus: ProductionProviderMigrationStatus;
  callSites: readonly string[];
  notes: string;
  migrationAction?: string;
}

export interface ProductionProviderUsageStatus
  extends ProductionProviderUsage {
  presentEnvKeys: string[];
  missingEnvKeys: string[];
  envSatisfied: boolean;
}

export interface ProductionProviderInventorySummary {
  usages: ProductionProviderUsageStatus[];
  activeNonAnthropicProductionIds: string[];
  adminOrResearchNonAnthropicIds: string[];
  anthropicProductionIds: string[];
  missingActiveProductionEnvKeys: string[];
}

type ProductionProviderEnv = Record<string, string | undefined>;

const ACTIVE_PRODUCTION_SCOPES = new Set<ProductionProviderScope>([
  "client-facing-production",
  "server-background-production",
]);

const ADMIN_OR_RESEARCH_SCOPES = new Set<ProductionProviderScope>([
  "admin-production",
  "research-tooling",
  "script-or-test",
]);

export const PRODUCTION_PROVIDER_USAGES = [
  {
    id: "anthropic-incremental-refresh",
    provider: "anthropic",
    label: "Anthropic incremental refresh",
    envKeys: ["ANTHROPIC_API_KEY"],
    packageNames: ["@anthropic-ai/sdk"],
    scopes: ["client-facing-production", "server-background-production"],
    defaultActive: true,
    productionCritical: true,
    migrationStatus: "anthropic-native",
    callSites: [
      "lib/incremental-refresh.ts",
      "app/api/home/generate-section/route.ts",
      "app/api/beauty/generate-section/route.ts",
      "app/api/home/generate-themes/route.ts",
      "app/api/beauty/generate-themes/route.ts",
    ],
    notes:
      "Home/Beauty incremental refresh and theme refresh paths stream Claude responses and maintain card-pool workflows.",
  },
  {
    id: "anthropic-agent-sdk-generation",
    provider: "anthropic",
    label: "Claude Agent SDK hub generation",
    envKeys: ["ANTHROPIC_API_KEY"],
    packageNames: ["@anthropic-ai/claude-agent-sdk", "@anthropic-ai/sdk"],
    scopes: ["client-facing-production", "server-background-production"],
    defaultActive: true,
    productionCritical: true,
    migrationStatus: "anthropic-native",
    callSites: [
      "lib/trend-pipeline/providers/claude-code-sdk.ts",
      "lib/trend-pipeline/providers/claude-agent-sdk-home-categories.ts",
      "lib/trend-pipeline/providers/claude-agent-sdk-beauty-categories.ts",
      "lib/trend-pipeline/providers/shared-agent-sdk-hub.ts",
      "app/api/home/generate-section/route.ts",
      "app/api/beauty/generate-section/route.ts",
    ],
    notes:
      "Category Agent SDK sections default to Claude models. OAuth-only mode may omit ANTHROPIC_API_KEY, but API-key mode is the production-readiness default.",
  },
  {
    id: "anthropic-image-quality-verifier",
    provider: "anthropic",
    label: "Anthropic image quality verifier",
    envKeys: ["ANTHROPIC_API_KEY", "IMAGE_QUALITY_VERIFIER_ENABLED"],
    packageNames: ["@anthropic-ai/sdk"],
    scopes: ["optional-production-provider"],
    defaultActive: false,
    productionCritical: true,
    migrationStatus: "anthropic-native",
    callSites: [
      "lib/image-quality-verifier.ts",
      "lib/image-quality-integration.ts",
      "lib/image-sourcing.ts",
    ],
    notes:
      "Image quality gating is Anthropic-backed and should be explicitly enabled when production image verification is expected.",
  },
  {
    id: "anthropic-structured-json-generation",
    provider: "anthropic",
    label: "Anthropic structured JSON generation",
    envKeys: ["ANTHROPIC_API_KEY"],
    packageNames: ["@anthropic-ai/sdk"],
    scopes: ["client-facing-production", "server-background-production"],
    defaultActive: true,
    productionCritical: true,
    migrationStatus: "anthropic-native",
    callSites: [
      "lib/openai.ts",
      "data/prompts/home-overview.json",
      "data/prompts/beauty-overview.json",
      "data/prompts/home.json",
      "data/prompts/beauty.json",
      "app/api/home/generate/route.ts",
      "app/api/home/generate-section/route.ts",
      "app/api/beauty/generate-section/route.ts",
      "app/api/deep-dive/generate/route.ts",
      "app/api/deep-dive/generate-section/route.ts",
      "lib/grounded-hub-generation.ts",
      "lib/grounded-deep-dive-generation.ts",
      "lib/deep-dive-runtime-generation.ts",
      "lib/beauty-deep-dive-builder.ts",
      "lib/category-deep-dive-support.ts",
    ],
    notes:
      "Default structured JSON generation now routes to Claude models. Non-Claude model overrides remain possible only as explicit optional fallbacks.",
  },
  {
    id: "anthropic-supplemental-evidence",
    provider: "anthropic",
    label: "Anthropic supplemental evidence search",
    envKeys: ["ANTHROPIC_API_KEY"],
    packageNames: ["@anthropic-ai/sdk"],
    scopes: ["client-facing-production", "server-background-production"],
    defaultActive: true,
    productionCritical: true,
    migrationStatus: "anthropic-native",
    callSites: [
      "lib/source-verification.ts",
      "lib/supplemental-evidence.ts",
    ],
    notes:
      "Source verification supplemental URL discovery now defaults to Anthropic web_search when ANTHROPIC_API_KEY is present.",
  },
  {
    id: "openai-structured-json-generation",
    provider: "openai",
    label: "OpenAI structured JSON generation",
    envKeys: ["OPENAI_API_KEY"],
    packageNames: ["openai"],
    scopes: ["optional-production-provider", "admin-production"],
    defaultActive: false,
    productionCritical: false,
    migrationStatus: "non-anthropic-optional",
    callSites: [
      "lib/openai.ts",
      "data/prompts/home-overview.json",
      "data/prompts/beauty-overview.json",
      "data/prompts/home.json",
      "data/prompts/beauty.json",
      "app/api/home/generate/route.ts",
      "app/api/home/generate-section/route.ts",
      "app/api/beauty/generate-section/route.ts",
      "app/api/deep-dive/generate/route.ts",
      "app/api/deep-dive/generate-section/route.ts",
      "lib/grounded-hub-generation.ts",
      "lib/grounded-deep-dive-generation.ts",
      "lib/deep-dive-runtime-generation.ts",
      "lib/beauty-deep-dive-builder.ts",
      "lib/category-deep-dive-support.ts",
    ],
    notes:
      "generateStructuredJSON can still route explicit non-Claude model overrides to OpenAI, but production defaults now use Claude models.",
    migrationAction:
      "Remove OpenAI model override/admin choices once the client confirms an Anthropic-only policy.",
  },
  {
    id: "openai-supplemental-evidence",
    provider: "openai",
    label: "OpenAI supplemental evidence search",
    envKeys: ["OPENAI_API_KEY"],
    packageNames: ["openai"],
    scopes: ["optional-production-provider", "admin-production"],
    defaultActive: false,
    productionCritical: false,
    migrationStatus: "non-anthropic-optional",
    callSites: [
      "lib/source-verification.ts",
      "lib/supplemental-evidence.ts",
    ],
    notes:
      "Supplemental evidence can still call OpenAI when SUPPLEMENTAL_SEARCH_PROVIDER=openai, but the default provider is Anthropic when ANTHROPIC_API_KEY is present.",
    migrationAction:
      "Remove the explicit OpenAI supplemental provider option once the client confirms an Anthropic-only policy.",
  },
  {
    id: "perplexity-image-sourcing",
    provider: "perplexity",
    label: "Perplexity image sourcing",
    envKeys: ["PERPLEXITY_API_KEY"],
    packageNames: [],
    scopes: ["client-facing-production", "server-background-production"],
    defaultActive: true,
    productionCritical: true,
    migrationStatus: "non-anthropic-active",
    callSites: [
      "lib/image-providers/perplexity.ts",
      "lib/image-sourcing.ts",
      "app/api/home/generate/route.ts",
      "app/api/home/generate-section/route.ts",
      "app/api/beauty/generate-section/route.ts",
      "app/api/deep-dive/generate/route.ts",
      "app/api/deep-dive/generate-section/route.ts",
      "lib/trend-pipeline/providers/shared-agent-sdk-hub.ts",
    ],
    notes:
      "sourceImagesForTrends and sourceImagesForDeepDive explicitly request the Perplexity provider for real image and citation hydration.",
    migrationAction:
      "Migrate image discovery/hydration to Anthropic or a durable first-party image evidence store, then rerun image provenance and deep-dive regeneration tests.",
  },
  {
    id: "perplexity-source-verification",
    provider: "perplexity",
    label: "Perplexity source verification",
    envKeys: ["PERPLEXITY_API_KEY"],
    packageNames: [],
    scopes: ["client-facing-production", "server-background-production"],
    defaultActive: true,
    productionCritical: true,
    migrationStatus: "non-anthropic-active",
    callSites: [
      "lib/source-verification.ts",
      "app/api/home/generate-section/route.ts",
      "app/api/beauty/generate-section/route.ts",
    ],
    notes:
      "verifySourcesForSection uses Perplexity for approved-source URL discovery before HEAD validation.",
    migrationAction:
      "Replace URL discovery with Anthropic web search or the evidence DB before treating PERPLEXITY_API_KEY as removable.",
  },
  {
    id: "google-gemini-image-provider",
    provider: "google",
    label: "Google Gemini image/search provider",
    envKeys: ["GEMINI_API_KEY"],
    packageNames: ["@google/generative-ai"],
    scopes: ["optional-production-provider", "admin-production"],
    defaultActive: false,
    productionCritical: false,
    migrationStatus: "non-anthropic-optional",
    callSites: [
      "lib/image-providers/gemini.ts",
      "app/api/admin/api-test/route.ts",
      "lib/llm-test/providers/google.ts",
    ],
    notes:
      "Gemini is available only when explicitly selected as an image/search or admin test provider; it is not the default Home/Beauty/deep-dive generation path.",
    migrationAction:
      "Keep disabled unless there is a documented production use case, or remove after admin/research tooling is retired.",
  },
  {
    id: "admin-llm-test-openai",
    provider: "openai",
    label: "Admin OpenAI LLM test provider",
    envKeys: ["OPENAI_API_KEY"],
    packageNames: ["openai"],
    scopes: ["admin-production", "research-tooling"],
    defaultActive: false,
    productionCritical: false,
    migrationStatus: "non-anthropic-admin-or-research",
    callSites: [
      "app/api/admin/llm-tests/route.ts",
      "app/api/admin/llm-tests/playground/route.ts",
      "lib/llm-test/providers/openai.ts",
      "lib/llm-test/providers/openai-responses.ts",
    ],
    notes:
      "Admin-only LLM evaluation tooling can call OpenAI when an admin selects those providers.",
    migrationAction:
      "Remove or disable OpenAI choices in the admin LLM playground when production policy becomes Anthropic-only.",
  },
  {
    id: "admin-llm-test-perplexity",
    provider: "perplexity",
    label: "Admin Perplexity LLM test provider",
    envKeys: ["PERPLEXITY_API_KEY"],
    packageNames: ["openai"],
    scopes: ["admin-production", "research-tooling"],
    defaultActive: false,
    productionCritical: false,
    migrationStatus: "non-anthropic-admin-or-research",
    callSites: [
      "app/api/admin/llm-tests/route.ts",
      "app/api/admin/llm-tests/playground/route.ts",
      "lib/llm-test/providers/perplexity.ts",
    ],
    notes:
      "Admin-only LLM evaluation tooling can call Perplexity through an OpenAI-compatible client.",
    migrationAction:
      "Remove or disable Perplexity choices in the admin LLM playground when production policy becomes Anthropic-only.",
  },
  {
    id: "admin-llm-test-google",
    provider: "google",
    label: "Admin Google LLM test provider",
    envKeys: ["GEMINI_API_KEY"],
    packageNames: ["@google/generative-ai"],
    scopes: ["admin-production", "research-tooling"],
    defaultActive: false,
    productionCritical: false,
    migrationStatus: "non-anthropic-admin-or-research",
    callSites: [
      "app/api/admin/llm-tests/route.ts",
      "app/api/admin/llm-tests/playground/route.ts",
      "lib/llm-test/providers/google.ts",
    ],
    notes:
      "Admin-only LLM evaluation tooling can call Google Gemini when an admin selects it.",
    migrationAction:
      "Remove or disable Gemini choices in the admin LLM playground when production policy becomes Anthropic-only.",
  },
] as const satisfies readonly ProductionProviderUsage[];

function hasEnvValue(env: ProductionProviderEnv, key: string): boolean {
  return typeof env[key] === "string" && env[key]!.trim().length > 0;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

function hasAnyScope(
  usage: ProductionProviderUsage,
  scopes: ReadonlySet<ProductionProviderScope>
): boolean {
  return usage.scopes.some((scope) => scopes.has(scope));
}

export function isActiveProductionProviderUsage(
  usage: ProductionProviderUsage
): boolean {
  return usage.defaultActive && hasAnyScope(usage, ACTIVE_PRODUCTION_SCOPES);
}

export function isNonAnthropicProviderUsage(
  usage: ProductionProviderUsage
): boolean {
  return usage.provider !== "anthropic";
}

export function getActiveNonAnthropicProductionUsages(): ProductionProviderUsage[] {
  return PRODUCTION_PROVIDER_USAGES.filter(
    (usage) =>
      isNonAnthropicProviderUsage(usage) &&
      isActiveProductionProviderUsage(usage)
  );
}

export function summarizeProductionProviderInventory(
  env: ProductionProviderEnv = process.env
): ProductionProviderInventorySummary {
  const usages = PRODUCTION_PROVIDER_USAGES.map((usage) => {
    const presentEnvKeys = usage.envKeys.filter((key) => hasEnvValue(env, key));
    const missingEnvKeys = usage.envKeys.filter((key) => !hasEnvValue(env, key));
    const envSatisfied = missingEnvKeys.length === 0;

    return {
      ...usage,
      presentEnvKeys,
      missingEnvKeys,
      envSatisfied,
    };
  });

  const activeNonAnthropicProduction = usages.filter(
    (usage) =>
      isNonAnthropicProviderUsage(usage) &&
      isActiveProductionProviderUsage(usage)
  );
  const adminOrResearchNonAnthropic = usages.filter(
    (usage) =>
      isNonAnthropicProviderUsage(usage) &&
      !isActiveProductionProviderUsage(usage) &&
      hasAnyScope(usage, ADMIN_OR_RESEARCH_SCOPES) &&
      usage.migrationStatus === "non-anthropic-admin-or-research"
  );
  const anthropicProduction = usages.filter(
    (usage) =>
      usage.provider === "anthropic" && isActiveProductionProviderUsage(usage)
  );

  return {
    usages,
    activeNonAnthropicProductionIds: activeNonAnthropicProduction.map(
      (usage) => usage.id
    ),
    adminOrResearchNonAnthropicIds: adminOrResearchNonAnthropic.map(
      (usage) => usage.id
    ),
    anthropicProductionIds: anthropicProduction.map((usage) => usage.id),
    missingActiveProductionEnvKeys: unique(
      usages
        .filter((usage) => isActiveProductionProviderUsage(usage))
        .flatMap((usage) => usage.missingEnvKeys)
    ),
  };
}
