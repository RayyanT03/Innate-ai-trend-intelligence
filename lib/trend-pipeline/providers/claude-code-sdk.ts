import fs from "fs";
import path from "path";
import { z } from "zod";
import type {
  TrendPipelineArtifactEnvelope,
  TrendPipelineArtifactKind,
  TrendPipelineProvider,
} from "@/lib/trend-pipeline/types";
import { generateClaudeAgentSdkHomeSustainedSection } from "@/lib/trend-pipeline/providers/claude-agent-sdk-home-sustained";
import { generateClaudeAgentSdkHomeCategorySection } from "@/lib/trend-pipeline/providers/claude-agent-sdk-home-categories";
import {
  generateClaudeAgentSdkBeautySection,
  BEAUTY_SKIN_BODY_SECTION_KEYS,
} from "@/lib/trend-pipeline/providers/claude-agent-sdk-beauty";
import { generateClaudeAgentSdkBeautyCategorySection } from "@/lib/trend-pipeline/providers/claude-agent-sdk-beauty-categories";
import { isHomeAgentSdkSectionId } from "@/lib/home-agent-sdk-categories";
import { isBeautyAgentSdkSectionId } from "@/lib/beauty-agent-sdk-categories";

const ArtifactEnvelopeSchema = z.object({
  version: z.literal(1),
  provider: z.literal("claude-code-sdk"),
  kind: z.enum([
    "hub-section-generation",
    "hub-section-hydration",
    "deep-dive-section-generation",
    "deep-dive-generation",
    "deep-dive-hydration",
  ]),
  category: z.string().min(1),
  entityKey: z.string().min(1),
  generatedAtUtc: z.string().min(1),
  model: z.string().optional(),
  promptHash: z.string().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  payload: z.unknown(),
});

export interface ClaudeCodeSdkCommandOptions {
  prompt: string;
  jsonSchema: string;
  model?: string;
  effort?: "low" | "medium" | "high" | "max";
  maxTurns?: number;
  maxBudgetUsd?: number;
  cwd?: string;
}

export interface ClaudeCodeSdkCommand {
  command: string;
  args: string[];
  cwd?: string;
}

function getArtifactRoot(): string {
  return (
    process.env.CLAUDE_CODE_TREND_ARTIFACT_ROOT ||
    path.join(process.cwd(), "data", "pipeline-artifacts", "claude-code-sdk")
  );
}

export function getClaudeCodeArtifactPath(
  kind: TrendPipelineArtifactKind,
  category: string,
  entityKey: string
): string {
  return path.join(getArtifactRoot(), kind, category, `${entityKey}.json`);
}

export function buildClaudeCodeSdkPrintCommand(
  options: ClaudeCodeSdkCommandOptions
): ClaudeCodeSdkCommand {
  const args = [
    "-p",
    options.prompt,
    "--output-format",
    "json",
    "--json-schema",
    options.jsonSchema,
  ];

  if (options.model) {
    args.push("--model", options.model);
  }
  if (options.effort) {
    args.push("--effort", options.effort);
  }
  if (typeof options.maxTurns === "number") {
    args.push("--max-turns", String(options.maxTurns));
  }
  if (typeof options.maxBudgetUsd === "number") {
    args.push("--max-budget-usd", options.maxBudgetUsd.toFixed(2));
  }

  // Route through the auth-mode wrapper so executed commands follow the
  // repo-wide CLAUDE_AGENT_SDK_AUTH_MODE switch (API key vs OAuth login).
  return {
    command: path.join(process.cwd(), "scripts", "claude-cli.sh"),
    args,
    cwd: options.cwd,
  };
}

function readArtifact<TPayload>(
  kind: TrendPipelineArtifactKind,
  category: string,
  entityKey: string
): TrendPipelineArtifactEnvelope<TPayload> {
  const artifactPath = getClaudeCodeArtifactPath(kind, category, entityKey);
  if (!fs.existsSync(artifactPath)) {
    throw new Error(
      `Claude Code SDK artifact not found for ${kind}/${category}/${entityKey} at ${artifactPath}`
    );
  }

  const raw = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
  return ArtifactEnvelopeSchema.parse(raw) as TrendPipelineArtifactEnvelope<TPayload>;
}

export const claudeCodeSdkProvider: TrendPipelineProvider = {
  name: "claude-code-sdk",
  async generateHubSection(request) {
    if (request.sourceCategory === "home" && request.sectionId === "sustained") {
      return generateClaudeAgentSdkHomeSustainedSection(request);
    }
    if (
      request.sourceCategory === "home" &&
      isHomeAgentSdkSectionId(request.sectionId)
    ) {
      return generateClaudeAgentSdkHomeCategorySection(request);
    }
    if (
      request.sourceCategory === "beauty" &&
      isBeautyAgentSdkSectionId(request.sectionId)
    ) {
      return generateClaudeAgentSdkBeautyCategorySection(request);
    }
    if (
      request.sourceCategory === "beauty" &&
      (BEAUTY_SKIN_BODY_SECTION_KEYS as readonly string[]).includes(request.sectionId)
    ) {
      return generateClaudeAgentSdkBeautySection(request);
    }
    return readArtifact("hub-section-generation", request.sourceCategory, request.sectionId)
      .payload as Awaited<ReturnType<TrendPipelineProvider["generateHubSection"]>>;
  },
  async generateDeepDiveSection(request) {
    return readArtifact(
      "deep-dive-section-generation",
      request.category,
      request.sectionKey
    ).payload as Awaited<ReturnType<TrendPipelineProvider["generateDeepDiveSection"]>>;
  },
  async generateDeepDive(request) {
    return readArtifact("deep-dive-generation", request.category, request.slug)
      .payload as Awaited<ReturnType<TrendPipelineProvider["generateDeepDive"]>>;
  },
};
