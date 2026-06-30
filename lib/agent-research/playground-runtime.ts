import { performance } from "node:perf_hooks";

import Anthropic from "@anthropic-ai/sdk";

import {
  HOME_SUSTAINED_MASTER_PROMPT,
  HOME_SUSTAINED_SECTION_PROMPT,
} from "@/lib/trend-pipeline/providers/claude-agent-sdk-home-sustained";
import { buildClaudeAgentSdkEnv } from "@/lib/trend-pipeline/providers/claude-agent-sdk-auth";
import { runClaudeViaCli } from "@/lib/trend-pipeline/providers/claude-cli-transport";
import {
  buildCitationHydrationPrompt,
  collectMissingCitationKeys,
  mergeValidationSummaries,
  type SeedTrend,
  type TrendSummary,
  type ValidationSummary,
  validateHydration,
} from "@/lib/trend-pipeline/providers/citation-image-hydration";
import type {
  PlaygroundGenerationInput,
  PlaygroundHydrationInput,
  PlaygroundRepairStep,
} from "@/lib/agent-research/playground-types";

export const HYDRATION_SEED_PLACEHOLDER = "{{SEED_JSON}}";
export const DEFAULT_PLAYGROUND_MODEL = "claude-sonnet-4-6";

interface PromptRunResult {
  latencyMs: number;
  outputText: string;
  parsed: unknown;
  stopReason?: string | null;
  estimatedCostUsd?: number | null;
  usage?: unknown;
}

export interface HydrationStageExecutionResult {
  stageId: string;
  label: string;
  promptText: string;
  outputText: string;
  parsed: unknown;
  summary: ValidationSummary;
  estimatedCostUsd?: number | null;
}

export interface HydratedCitationOutput {
  source: string;
  url: string;
  date: string;
  finding: string;
  images: Array<{
    url: string;
    source_page: string | null;
    from_citation_page: boolean | null;
    why_relevant: string | null;
    inspection: {
      ok: boolean;
      status: number | null;
      contentType: string | null;
      width: number | null;
      height: number | null;
      strongVerified: boolean;
      provenanceExact: boolean;
      provenancePath: boolean;
      finalUrl: string | null;
    };
  }>;
}

export interface HydratedTrendOutput {
  trend_name: string;
  hero_image: {
    url: string;
    source_page: string | null;
    citation_url: string;
    source: string;
    date: string;
    why_relevant: string | null;
    inspection: {
      ok: boolean;
      status: number | null;
      contentType: string | null;
      width: number | null;
      height: number | null;
      strongVerified: boolean;
      provenanceExact: boolean;
      provenancePath: boolean;
      finalUrl: string | null;
    };
  } | null;
  evidence: HydratedCitationOutput[];
}

function parseJsonFromText(text: string | null | undefined): unknown {
  if (!text) return null;
  const trimmed = text.trim();
  const fenced = trimmed.match(/```json\s*([\s\S]*?)\s*```/i)?.[1]?.trim();
  const candidates = [fenced, trimmed].filter(
    (value): value is string => Boolean(value)
  );

  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) {
    candidates.push(trimmed.slice(start, end + 1).trim());
  }
  const arrayStart = trimmed.indexOf("[");
  const arrayEnd = trimmed.lastIndexOf("]");
  if (arrayStart >= 0 && arrayEnd > arrayStart) {
    candidates.push(trimmed.slice(arrayStart, arrayEnd + 1).trim());
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      continue;
    }
  }
  return null;
}

export function getDefaultGenerationInput(): PlaygroundGenerationInput {
  return {
    provider: "claude-agent-sdk",
    model: DEFAULT_PLAYGROUND_MODEL,
    masterPrompt: HOME_SUSTAINED_MASTER_PROMPT,
    sectionPrompt: HOME_SUSTAINED_SECTION_PROMPT,
    customInstructions: "",
  };
}

export function getDefaultHydrationInput(
  seedJsonText = "[]"
): PlaygroundHydrationInput {
  return {
    provider: "claude-agent-sdk",
    model: DEFAULT_PLAYGROUND_MODEL,
    seedJsonText,
    wholePromptTemplate: buildCitationHydrationPrompt({
      strategy: "agent_sdk",
      mode: "whole",
      seedJsonText: HYDRATION_SEED_PLACEHOLDER,
    }),
    repairPromptTemplate: buildCitationHydrationPrompt({
      strategy: "agent_sdk",
      mode: "repair",
      seedJsonText: HYDRATION_SEED_PLACEHOLDER,
    }),
    repairOrder: ["agent", "webfetch"],
  };
}

export function buildGenerationPrompt(input: PlaygroundGenerationInput): string {
  const segments = [input.masterPrompt.trim(), input.sectionPrompt.trim()];
  if (input.customInstructions?.trim()) {
    segments.push(input.customInstructions.trim());
  }
  return segments.join("\n\n");
}

export function renderHydrationPromptTemplate(
  template: string,
  payload: unknown
): string {
  return template.replace(
    HYDRATION_SEED_PLACEHOLDER,
    JSON.stringify(payload, null, 2)
  );
}

export function parseSeedTrendsFromText(seedJsonText: string): SeedTrend[] {
  const parsed = parseJsonFromText(seedJsonText);
  if (!Array.isArray(parsed)) {
    throw new Error("Seed JSON must parse to an array of trends.");
  }

  const trends = parsed.map((item, index) => {
    const trend = item as Record<string, unknown>;
    const evidence = Array.isArray(trend.evidence) ? trend.evidence : [];
    const normalizedEvidence = evidence
      .map((entry) => entry as Record<string, unknown>)
      .filter(
        (entry) =>
          typeof entry.source === "string" &&
          typeof entry.url === "string" &&
          typeof entry.date === "string" &&
          (typeof entry.finding === "string" || typeof entry.extract === "string")
      )
      .map((entry) => ({
        source: entry.source as string,
        url: entry.url as string,
        date: entry.date as string,
        finding: (entry.finding as string) || (entry.extract as string) || "",
      }));

    if (
      typeof trend.trend_name !== "string" ||
      typeof trend.summary !== "string" ||
      normalizedEvidence.length === 0
    ) {
      throw new Error(`Seed trend at index ${index} is missing required fields.`);
    }

    return {
      trend_name: trend.trend_name,
      summary: trend.summary,
      evidence: normalizedEvidence,
    };
  });

  return trends;
}

function buildHydratedCitationOutput(trendSummary: TrendSummary): HydratedCitationOutput[] {
  return trendSummary.citations.map((citation) => ({
    source: citation.source,
    url: citation.url,
    date: citation.date,
    finding: citation.finding,
    images: citation.images
      .filter((image) => image.inspection?.ok && image.url)
      .map((image) => ({
        url: image.inspection?.finalUrl || image.url || "",
        source_page: image.source_page,
        from_citation_page: image.from_citation_page,
        why_relevant: image.why_relevant,
        inspection: {
          ok: image.inspection?.ok ?? false,
          status: image.inspection?.status ?? null,
          contentType: image.inspection?.contentType ?? null,
          width: image.inspection?.width ?? null,
          height: image.inspection?.height ?? null,
          strongVerified: image.inspection?.strongVerified ?? false,
          provenanceExact: image.inspection?.provenanceExact ?? false,
          provenancePath: image.inspection?.provenancePath ?? false,
          finalUrl: image.inspection?.finalUrl ?? null,
        },
      })),
  }));
}

export function buildHydratedOutputFromSummary(
  summary: ValidationSummary
): HydratedTrendOutput[] {
  return summary.trendSummaries.map((trendSummary) => ({
    trend_name: trendSummary.trend_name,
    hero_image: trendSummary.hero_image
      ? {
          url: trendSummary.hero_image.url,
          source_page: trendSummary.hero_image.source_page,
          citation_url: trendSummary.hero_image.citation_url,
          source: trendSummary.hero_image.source,
          date: trendSummary.hero_image.date,
          why_relevant: trendSummary.hero_image.why_relevant,
          inspection: {
            ok: trendSummary.hero_image.inspection.ok,
            status: trendSummary.hero_image.inspection.status,
            contentType: trendSummary.hero_image.inspection.contentType,
            width: trendSummary.hero_image.inspection.width,
            height: trendSummary.hero_image.inspection.height,
            strongVerified: trendSummary.hero_image.inspection.strongVerified,
            provenanceExact: trendSummary.hero_image.inspection.provenanceExact,
            provenancePath: trendSummary.hero_image.inspection.provenancePath,
            finalUrl: trendSummary.hero_image.inspection.finalUrl,
          },
        }
      : null,
    evidence: buildHydratedCitationOutput(trendSummary),
  }));
}

function buildMissingCitationPayloads(
  seedTrends: SeedTrend[],
  missingCitationKeys: Set<string>
): Array<{ id: string; payload: unknown; trendNames: string[] }> {
  const items: Array<{ id: string; payload: unknown; trendNames: string[] }> = [];
  for (const trend of seedTrends) {
    for (const citation of trend.evidence ?? []) {
      const key = `${trend.trend_name}::${citation.url}`;
      if (!missingCitationKeys.has(key)) continue;
      items.push({
        id: key,
        trendNames: [trend.trend_name],
        payload: [
          {
            trend_name: trend.trend_name,
            summary: trend.summary,
            evidence: [
              {
                source: citation.source,
                url: citation.url,
                date: citation.date,
                finding: citation.finding,
              },
            ],
          },
        ],
      });
    }
  }
  return items;
}

export async function runClaudeAgentSdkPrompt(args: {
  prompt: string;
  model: string;
  clientApp: string;
}): Promise<PromptRunResult> {
  const started = performance.now();
  const result = await runClaudeViaCli({
    prompt: args.prompt,
    model: args.model,
    allowedTools: ["WebSearch", "WebFetch"],
    env: buildClaudeAgentSdkEnv(args.clientApp),
    maxBudgetUsd: 3,
  });
  const resultRecord = result as { errors?: string[]; result?: string };
  if (result.is_error) {
    throw new Error(
      `Claude Agent SDK playground run failed: ${
        Array.isArray(resultRecord.errors) && resultRecord.errors.length > 0
          ? resultRecord.errors.join("; ")
          : "unknown error"
      }`
    );
  }
  const outputText =
    resultRecord.result ??
    (result as { last_assistant_message?: string }).last_assistant_message ??
    "";

  return {
    latencyMs: Math.round(performance.now() - started),
    outputText,
    parsed: parseJsonFromText(outputText),
    stopReason: (result as { stop_reason?: string }).stop_reason ?? null,
    estimatedCostUsd:
      (result as { total_cost_usd?: number }).total_cost_usd ?? null,
    usage: (result as { usage?: unknown }).usage,
  };
}

export async function runAnthropicWebFetchPrompt(args: {
  prompt: string;
  model: string;
}): Promise<PromptRunResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY is required for web_fetch repair.");
  }

  const started = performance.now();
  const client = new Anthropic({ apiKey });
  const stream = await client.messages.stream({
    model: args.model,
    max_tokens: 12_000,
    messages: [{ role: "user", content: args.prompt }],
    tools: [
      {
        type: "web_fetch_20260209",
        name: "web_fetch",
      } as unknown as Anthropic.Tool,
    ],
  });

  let text = "";
  stream.on("text", (delta) => {
    text += delta;
  });

  const finalMessage = await stream.finalMessage();
  const outputText =
    (finalMessage.content ?? [])
      .filter((block): block is Anthropic.TextBlock => block?.type === "text")
      .map((block) => block.text ?? "")
      .join("\n")
      .trim() || text.trim();

  const usage = finalMessage.usage;
  const estimatedCostUsd = usage
    ? (usage.input_tokens / 1_000_000) * 3 +
      (usage.output_tokens / 1_000_000) * 15 +
      (usage.server_tool_use?.web_fetch_requests ?? 0) * 0.01
    : null;

  return {
    latencyMs: Math.round(performance.now() - started),
    outputText,
    parsed: parseJsonFromText(outputText),
    stopReason: finalMessage.stop_reason ?? null,
    estimatedCostUsd,
    usage,
  };
}

export async function runWholeHydrationStage(args: {
  seedTrends: SeedTrend[];
  promptTemplate: string;
  model: string;
}): Promise<HydrationStageExecutionResult> {
  const promptText = renderHydrationPromptTemplate(
    args.promptTemplate,
    args.seedTrends
  );
  const response = await runClaudeAgentSdkPrompt({
    prompt: promptText,
    model: args.model,
    clientApp: "innate-agent-research-playground-hydration/0.1",
  });
  const summary = await validateHydration({
    parsed: response.parsed,
    seedTrends: args.seedTrends,
  });
  return {
    stageId: "whole-agent",
    label: "Whole JSON Hydration",
    promptText,
    outputText: response.outputText,
    parsed: response.parsed,
    summary,
    estimatedCostUsd: response.estimatedCostUsd,
  };
}

export async function runRepairHydrationStages(args: {
  seedTrends: SeedTrend[];
  currentSummary: ValidationSummary;
  repairPromptTemplate: string;
  model: string;
  repairOrder: PlaygroundRepairStep[];
}): Promise<HydrationStageExecutionResult[]> {
  const stages: HydrationStageExecutionResult[] = [];
  let summary = args.currentSummary;

  for (const repairStep of args.repairOrder) {
    const missing = collectMissingCitationKeys(summary);
    if (missing.size === 0) break;

    const items = buildMissingCitationPayloads(args.seedTrends, missing);
    let merged: ValidationSummary = {
      totalImages: 0,
      validImages: 0,
      strongVerifiedImages: 0,
      citationsWithValidImage: 0,
      citationsWithStrongImage: 0,
      totalTrends: args.seedTrends.length,
      totalCitations: args.seedTrends.reduce(
        (total, trend) => total + trend.evidence.length,
        0
      ),
      trendsWithHeroImage: 0,
      trendSummaries: [],
    };
    const stagePromptTexts: string[] = [];
    const stageOutputs: string[] = [];
    let stageEstimatedCostUsd = 0;

    for (const item of items) {
      const promptText = renderHydrationPromptTemplate(
        args.repairPromptTemplate,
        item.payload
      );
      stagePromptTexts.push(`### ${item.id}\n\n${promptText}`);
      const response =
        repairStep === "agent"
          ? await runClaudeAgentSdkPrompt({
              prompt: promptText,
              model: args.model,
              clientApp:
                "innate-agent-research-playground-hydration-repair/0.1",
            })
          : await runAnthropicWebFetchPrompt({
              prompt: promptText,
              model: args.model,
            });
      stageOutputs.push(`### ${item.id}\n\n${response.outputText}`);
      stageEstimatedCostUsd += response.estimatedCostUsd ?? 0;
      const itemSummary = await validateHydration({
        parsed: response.parsed,
        seedTrends: args.seedTrends.filter((trend) =>
          item.trendNames.includes(trend.trend_name)
        ),
      });
      merged = mergeValidationSummaries(merged, itemSummary);
    }

    summary = mergeValidationSummaries(summary, merged);
    stages.push({
      stageId: `repair-${repairStep}`,
      label:
        repairStep === "agent"
          ? "Strict SDK Repair"
          : "WebFetch Fallback Repair",
      promptText: stagePromptTexts.join("\n\n"),
      outputText: stageOutputs.join("\n\n"),
      parsed: summary,
      summary,
      estimatedCostUsd: stageEstimatedCostUsd || null,
    });
  }

  return stages;
}
