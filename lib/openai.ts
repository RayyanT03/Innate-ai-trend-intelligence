import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";

let client: OpenAI | null = null;
let anthropicClient: Anthropic | null = null;

export const DEFAULT_STRUCTURED_GENERATION_MODEL =
  process.env.STRUCTURED_GENERATION_MODEL || "claude-sonnet-4-6";

function parseStructuredJson<T>(content: string): T {
  const trimmed = content.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fencedMatch) {
      return JSON.parse(fencedMatch[1].trim()) as T;
    }
    throw new Error(`Model did not return valid JSON: ${trimmed.slice(0, 200)}`);
  }
}

export function getOpenAIClient(): OpenAI {
  if (!client) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey || apiKey === "your-api-key-here") {
      throw new Error("OPENAI_API_KEY is not configured in .env.local");
    }
    client = new OpenAI({ apiKey });
  }
  return client;
}

function getAnthropicClient(): Anthropic {
  if (!anthropicClient) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey || apiKey === "your-api-key-here") {
      throw new Error("ANTHROPIC_API_KEY is not configured in .env.local");
    }
    anthropicClient = new Anthropic({ apiKey });
  }
  return anthropicClient;
}

export interface GenerateOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  systemPrompt: string;
  userPrompt: string;
  apiMode?: "auto" | "chat" | "responses";
  reasoningEffort?: "minimal" | "low" | "medium" | "high";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getRetryDelayMs(error: unknown, attempt: number): number | null {
  if (!(error instanceof Error)) {
    return null;
  }

  const status = Number((error as Error & { status?: number }).status || 0);
  const isRateLimit =
    status === 429 ||
    /rate limit/i.test(error.message) ||
    /tokens per min/i.test(error.message);
  const isTransient = status >= 500 && status < 600;
  if (!isRateLimit && !isTransient) {
    return null;
  }

  const retryAfterMatch = error.message.match(/try again in ([0-9.]+)s/i);
  if (retryAfterMatch) {
    return Math.ceil(Number(retryAfterMatch[1]) * 1000) + 250;
  }

  return Math.min(12_000, 1_500 * attempt);
}

function isQuotaError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (/exceeded your current quota/i.test(error.message) ||
      /billing details/i.test(error.message))
  );
}

function shouldAllowCrossProviderFallback(): boolean {
  return process.env.ALLOW_ANTHROPIC_FALLBACK === "1";
}

async function generateStructuredJSONWithAnthropic<T>(
  options: GenerateOptions,
  model: string
): Promise<T> {
  const anthropic = getAnthropicClient();
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const response = await anthropic.messages.create({
      model,
      max_tokens: options.maxTokens || 16000,
      temperature: options.temperature ?? 0.7,
      system:
        `${options.systemPrompt}\n\nIMPORTANT: Respond with valid JSON only. No markdown, no explanation.`.trim(),
      messages: [{ role: "user", content: options.userPrompt }],
    });

    const textBlock = response.content.find(
      (block): block is Anthropic.TextBlock => block.type === "text"
    );
    const content = textBlock?.text?.trim();
    if (!content) {
      if (attempt === maxAttempts) {
        throw new Error("No content in Anthropic response");
      }
      continue;
    }

    try {
      return parseStructuredJson<T>(content);
    } catch (error) {
      if (attempt === maxAttempts) {
        throw error;
      }
    }
  }

  throw new Error("Anthropic response did not produce valid JSON");
}

function isReasoningModel(model: string): boolean {
  return /^o\d/i.test(model);
}

function isGpt5Model(model: string): boolean {
  return /^gpt-5/i.test(model);
}

function isResponsesOnlyModel(model: string): boolean {
  return /^gpt-5(?:[.-].*)?-?pro$/i.test(model) || /^gpt-5-pro/i.test(model);
}

function shouldUseResponsesApi(model: string, options: GenerateOptions): boolean {
  if (options.apiMode === "responses") {
    return true;
  }
  if (options.apiMode === "chat") {
    return false;
  }
  return isResponsesOnlyModel(model) || isGpt5Model(model);
}

function extractResponsesText(response: unknown): string {
  const outputText = (response as { output_text?: string } | null)?.output_text;
  if (typeof outputText === "string" && outputText.trim()) {
    return outputText;
  }

  const output = (response as { output?: unknown[] } | null)?.output;
  if (!Array.isArray(output)) {
    throw new Error("No content in OpenAI Responses API response");
  }

  const parts: string[] = [];
  for (const item of output) {
    const content = (item as { content?: unknown[] } | null)?.content;
    if (!Array.isArray(content)) {
      continue;
    }
    for (const block of content) {
      const text =
        (block as { text?: string } | null)?.text ||
        (block as { output_text?: string } | null)?.output_text;
      if (typeof text === "string" && text.trim()) {
        parts.push(text);
      }
    }
  }

  if (parts.length === 0) {
    throw new Error("No text blocks in OpenAI Responses API response");
  }

  return parts.join("\n").trim();
}

async function generateStructuredJSONWithResponses<T>(
  options: GenerateOptions,
  model: string
): Promise<T> {
  const openai = getOpenAIClient();
  const request: Record<string, unknown> = {
    model,
    store: true,
    input: [
      {
        role: "system",
        content: [{ type: "input_text", text: options.systemPrompt }],
      },
      {
        role: "user",
        content: [{ type: "input_text", text: options.userPrompt }],
      },
    ],
    max_output_tokens: options.maxTokens || 16000,
    text: {
      format: {
        type: "json_object",
      },
    },
  };

  if (options.reasoningEffort) {
    request.reasoning = {
      effort: options.reasoningEffort,
    };
  }

  if (
    options.temperature !== undefined &&
    !isReasoningModel(model) &&
    !isResponsesOnlyModel(model) &&
    !isGpt5Model(model)
  ) {
    request.temperature = options.temperature;
  }

  const response = await (openai.responses as unknown as {
    create: (params: Record<string, unknown>) => Promise<unknown>;
  }).create(request);

  const content = extractResponsesText(response);
  return parseStructuredJson<T>(content);
}

export async function generateStructuredJSON<T>(
  options: GenerateOptions
): Promise<T> {
  const maxAttempts = 4;
  const model = options.model || DEFAULT_STRUCTURED_GENERATION_MODEL;
  if (/^claude-/i.test(model)) {
    return generateStructuredJSONWithAnthropic(options, model);
  }

  const openai = getOpenAIClient();
  const reasoningModel = isReasoningModel(model);
  const useResponsesApi = shouldUseResponsesApi(model, options);
  let response: Awaited<ReturnType<typeof openai.chat.completions.create>> | null =
    null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      if (useResponsesApi) {
        return await generateStructuredJSONWithResponses(options, model);
      }

      const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
        { role: "system", content: options.systemPrompt },
        { role: "user", content: options.userPrompt },
      ];

      if (reasoningModel || isGpt5Model(model)) {
        response = await openai.chat.completions.create({
          model,
          response_format: { type: "json_object" },
          messages,
          max_completion_tokens: options.maxTokens || 16000,
        });
      } else {
        response = await openai.chat.completions.create({
          model,
          response_format: { type: "json_object" },
          messages,
          temperature: options.temperature ?? 0.7,
          max_tokens: options.maxTokens || 16000,
        });
      }
      break;
    } catch (error) {
      if (
        isQuotaError(error) &&
        process.env.ANTHROPIC_API_KEY &&
        shouldAllowCrossProviderFallback()
      ) {
        const fallbackModel =
          process.env.ANTHROPIC_FALLBACK_MODEL ||
          DEFAULT_STRUCTURED_GENERATION_MODEL;
        try {
          return await generateStructuredJSONWithAnthropic(
            options,
            fallbackModel
          );
        } catch (fallbackError) {
          const primaryMessage =
            error instanceof Error ? error.message : String(error);
          const fallbackMessage =
            fallbackError instanceof Error
              ? fallbackError.message
              : String(fallbackError);
          throw new Error(
            `OpenAI request failed: ${primaryMessage}; Anthropic fallback failed: ${fallbackMessage}`
          );
        }
      }
      const delayMs = getRetryDelayMs(error, attempt);
      if (!delayMs || attempt === maxAttempts) {
        throw error;
      }
      await sleep(delayMs);
    }
  }

  if (!response) {
    throw new Error("No OpenAI response returned");
  }

  const content = response.choices[0]?.message?.content;
  if (!content) {
    throw new Error("No content in OpenAI response");
  }

  return parseStructuredJson<T>(content);
}
