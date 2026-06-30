/**
 * Single-Call Strategy
 *
 * Makes one LLM call and expects the full JSON schema back.
 * This mirrors the current production approach in app/api/home/generate/route.ts.
 */

import type { LLMProvider, LLMRequest, LLMResponse } from "../providers/base";
import type { TestConfig, GenerationType } from "../types";

export interface StrategyInput {
  provider: LLMProvider;
  config: TestConfig;
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  jsonSchema?: Record<string, unknown>;
  /** Whether the schema expects a top-level array (true) or object (false). */
  expectsArray?: boolean;
}

export interface StrategyOutput {
  responses: LLMResponse[]; // Array for multi-step strategies
  parsedOutput: unknown;
  totalInputTokens: number;
  totalOutputTokens: number;
}

/**
 * Error thrown when LLM response cannot be parsed as JSON.
 * Carries the raw response content and token counts for analysis.
 */
export class LLMParseError extends Error {
  constructor(
    message: string,
    public readonly rawContent: string,
    public readonly responses: LLMResponse[],
  ) {
    super(message);
    this.name = "LLMParseError";
  }
}

/**
 * Strip markdown code fences from LLM responses.
 * Claude and some other models wrap JSON in ```json ... ``` blocks.
 */
function stripMarkdownFences(content: string): string {
  const trimmed = content.trim();
  // Match ```json\n...\n``` or ```\n...\n```
  const match = trimmed.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?\s*```$/);
  return match ? match[1].trim() : trimmed;
}

/**
 * Unwrap common LLM wrapper objects to extract the actual data.
 *
 * LLMs in json_object mode often wrap the requested array inside an object
 * with a key like "sections", "data", or "trends". This mirrors the
 * production unwrapping logic from app/api/home/generate/route.ts.
 *
 * @param raw - The parsed JSON response
 * @param expectsArray - If true, aggressively unwrap to find an array.
 *                       If false, only strip _reasoning and return as object.
 */
function unwrapResponse(raw: unknown, expectsArray: boolean): unknown {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "object" || raw === null) return raw;

  const obj = raw as Record<string, unknown>;

  // Remove internal reasoning field before unwrapping
  const { _reasoning, ...rest } = obj;
  void _reasoning;

  const cleaned = Object.keys(rest).length > 0 ? rest : obj;

  // For object-type schemas, don't try to extract arrays — just return the cleaned object
  if (!expectsArray) {
    return cleaned;
  }

  // Array unwrapping logic (only for schemas that expect a top-level array)

  // 1. Known wrapper keys
  const knownKeys = ["sections", "data", "trends"] as const;
  for (const key of knownKeys) {
    if (Array.isArray(cleaned[key])) return cleaned[key];
  }

  // 2. Any top-level value that is an array
  const anyArray = Object.values(cleaned).find((v) => Array.isArray(v));
  if (anyArray) return anyArray;

  // 3. Section-ID-as-key pattern: values are objects with "id" and "trends"
  const sectionValues = Object.values(cleaned).filter(
    (v) =>
      typeof v === "object" &&
      v !== null &&
      "id" in (v as Record<string, unknown>) &&
      "trends" in (v as Record<string, unknown>)
  );
  if (sectionValues.length > 0) return sectionValues;

  // 4. No unwrapping needed — return as-is
  return cleaned;
}

/**
 * Execute a single-call strategy: one LLM request, parse the JSON response.
 */
export async function executeSingleCall(
  input: StrategyInput
): Promise<StrategyOutput> {
  const { provider, config, systemPrompt, userPrompt, maxTokens, jsonSchema } =
    input;

  // If chain-of-thought is enabled, prepend a reasoning instruction
  let finalUserPrompt = userPrompt;
  if (config.chainOfThought) {
    finalUserPrompt =
      'Before producing your JSON output, include a "_reasoning" field as the FIRST ' +
      "key in your response object. In this field, explain your analytical reasoning " +
      "step-by-step. Then provide the rest of the JSON output as specified.\n\n" +
      finalUserPrompt;
  }

  const request: LLMRequest = {
    model: config.model,
    systemPrompt,
    userPrompt: finalUserPrompt,
    temperature: config.temperature,
    maxTokens,
    outputFormat: config.outputFormat,
    jsonSchema,
  };

  const response = await provider.call(request);

  // Parse JSON from the response content
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripMarkdownFences(response.content));
  } catch {
    throw new LLMParseError(
      `Failed to parse JSON from LLM response: ${response.content.slice(0, 200)}`,
      response.content,
      [response],
    );
  }

  // Unwrap common wrapper objects
  const unwrapped = unwrapResponse(parsed, input.expectsArray ?? false);

  return {
    responses: [response],
    parsedOutput: unwrapped,
    totalInputTokens: response.inputTokens,
    totalOutputTokens: response.outputTokens,
  };
}
