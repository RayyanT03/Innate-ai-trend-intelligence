/**
 * OpenAI Provider — GPT-4o, GPT-4.1, GPT-4.1-mini, GPT-4.1-nano
 */

import OpenAI from "openai";
import type { LLMProvider, LLMRequest, LLMResponse } from "./base";

let client: OpenAI | null = null;

interface ChatCompletionResponse {
  choices: Array<{
    message?: { content?: string | null };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
}

function getClient(): OpenAI {
  if (!client) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey || apiKey === "your-api-key-here") {
      throw new Error("OPENAI_API_KEY is not configured");
    }
    client = new OpenAI({ apiKey });
  }
  return client;
}

/** o-series reasoning models need different params (no temperature, max_completion_tokens) */
function isReasoningModel(model: string): boolean {
  return /^o[0-9]/.test(model);
}

export const openaiProvider: LLMProvider = {
  name: "openai",

  async call(request: LLMRequest): Promise<LLMResponse> {
    const openai = getClient();
    const reasoning = isReasoningModel(request.model);

    // Reasoning models: no temperature, use max_completion_tokens, system → developer role
    const tempParams = reasoning
      ? { max_completion_tokens: request.maxTokens }
      : { temperature: request.temperature, max_tokens: request.maxTokens };

    const systemRole = reasoning ? "developer" as const : "system" as const;

    if (request.outputFormat === "structured_outputs" && request.jsonSchema) {
      const response = (await openai.chat.completions.create({
        model: request.model,
        ...tempParams,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "generation_output",
            strict: true,
            schema: request.jsonSchema,
          },
        },
        messages: [
          { role: systemRole, content: request.systemPrompt },
          { role: "user", content: request.userPrompt },
        ],
      } as unknown as Parameters<
        typeof openai.chat.completions.create
      >[0])) as unknown as ChatCompletionResponse;

      const content = response.choices[0]?.message?.content ?? "";
      return {
        content,
        inputTokens: response.usage?.prompt_tokens ?? 0,
        outputTokens: response.usage?.completion_tokens ?? 0,
        finishReason: response.choices[0]?.finish_reason ?? "unknown",
      };
    }

    // json_object mode
    const response = (await openai.chat.completions.create({
      model: request.model,
      ...tempParams,
      response_format: { type: "json_object" },
      messages: [
        { role: systemRole, content: request.systemPrompt },
        { role: "user", content: request.userPrompt },
      ],
    } as unknown as Parameters<
      typeof openai.chat.completions.create
    >[0])) as unknown as ChatCompletionResponse;

    const content = response.choices[0]?.message?.content ?? "";
    return {
      content,
      inputTokens: response.usage?.prompt_tokens ?? 0,
      outputTokens: response.usage?.completion_tokens ?? 0,
      finishReason: response.choices[0]?.finish_reason ?? "unknown",
    };
  },
};
