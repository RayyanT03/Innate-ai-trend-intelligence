/**
 * Perplexity Sonar Provider — sonar, sonar-pro, sonar-deep-research
 *
 * Uses the OpenAI SDK with a baseURL override to hit the Perplexity API.
 * Perplexity extends the OpenAI chat completions format with extra fields
 * like `citations` and search-related params.
 */

import OpenAI from "openai";
import type { LLMProvider, LLMRequest, LLMResponse } from "./base";

// ---------------------------------------------------------------------------
// Lazy client initialization (same pattern as openai.ts)
// ---------------------------------------------------------------------------

let client: OpenAI | null = null;

function getClient(): OpenAI {
  if (!client) {
    const apiKey = process.env.PERPLEXITY_API_KEY;
    if (!apiKey || apiKey === "your-api-key-here") {
      throw new Error("PERPLEXITY_API_KEY is not configured");
    }
    client = new OpenAI({
      apiKey,
      baseURL: "https://api.perplexity.ai",
    });
  }
  return client;
}

// ---------------------------------------------------------------------------
// Perplexity-specific model params we support via modelParams passthrough
// ---------------------------------------------------------------------------

interface PerplexityParams {
  search_context_size?: "low" | "medium" | "high";
  search_domain_filter?: string[];
  search_recency_filter?: "day" | "week" | "month" | "year";
}

type OpenAIChatCreateParams = Parameters<
  OpenAI["chat"]["completions"]["create"]
>[0];

type PerplexityChatCreateParams = OpenAIChatCreateParams & PerplexityParams;

interface PerplexityChatResponse {
  choices?: Array<{
    message?: { content?: string | null };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
  citations?: string[];
}

/** Extract Perplexity-specific params from the generic modelParams bag. */
function extractPerplexityParams(
  modelParams?: Record<string, unknown>
): PerplexityParams {
  if (!modelParams) return {};

  const params: PerplexityParams = {};

  if (modelParams.search_context_size) {
    params.search_context_size = modelParams.search_context_size as
      | "low"
      | "medium"
      | "high";
  }
  if (modelParams.search_domain_filter) {
    params.search_domain_filter = modelParams.search_domain_filter as string[];
  }
  if (modelParams.search_recency_filter) {
    params.search_recency_filter = modelParams.search_recency_filter as
      | "day"
      | "week"
      | "month"
      | "year";
  }

  return params;
}

// ---------------------------------------------------------------------------
// Provider export
// ---------------------------------------------------------------------------

export const perplexityProvider: LLMProvider = {
  name: "perplexity",

  async call(request: LLMRequest): Promise<LLMResponse> {
    const openai = getClient();
    const perplexityParams = extractPerplexityParams(request.modelParams);

    // Build the request params — Perplexity supports json_schema format but NOT
    // json_object.  When json_object is requested without a schema, omit
    // response_format entirely and let the system prompt guide JSON output.
    const requestParams: Record<string, unknown> = {
      model: request.model,
      temperature: request.temperature,
      max_tokens: request.maxTokens,
      messages: [
        { role: "system", content: request.systemPrompt },
        { role: "user", content: request.userPrompt },
      ],
      // Perplexity-specific params (not in OpenAI SDK types)
      ...perplexityParams,
    };

    if (request.outputFormat === "structured_outputs" && request.jsonSchema) {
      // Structured outputs — Perplexity supports json_schema but NOT strict mode
      requestParams.response_format = {
        type: "json_schema",
        json_schema: {
          name: "generation_output",
          schema: request.jsonSchema,
        },
      };
    }
    // For json_object mode, omit response_format — Perplexity API rejects it

    // Make the API call through OpenAI-compatible chat completions.
    const response = (await openai.chat.completions.create(
      requestParams as unknown as PerplexityChatCreateParams,
    )) as unknown as PerplexityChatResponse;

    const content = response.choices?.[0]?.message?.content ?? "";

    // Perplexity adds `citations` as a top-level array on the response
    const citations: string[] | undefined = response.citations ?? undefined;

    return {
      content,
      inputTokens: response.usage?.prompt_tokens ?? 0,
      outputTokens: response.usage?.completion_tokens ?? 0,
      finishReason: response.choices?.[0]?.finish_reason ?? "unknown",
      citations,
    };
  },
};
