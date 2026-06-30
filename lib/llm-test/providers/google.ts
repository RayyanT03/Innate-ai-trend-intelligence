/**
 * Google Provider — Gemini 2.5 Pro, Gemini 2.5 Flash, Gemini 2.5 Flash-Lite
 *
 * Phase 5g: Fixed structured outputs by converting JSON Schema to Gemini's
 * OpenAPI-style format (strips additionalProperties, adds propertyOrdering,
 * converts optional fields to nullable). Also supports Google Search grounding.
 *
 * For grounded search: uses the REST API directly because the SDK (v0.24)
 * doesn't expose groundingChunks/groundingSupports in the response metadata.
 */
import {
  GoogleGenerativeAI,
  type GenerationConfig,
  type ResponseSchema,
} from "@google/generative-ai";
import type { LLMProvider, LLMRequest, LLMResponse } from "./base";
import { toGeminiSchema } from "../schema-converter";

let client: GoogleGenerativeAI | null = null;

function getApiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured");
  }
  return apiKey;
}

function getClient(): GoogleGenerativeAI {
  if (!client) {
    client = new GoogleGenerativeAI(getApiKey());
  }
  return client;
}

/**
 * Call Gemini via REST API directly (bypasses SDK) to get full grounding
 * metadata including groundingChunks and groundingSupports.
 */
async function callWithGrounding(request: LLMRequest): Promise<LLMResponse> {
  const apiKey = getApiKey();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${request.model}:generateContent?key=${apiKey}`;

  const body: Record<string, unknown> = {
    contents: [{ parts: [{ text: request.userPrompt }] }],
    systemInstruction: { parts: [{ text: request.systemPrompt }] },
    tools: [{ googleSearch: {} }],
    generationConfig: {
      temperature: request.temperature,
      maxOutputTokens: request.maxTokens,
    },
  };

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API error ${res.status}: ${errText.substring(0, 200)}`);
  }

  const data = await res.json();
  const candidate = data.candidates?.[0];
  const content = candidate?.content?.parts?.[0]?.text ?? "";
  const usage = data.usageMetadata ?? {};
  const finishReason = candidate?.finishReason ?? "unknown";

  // Extract grounding metadata — REST API exposes the full structure
  const gm = candidate?.groundingMetadata ?? {};
  let citations: string[] | undefined;
  let searchResults: { title: string; url: string; snippet: string }[] | undefined;

  // groundingSupports maps text segments to source chunks with real URLs
  const supports = gm.groundingSupports ?? [];
  const chunks = gm.groundingChunks ?? [];

  if (supports.length > 0 || chunks.length > 0) {
    // Extract real URLs from groundingSupports text segments
    // The supports reference text segments that contain the actual URLs
    const urlSet = new Set<string>();
    searchResults = [];

    // Get URLs from grounding chunks (these are Google redirect URLs)
    for (const chunk of chunks) {
      const web = chunk.web;
      if (web?.uri) {
        // Also check if the support text has the real URL
        const title = web.title ?? "";
        searchResults.push({ title, url: web.uri, snippet: "" });
      }
    }

    // Extract real URLs from the content text itself
    const urlPattern = /https?:\/\/(?!vertexaisearch\.cloud\.google\.com)[^\s"',)}\]]+/g;
    const contentUrls = content.match(urlPattern);
    if (contentUrls) {
      for (const u of contentUrls) {
        urlSet.add(u.replace(/[.]+$/, "")); // strip trailing periods
      }
    }

    // Also extract real URLs from groundingSupports text segments
    for (const support of supports) {
      const text = support.segment?.text ?? "";
      const supportUrls = text.match(urlPattern);
      if (supportUrls) {
        for (const u of supportUrls) {
          urlSet.add(u.replace(/[.]+$/, ""));
        }
      }
    }

    citations = Array.from(urlSet);
  }

  return {
    content,
    inputTokens: usage.promptTokenCount ?? 0,
    outputTokens: usage.candidatesTokenCount ?? 0,
    finishReason: String(finishReason),
    ...(citations && citations.length > 0 ? { citations } : {}),
    ...(searchResults && searchResults.length > 0 ? { searchResults } : {}),
  };
}

export const googleProvider: LLMProvider = {
  name: "google",

  async call(request: LLMRequest): Promise<LLMResponse> {
    // Check if Google Search grounding is requested via modelParams
    const useGoogleSearch = request.modelParams?.googleSearch === true;

    // For grounded search, use REST API directly to get full metadata
    if (useGoogleSearch) {
      return callWithGrounding(request);
    }

    // Standard (non-grounded) path uses the SDK
    const genAI = getClient();

    const generationConfig: GenerationConfig = {
      temperature: request.temperature,
      maxOutputTokens: request.maxTokens,
      responseMimeType: "application/json",
    };

    // For structured_outputs mode, convert schema to Gemini-compatible format
    if (request.outputFormat === "structured_outputs" && request.jsonSchema) {
      const geminiSchema = toGeminiSchema(request.jsonSchema);
      generationConfig.responseSchema = geminiSchema as unknown as ResponseSchema;
    }

    const modelConfig: Record<string, unknown> = {
      model: request.model,
      systemInstruction: request.systemPrompt,
      generationConfig,
    };

    const model = genAI.getGenerativeModel(
      modelConfig as unknown as Parameters<typeof genAI.getGenerativeModel>[0],
    );

    const result = await model.generateContent(request.userPrompt);
    const response = result.response;

    const content = response.text();
    const usage = response.usageMetadata;
    const finishReason =
      response.candidates?.[0]?.finishReason ?? "unknown";

    return {
      content,
      inputTokens: usage?.promptTokenCount ?? 0,
      outputTokens: usage?.candidatesTokenCount ?? 0,
      finishReason: String(finishReason),
    };
  },
};
