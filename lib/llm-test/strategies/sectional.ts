/**
 * Sectional Strategy — Section-by-Section Decomposition
 *
 * Instead of asking the LLM to generate the entire output in one call,
 * this strategy breaks the task into per-section parallel calls.
 *
 * For home-overview: 5 parallel calls (one per section: sustained, emerging,
 * point-in-time, mindset, retailer). Each call gets a section-specific schema
 * and prompt, then results are reassembled into the full array.
 *
 * For deep-dives: currently falls back to single-call (the deep-dive schema
 * is a single object, not naturally decomposable into independent sections).
 */

import { z } from "zod";
import type { LLMProvider, LLMRequest, LLMResponse } from "../providers/base";
import type { StrategyOutput } from "./single-call";
import type { TestConfig } from "../types";
import { LLMParseError } from "./single-call";

// ---------------------------------------------------------------------------
// Home overview section definitions
// ---------------------------------------------------------------------------

interface SectionDef {
  id: string;
  title: string;
  subtitle: string;
  variant: "default" | "tinted" | "mindset" | "retailer";
  description: string;
  /** Extra fields required for this section's trends */
  extraRequirements: string;
}

const HOME_OVERVIEW_SECTIONS: SectionDef[] = [
  {
    id: "sustained",
    title: "Sustained Trends",
    subtitle: "Core market drivers (3-5 years) • 6 Key Themes",
    variant: "default",
    description: "Core 3-5 year macro drivers in home fragrance, design, and lifestyle.",
    extraRequirements: "",
  },
  {
    id: "emerging",
    title: "Emerging Trends",
    subtitle: "Growth signals (12-18 months) • 6 Key Themes",
    variant: "default",
    description: "Gaining traction over 12-18 months. Novel fragrance notes, design aesthetics, or cultural shifts.",
    extraRequirements: "",
  },
  {
    id: "point-in-time",
    title: "Point-in-Time Trends",
    subtitle: "Seasonal & cultural moments (0-3 months) • 6 Key Themes",
    variant: "tinted",
    description: "Seasonal and cultural moments in the next 0-3 months. Holidays, cultural events, seasonal shifts.",
    extraRequirements: "",
  },
  {
    id: "mindset",
    title: "Customer Mindset",
    subtitle: "Behavioral shifts & motivations • 6 Key Themes",
    variant: "mindset",
    description: "Behavioral shifts and consumer motivations driving purchase decisions.",
    extraRequirements: 'Each trend MUST include a "badge" field with a short label (e.g., "Bio-Optimization", "Neurocuriosity").',
  },
  {
    id: "retailer",
    title: "Retailer Trends",
    subtitle: "Commercial landscape & strategy • 6 Key Themes",
    variant: "retailer",
    description: "Commercial landscape and retailer strategic actions in home fragrance.",
    extraRequirements: 'Each trend MUST include a "quote" (1 sentence retailer insight) and a "status" field (e.g., "Market Dominant", "Growth Phase").',
  },
];

// ---------------------------------------------------------------------------
// Per-section prompt builder
// ---------------------------------------------------------------------------

function buildSectionPrompt(section: SectionDef, sourceList: string): string {
  let prompt = `Generate exactly 6 trends for the "${section.title}" section (id: "${section.id}", variant: "${section.variant}").

SECTION CONTEXT:
${section.description}

Each trend must include: title, description, source, imageUrl (temporary transport URL only), imageAlt, slug (kebab-case of title).
Include enriched fields where possible: whyItMatters, retailerLens, horizon, confidence, proofSummary, notesForDeepDive, rankWithinCategory (1-6).
`;

  if (section.extraRequirements) {
    prompt += `\nSPECIAL REQUIREMENT: ${section.extraRequirements}\n`;
  }

  prompt += `\nUse real publication and brand names from the source list. The final saved result must be supportable by real approved citations and real approved-source images, even if imageUrl is only a temporary transport value in the raw model output.
Rank trends from most to least important (rankWithinCategory: 1-6).

Return a JSON object with a "trends" key containing an array of exactly 6 trend objects.`;

  return prompt;
}

// ---------------------------------------------------------------------------
// Per-section schema (single section's trends array wrapped in an object)
// ---------------------------------------------------------------------------

function buildSectionSchema(): Record<string, unknown> {
  // Each trend has these fields — matches HomeTrendSchema
  const trendProperties: Record<string, unknown> = {
    title: { type: "string" },
    description: { type: "string" },
    source: { type: "string" },
    imageUrl: { type: "string" },
    imageAlt: { type: "string" },
    slug: { type: "string" },
    badge: { type: ["string", "null"] },
    quote: { type: ["string", "null"] },
    status: { type: ["string", "null"] },
    whyItMatters: { type: ["string", "null"] },
    retailerLens: {
      type: ["array", "null"],
      items: {
        type: "object",
        properties: {
          retailer: { type: "string" },
          angle: { type: "string" },
        },
        required: ["retailer", "angle"],
        additionalProperties: false,
      },
    },
    horizon: { type: ["string", "null"] },
    confidence: {
      anyOf: [
        { type: "string", enum: ["High", "Medium", "Low"] },
        { type: "null" },
      ],
    },
    proofSummary: {
      type: ["array", "null"],
      items: {
        type: "object",
        properties: {
          type: { type: "string" },
          claim: { type: "string" },
          source: { type: "string" },
          timestamp: { type: "string" },
        },
        required: ["type", "claim", "source", "timestamp"],
        additionalProperties: false,
      },
    },
    notesForDeepDive: { type: ["string", "null"] },
    rankWithinCategory: { type: ["number", "null"] },
  };

  return {
    type: "object",
    properties: {
      trends: {
        type: "array",
        items: {
          type: "object",
          properties: trendProperties,
          required: [
            "title", "description", "source", "imageUrl", "imageAlt", "slug",
            "badge", "quote", "status", "whyItMatters", "retailerLens",
            "horizon", "confidence", "proofSummary", "notesForDeepDive",
            "rankWithinCategory",
          ],
          additionalProperties: false,
        },
        minItems: 6,
        maxItems: 6,
      },
    },
    required: ["trends"],
    additionalProperties: false,
  };
}

// ---------------------------------------------------------------------------
// Strip markdown fences (duplicated from single-call for independence)
// ---------------------------------------------------------------------------

function stripMarkdownFences(content: string): string {
  const trimmed = content.trim();
  const match = trimmed.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?\s*```$/);
  return match ? match[1].trim() : trimmed;
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

export interface SectionalInput {
  provider: LLMProvider;
  config: TestConfig;
  systemPrompt: string;
  sourceList: string;
  maxTokens: number;
  jsonSchema?: Record<string, unknown>;
}

/**
 * Execute a sectional strategy: parallel per-section calls, reassemble.
 *
 * Currently only supports home-overview generation type.
 * Deep-dives fall through to a single-call approach (caller should handle).
 */
export async function executeSectional(
  input: SectionalInput
): Promise<StrategyOutput> {
  const { provider, config, systemPrompt, sourceList, maxTokens } = input;
  const sectionSchema = buildSectionSchema();

  // Per-section token budget (smaller than full output)
  const perSectionMaxTokens = Math.min(Math.round(maxTokens / 3), 8192);

  // Fire all 5 sections in parallel
  const sectionPromises = HOME_OVERVIEW_SECTIONS.map(async (section) => {
    const userPrompt = buildSectionPrompt(section, sourceList);

    const request: LLMRequest = {
      model: config.model,
      systemPrompt,
      userPrompt,
      temperature: config.temperature,
      maxTokens: perSectionMaxTokens,
      outputFormat: config.outputFormat,
      jsonSchema: config.outputFormat === "structured_outputs" ? sectionSchema : undefined,
      modelParams: config.modelParams,
    };

    const response = await provider.call(request);
    return { section, response };
  });

  const sectionResults = await Promise.all(sectionPromises);

  // Collect all responses and reassemble
  const allResponses: LLMResponse[] = [];
  const sections: unknown[] = [];
  let totalInputTokens = 0;
  let totalOutputTokens = 0;

  for (const { section, response } of sectionResults) {
    allResponses.push(response);
    totalInputTokens += response.inputTokens;
    totalOutputTokens += response.outputTokens;

    // Parse the section response
    let parsed: unknown;
    try {
      parsed = JSON.parse(stripMarkdownFences(response.content));
    } catch {
      throw new LLMParseError(
        `Failed to parse section "${section.id}" response: ${response.content.slice(0, 200)}`,
        response.content,
        allResponses,
      );
    }

    // Extract the trends array
    let trends: unknown[];
    if (Array.isArray(parsed)) {
      trends = parsed;
    } else if (typeof parsed === "object" && parsed !== null) {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.trends)) {
        trends = obj.trends;
      } else {
        // Try to find any array value
        const anyArray = Object.values(obj).find((v) => Array.isArray(v));
        trends = Array.isArray(anyArray) ? anyArray : [];
      }
    } else {
      trends = [];
    }

    // Build the full section object
    sections.push({
      id: section.id,
      title: section.title,
      subtitle: section.subtitle,
      variant: section.variant,
      trends,
    });
  }

  return {
    responses: allResponses,
    parsedOutput: sections,
    totalInputTokens,
    totalOutputTokens,
  };
}
