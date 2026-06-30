/**
 * OpenAI Responses API Provider — GPT-4.1 with built-in web search
 *
 * Uses the newer Responses API (`openai.responses.create`) instead of Chat
 * Completions.  This endpoint supports native web-search tooling, which
 * returns inline citations/annotations we surface in the LLMResponse.
 *
 * Model IDs that end with "-web" (e.g. "gpt-4.1-web") are routed here.
 * The "-web" suffix is stripped before sending the actual API request so
 * the Responses API receives the canonical model name ("gpt-4.1").
 */

import OpenAI from "openai";
import type { LLMProvider, LLMRequest, LLMResponse } from "./base";

// ---------------------------------------------------------------------------
// Lazy-init client (same pattern as openai.ts)
// ---------------------------------------------------------------------------

let client: OpenAI | null = null;

interface ResponsesApiRequest {
  model: string;
  instructions: string;
  input: string;
  tools: Array<{ type: "web_search_preview" }>;
  temperature: number;
  max_output_tokens: number;
  text: {
    format:
      | { type: "text" }
      | {
          type: "json_schema";
          name: string;
          strict: boolean;
          schema: Record<string, unknown>;
        };
  };
}

interface ResponsesApiResponse {
  output?: Array<{
    type?: string;
    content?: Array<{
      text?: string;
      annotations?: Array<{
        type?: string;
        url?: string;
      }>;
    }>;
  }>;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
  status?: string;
}

type OpenAIResponsesClient = OpenAI & {
  responses: {
    create(request: ResponsesApiRequest): Promise<ResponsesApiResponse>;
  };
};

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

// ---------------------------------------------------------------------------
// Provider implementation
// ---------------------------------------------------------------------------

export const openaiResponsesProvider: LLMProvider = {
  name: "openai-responses",

  async call(request: LLMRequest): Promise<LLMResponse> {
    const openai = getClient();

    // Strip the "-web" suffix — the cost calculator uses "gpt-4.1-web" but
    // the Responses API expects the canonical model name (e.g. "gpt-4.1").
    const apiModel = request.model.replace(/-web$/, "");

    // Build the text format based on the requested output format.
    // NOTE: The Responses API does NOT support json_object mode with web search.
    // json_schema (structured outputs) works, but plain json_object does not.
    // When json_object is requested without a schema, fall back to plain text
    // and let the system prompt guide JSON output.
    const textFormat =
      request.outputFormat === "structured_outputs" && request.jsonSchema
        ? {
            type: "json_schema" as const,
            name: "generation_output",
            strict: true,
            schema: request.jsonSchema,
          }
        : { type: "text" as const };

    // Call the Responses API with web search enabled
    const response = await (openai as unknown as OpenAIResponsesClient).responses.create({
      model: apiModel,
      instructions: request.systemPrompt,
      input: request.userPrompt,
      tools: [{ type: "web_search_preview" }],
      temperature: request.temperature,
      max_output_tokens: request.maxTokens,
      text: { format: textFormat },
    });

    // -----------------------------------------------------------------------
    // Extract text content & citations from the response output
    //
    // The Responses API returns an `output` array.  Items with type "message"
    // contain a `content` array whose entries have a `text` field and an
    // optional `annotations` array (url citations, file citations, etc.).
    // -----------------------------------------------------------------------

    let text = "";
    const citations: string[] = [];

    for (const item of response.output ?? []) {
      if (item.type !== "message") continue;

      for (const part of item.content ?? []) {
        if (part.text) {
          text += part.text;
        }

        // Collect URL citations from annotations
        for (const annotation of part.annotations ?? []) {
          if (annotation.type === "url_citation" && annotation.url) {
            citations.push(annotation.url);
          }
        }
      }
    }

    // -----------------------------------------------------------------------
    // Build the response
    // -----------------------------------------------------------------------

    const usage = response.usage ?? {};

    return {
      content: text,
      inputTokens: usage.input_tokens ?? 0,
      outputTokens: usage.output_tokens ?? 0,
      finishReason: response.status ?? "unknown",
      ...(citations.length > 0 ? { citations } : {}),
    };
  },
};
