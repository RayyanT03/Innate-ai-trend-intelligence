/**
 * Two-Step Strategy
 *
 * Step 1: Ask the model to reason freely about the data (no JSON schema constraint).
 * Step 2: Feed the reasoning back with the schema and ask for structured JSON output.
 *
 * This separates "thinking" from "formatting" to test whether decomposing the task
 * improves output quality, especially for complex schemas.
 */

import type { LLMProvider, LLMRequest, LLMResponse } from "../providers/base";
import type { StrategyInput, StrategyOutput } from "./single-call";
import { LLMParseError } from "./single-call";

/**
 * Strip markdown code fences from LLM responses.
 */
function stripMarkdownFences(content: string): string {
  const trimmed = content.trim();
  const match = trimmed.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?\s*```$/);
  return match ? match[1].trim() : trimmed;
}

/**
 * Unwrap common LLM wrapper objects to extract the actual data.
 * Duplicated from single-call to keep strategies independent.
 */
function unwrapResponse(raw: unknown, expectsArray: boolean): unknown {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "object" || raw === null) return raw;

  const obj = raw as Record<string, unknown>;

  // Remove internal reasoning field before unwrapping
  const { _reasoning, ...rest } = obj;
  void _reasoning;

  const cleaned = Object.keys(rest).length > 0 ? rest : obj;

  // For object-type schemas, don't try to extract arrays
  if (!expectsArray) {
    return cleaned;
  }

  // 1. Known wrapper keys
  const knownKeys = ["sections", "data", "trends"] as const;
  for (const key of knownKeys) {
    if (Array.isArray(cleaned[key])) return cleaned[key];
  }

  // 2. Any top-level value that is an array
  const anyArray = Object.values(cleaned).find((v) => Array.isArray(v));
  if (anyArray) return anyArray;

  // 3. Section-ID-as-key pattern
  const sectionValues = Object.values(cleaned).filter(
    (v) =>
      typeof v === "object" &&
      v !== null &&
      "id" in (v as Record<string, unknown>) &&
      "trends" in (v as Record<string, unknown>)
  );
  if (sectionValues.length > 0) return sectionValues;

  return cleaned;
}

/**
 * Execute a two-step strategy: reason first, then produce structured JSON.
 */
export async function executeTwoStep(
  input: StrategyInput
): Promise<StrategyOutput> {
  const { provider, config, systemPrompt, userPrompt, maxTokens, jsonSchema } =
    input;

  // -------------------------------------------------------------------------
  // Step 1: Free-form reasoning (no schema constraint)
  // -------------------------------------------------------------------------
  const step1Prompt =
    "Analyze the following request carefully. Provide a thorough, free-form analysis " +
    "covering the key insights, patterns, and data points you would include in a " +
    "structured response. Think step-by-step about what makes a high-quality answer.\n\n" +
    'Respond with JSON in the format: {"analysis": "<your detailed analysis>"}\n\n' +
    "Original request:\n" +
    userPrompt;

  const step1Request: LLMRequest = {
    model: config.model,
    systemPrompt,
    userPrompt: step1Prompt,
    temperature: config.temperature,
    maxTokens: Math.round(maxTokens * 0.4), // Reserve most tokens for step 2
    outputFormat: "json_object", // Always json_object for step 1 (no schema)
    // No jsonSchema — we want free-form analysis wrapped in simple JSON
  };

  const step1Response = await provider.call(step1Request);

  // Extract the analysis text from step 1
  let analysisText: string;
  try {
    const step1Parsed = JSON.parse(stripMarkdownFences(step1Response.content)) as Record<
      string,
      unknown
    >;
    analysisText =
      typeof step1Parsed.analysis === "string"
        ? step1Parsed.analysis
        : JSON.stringify(step1Parsed);
  } catch {
    // If JSON parsing fails, use the raw content as analysis
    analysisText = step1Response.content;
  }

  // -------------------------------------------------------------------------
  // Step 2: Structured JSON generation based on the analysis
  // -------------------------------------------------------------------------
  const step2Prompt =
    "Based on the following analysis, produce the structured JSON output as specified " +
    "in the original instructions. Use the analysis to inform your response with " +
    "specific, accurate, and well-reasoned content.\n\n" +
    "=== ANALYSIS ===\n" +
    analysisText +
    "\n=== END ANALYSIS ===\n\n" +
    "Now produce the JSON output for:\n" +
    userPrompt;

  const step2Request: LLMRequest = {
    model: config.model,
    systemPrompt,
    userPrompt: step2Prompt,
    temperature: config.temperature,
    maxTokens,
    outputFormat: config.outputFormat,
    jsonSchema,
  };

  const step2Response = await provider.call(step2Request);

  // Parse JSON from step 2
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripMarkdownFences(step2Response.content));
  } catch {
    throw new LLMParseError(
      `Failed to parse JSON from step 2 response: ${step2Response.content.slice(0, 200)}`,
      step1Response.content + "\n---STEP---\n" + step2Response.content,
      [step1Response, step2Response],
    );
  }

  // Unwrap common wrapper objects
  const unwrapped = unwrapResponse(parsed, input.expectsArray ?? false);

  return {
    responses: [step1Response, step2Response],
    parsedOutput: unwrapped,
    totalInputTokens: step1Response.inputTokens + step2Response.inputTokens,
    totalOutputTokens: step1Response.outputTokens + step2Response.outputTokens,
  };
}
