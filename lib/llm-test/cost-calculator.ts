/**
 * Cost Calculator — Token-to-USD lookup per model
 */

import type { ModelConfig, ProviderName } from "./types";

export const MODEL_CONFIGS: Record<string, ModelConfig> = {
  // Tier 1 — Flagship
  "gpt-4.1": {
    id: "gpt-4.1",
    provider: "openai",
    displayName: "GPT-4.1",
    tier: 1,
    inputCostPer1M: 2.0,
    outputCostPer1M: 8.0,
    maxOutputTokens: 32768,
    supportsStructuredOutputs: true,
  },
  "gpt-4o": {
    id: "gpt-4o",
    provider: "openai",
    displayName: "GPT-4o",
    tier: 1,
    inputCostPer1M: 2.5,
    outputCostPer1M: 10.0,
    maxOutputTokens: 16384,
    supportsStructuredOutputs: true,
  },
  "claude-sonnet-4-20250514": {
    id: "claude-sonnet-4-20250514",
    provider: "anthropic",
    displayName: "Claude Sonnet 4 (legacy)",
    tier: 1,
    inputCostPer1M: 3.0,
    outputCostPer1M: 15.0,
    maxOutputTokens: 16384,
    supportsStructuredOutputs: true,
  },
  "claude-sonnet-4-6": {
    id: "claude-sonnet-4-6",
    provider: "anthropic",
    displayName: "Claude Sonnet 4.6",
    tier: 1,
    inputCostPer1M: 3.0,
    outputCostPer1M: 15.0,
    maxOutputTokens: 64000,
    supportsStructuredOutputs: true,
  },
  "gemini-2.5-pro": {
    id: "gemini-2.5-pro",
    provider: "google",
    displayName: "Gemini 2.5 Pro",
    tier: 1,
    inputCostPer1M: 1.25,
    outputCostPer1M: 10.0,
    maxOutputTokens: 65536,
    supportsStructuredOutputs: true,
  },
  // Tier 2 — Mid-range
  "gpt-4.1-mini": {
    id: "gpt-4.1-mini",
    provider: "openai",
    displayName: "GPT-4.1 Mini",
    tier: 2,
    inputCostPer1M: 0.4,
    outputCostPer1M: 1.6,
    maxOutputTokens: 32768,
    supportsStructuredOutputs: true,
  },
  "gemini-2.5-flash": {
    id: "gemini-2.5-flash",
    provider: "google",
    displayName: "Gemini 2.5 Flash",
    tier: 2,
    inputCostPer1M: 0.15,
    outputCostPer1M: 0.6,
    maxOutputTokens: 65536,
    supportsStructuredOutputs: true,
  },
  // Tier 3 — Budget
  "gpt-4.1-nano": {
    id: "gpt-4.1-nano",
    provider: "openai",
    displayName: "GPT-4.1 Nano",
    tier: 3,
    inputCostPer1M: 0.1,
    outputCostPer1M: 0.4,
    maxOutputTokens: 32768,
    supportsStructuredOutputs: true,
  },
  "gemini-2.5-flash-lite": {
    id: "gemini-2.5-flash-lite",
    provider: "google",
    displayName: "Gemini 2.5 Flash-Lite",
    tier: 3,
    inputCostPer1M: 0.075,
    outputCostPer1M: 0.3,
    maxOutputTokens: 65536,
    supportsStructuredOutputs: true,
  },

  // ---------------------------------------------------------------------------
  // Perplexity Sonar models (Phase 5a)
  // Pricing includes search costs (~$5/1K requests baked into token pricing)
  // ---------------------------------------------------------------------------
  "sonar": {
    id: "sonar",
    provider: "perplexity",
    displayName: "Perplexity Sonar",
    tier: 2,
    inputCostPer1M: 1.0,
    outputCostPer1M: 1.0,
    maxOutputTokens: 16384,
    supportsStructuredOutputs: true,
  },
  "sonar-pro": {
    id: "sonar-pro",
    provider: "perplexity",
    displayName: "Perplexity Sonar Pro",
    tier: 1,
    inputCostPer1M: 3.0,
    outputCostPer1M: 15.0,
    maxOutputTokens: 16384,
    supportsStructuredOutputs: true,
  },
  "sonar-reasoning-pro": {
    id: "sonar-reasoning-pro",
    provider: "perplexity",
    displayName: "Perplexity Sonar Reasoning Pro",
    tier: 1,
    inputCostPer1M: 2.0,
    outputCostPer1M: 8.0,
    maxOutputTokens: 16384,
    supportsStructuredOutputs: true,
  },

  // ---------------------------------------------------------------------------
  // OpenAI Responses API with web search (Phase 5f)
  // Uses GPT-4.1 pricing + web search surcharge ($25/1K search calls → ~$0.025/call)
  // ---------------------------------------------------------------------------
  "gpt-4.1-web": {
    id: "gpt-4.1-web",
    provider: "openai-responses",
    displayName: "GPT-4.1 + Web Search",
    tier: 1,
    inputCostPer1M: 2.0,
    outputCostPer1M: 8.0,
    maxOutputTokens: 32768,
    supportsStructuredOutputs: true,
  },

  // ---------------------------------------------------------------------------
  // Google Gemini with Google Search grounding
  // Same model as gemini-2.5-flash but with googleSearch enabled
  // ---------------------------------------------------------------------------
  "gemini-2.5-flash-grounded": {
    id: "gemini-2.5-flash",
    provider: "google",
    displayName: "Gemini 2.5 Flash + Google Search",
    tier: 2,
    inputCostPer1M: 0.15,
    outputCostPer1M: 0.6,
    maxOutputTokens: 65536,
    supportsStructuredOutputs: true,
  },

  // ---------------------------------------------------------------------------
  // OpenAI Reasoning Models (o-series)
  // These use max_completion_tokens instead of max_tokens, no temperature,
  // and system messages use the "developer" role.
  // ---------------------------------------------------------------------------
  "o4-mini": {
    id: "o4-mini",
    provider: "openai",
    displayName: "o4-mini (Reasoning)",
    tier: 2,
    inputCostPer1M: 1.1,
    outputCostPer1M: 4.4,
    maxOutputTokens: 100000,
    supportsStructuredOutputs: true,
  },
  "o3": {
    id: "o3",
    provider: "openai",
    displayName: "o3 (Reasoning)",
    tier: 1,
    inputCostPer1M: 2.0,
    outputCostPer1M: 8.0,
    maxOutputTokens: 100000,
    supportsStructuredOutputs: true,
  },
  "o3-mini": {
    id: "o3-mini",
    provider: "openai",
    displayName: "o3-mini (Reasoning)",
    tier: 2,
    inputCostPer1M: 1.1,
    outputCostPer1M: 4.4,
    maxOutputTokens: 100000,
    supportsStructuredOutputs: true,
  },
};

/** Per-search-call surcharge for OpenAI Responses API web search */
const WEB_SEARCH_COST_PER_CALL = 0.025; // $25/1K calls

export function getModelConfig(modelId: string): ModelConfig {
  const config = MODEL_CONFIGS[modelId];
  if (!config) {
    throw new Error(`Unknown model: ${modelId}. Available: ${Object.keys(MODEL_CONFIGS).join(", ")}`);
  }
  return config;
}

export function calculateCost(modelId: string, inputTokens: number, outputTokens: number): number {
  const config = getModelConfig(modelId);
  const inputCost = (inputTokens / 1_000_000) * config.inputCostPer1M;
  const outputCost = (outputTokens / 1_000_000) * config.outputCostPer1M;
  let total = inputCost + outputCost;

  // Add web search surcharge for Responses API models
  if (config.provider === "openai-responses") {
    total += WEB_SEARCH_COST_PER_CALL;
  }

  return Math.round(total * 1_000_000) / 1_000_000; // 6 decimal places
}

export function estimateCost(modelId: string, estimatedInputTokens: number, estimatedOutputTokens: number): number {
  return calculateCost(modelId, estimatedInputTokens, estimatedOutputTokens);
}

export function getModelsForProvider(provider: ProviderName): ModelConfig[] {
  return Object.values(MODEL_CONFIGS).filter((m) => m.provider === provider);
}

export function getModelsForTier(tier: 1 | 2 | 3): ModelConfig[] {
  return Object.values(MODEL_CONFIGS).filter((m) => m.tier === tier);
}

export function getAllModelIds(): string[] {
  return Object.keys(MODEL_CONFIGS);
}
