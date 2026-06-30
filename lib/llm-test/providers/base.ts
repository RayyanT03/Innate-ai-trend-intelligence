/**
 * LLM Provider — Base Interface
 *
 * All providers (OpenAI, Anthropic, Google, Perplexity, OpenAI Responses) implement this interface.
 */

import type { OutputFormat } from "../types";

export interface LLMRequest {
  model: string;
  systemPrompt: string;
  userPrompt: string;
  temperature: number;
  maxTokens: number;
  outputFormat: OutputFormat;
  /** JSON Schema object for structured outputs mode */
  jsonSchema?: Record<string, unknown>;
  /** Extra model-specific params (e.g., search_domain_filter, presence_penalty) */
  modelParams?: Record<string, unknown>;
}

export interface LLMResponse {
  content: string;
  inputTokens: number;
  outputTokens: number;
  finishReason: string;
  /** Citations returned by Perplexity or OpenAI Responses API */
  citations?: string[];
  /** Search results from Perplexity */
  searchResults?: { title: string; url: string; snippet: string }[];
}

export interface LLMProvider {
  name: string;
  call(request: LLMRequest): Promise<LLMResponse>;
}
