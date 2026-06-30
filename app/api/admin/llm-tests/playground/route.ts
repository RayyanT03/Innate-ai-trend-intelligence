import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { MODEL_CONFIGS, getModelConfig, calculateCost } from "@/lib/llm-test/cost-calculator";
import { getPromptConfig, renderPrompt } from "@/lib/prompts";
import { getSourceList } from "@/lib/sources";
import { openaiProvider } from "@/lib/llm-test/providers/openai";
import { googleProvider } from "@/lib/llm-test/providers/google";
import { perplexityProvider } from "@/lib/llm-test/providers/perplexity";
import { openaiResponsesProvider } from "@/lib/llm-test/providers/openai-responses";
import { anthropicProvider } from "@/lib/llm-test/providers/anthropic";
import type { LLMProvider, LLMRequest } from "@/lib/llm-test/providers/base";

/**
 * GET /api/admin/llm-tests/playground — Returns defaults for the playground page
 */
export async function GET(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  const promptConfig = await getPromptConfig("home-overview");
  const sourceList = await getSourceList("home");

  const systemPrompt = renderPrompt(promptConfig.systemPrompt, { sourceList });
  const userPrompt = renderPrompt(promptConfig.userPromptTemplate, { sourceList });

  const models = Object.entries(MODEL_CONFIGS).map(([id, config]) => ({
    id,
    displayName: config.displayName,
    provider: config.provider,
    tier: config.tier,
    inputCostPer1M: config.inputCostPer1M,
    outputCostPer1M: config.outputCostPer1M,
    available: isProviderConfigured(config.provider),
  }));

  const configuredProviders = [...new Set(
    Object.values(MODEL_CONFIGS)
      .map((config) => config.provider)
      .filter(isProviderConfigured)
      .map(providerDisplayName)
  )];

  return NextResponse.json({
    models,
    configuredProviders,
    defaultSystemPrompt: systemPrompt,
    defaultUserPrompt: userPrompt,
    sourceList,
  });
}

// Which env key unlocks each provider. Only presence is checked — key
// values never leave the server.
const PROVIDER_ENV_KEYS: Record<string, string> = {
  openai: "OPENAI_API_KEY",
  "openai-responses": "OPENAI_API_KEY",
  google: "GEMINI_API_KEY",
  perplexity: "PERPLEXITY_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
};

function isProviderConfigured(provider: string): boolean {
  const envKey = PROVIDER_ENV_KEYS[provider];
  return Boolean(envKey && process.env[envKey]);
}

function providerDisplayName(provider: string): string {
  if (provider === "openai" || provider === "openai-responses") return "OpenAI";
  if (provider === "google") return "Google Gemini";
  if (provider === "perplexity") return "Perplexity";
  if (provider === "anthropic") return "Anthropic";
  return provider;
}

function getProvider(modelId: string): LLMProvider {
  const config = getModelConfig(modelId);
  const providers: Record<string, LLMProvider> = {
    openai: openaiProvider,
    google: googleProvider,
    perplexity: perplexityProvider,
    "openai-responses": openaiResponsesProvider,
    anthropic: anthropicProvider,
  };
  const provider = providers[config.provider];
  if (!provider) {
    throw new Error(`No provider available for ${config.provider} (model: ${modelId})`);
  }
  return provider;
}

/**
 * POST /api/admin/llm-tests/playground — Execute models in parallel
 */
export async function POST(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  const body = await request.json();
  const {
    systemPrompt,
    userPrompt,
    models,
    temperature = 0.7,
    maxTokens = 8000,
    outputFormat = "json_object",
  } = body as {
    systemPrompt: string;
    userPrompt: string;
    models: string[];
    temperature?: number;
    maxTokens?: number;
    outputFormat?: "json_object" | "structured_outputs";
  };

  if (!systemPrompt || !userPrompt || !models?.length) {
    return NextResponse.json(
      { error: "systemPrompt, userPrompt, and models are required" },
      { status: 400 },
    );
  }

  // Fail fast with a friendly message instead of a mid-run provider throw.
  const unavailable = models.filter((modelId) => {
    try {
      return !isProviderConfigured(getModelConfig(modelId).provider);
    } catch {
      return false; // unknown model ids fall through to the per-model error path
    }
  });
  if (unavailable.length > 0) {
    return NextResponse.json(
      {
        error: `No API key is configured for: ${unavailable.join(", ")}. Add the provider's key to .env.local (e.g. OPENAI_API_KEY, GEMINI_API_KEY) to enable these models.`,
      },
      { status: 400 },
    );
  }

  // Execute all models in parallel
  const results = await Promise.all(
    models.map(async (modelId) => {
      const start = Date.now();
      try {
        const config = getModelConfig(modelId);
        const provider = getProvider(modelId);

        // For -grounded models, inject googleSearch param
        const modelParams: Record<string, unknown> = {};
        if (modelId.endsWith("-grounded")) {
          modelParams.googleSearch = true;
        }

        const llmRequest: LLMRequest = {
          model: config.id,
          systemPrompt,
          userPrompt,
          temperature,
          maxTokens,
          outputFormat,
          modelParams: Object.keys(modelParams).length > 0 ? modelParams : undefined,
        };

        const response = await provider.call(llmRequest);
        const latencyMs = Date.now() - start;
        const costUsd = calculateCost(modelId, response.inputTokens, response.outputTokens);

        return {
          model: modelId,
          displayName: config.displayName,
          content: response.content,
          inputTokens: response.inputTokens,
          outputTokens: response.outputTokens,
          latencyMs,
          costUsd,
          finishReason: response.finishReason,
          citations: response.citations,
          searchResults: response.searchResults,
        };
      } catch (err) {
        return {
          model: modelId,
          displayName: getModelConfig(modelId).displayName,
          content: "",
          inputTokens: 0,
          outputTokens: 0,
          latencyMs: Date.now() - start,
          costUsd: 0,
          finishReason: "error",
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }),
  );

  return NextResponse.json({ results });
}
