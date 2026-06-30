import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildClaudeCodeSdkPrintCommand,
  claudeCodeSdkProvider,
  getClaudeCodeArtifactPath,
} from "@/lib/trend-pipeline/providers/claude-code-sdk";
import {
  DEFAULT_TREND_PIPELINE_PROVIDER,
  getTrendPipelineProvider,
  resolveTrendPipelineProviderName,
} from "@/lib/trend-pipeline/provider-registry";

const ORIGINAL_ARTIFACT_ROOT = process.env.CLAUDE_CODE_TREND_ARTIFACT_ROOT;
const ORIGINAL_PROVIDER = process.env.TREND_PIPELINE_PROVIDER;

afterEach(() => {
  if (ORIGINAL_ARTIFACT_ROOT === undefined) {
    delete process.env.CLAUDE_CODE_TREND_ARTIFACT_ROOT;
  } else {
    process.env.CLAUDE_CODE_TREND_ARTIFACT_ROOT = ORIGINAL_ARTIFACT_ROOT;
  }

  if (ORIGINAL_PROVIDER === undefined) {
    delete process.env.TREND_PIPELINE_PROVIDER;
  } else {
    process.env.TREND_PIPELINE_PROVIDER = ORIGINAL_PROVIDER;
  }
});

describe("trend pipeline provider registry", () => {
  it("resolves the runtime provider by default", () => {
    delete process.env.TREND_PIPELINE_PROVIDER;
    expect(resolveTrendPipelineProviderName()).toBe(
      DEFAULT_TREND_PIPELINE_PROVIDER
    );
    expect(getTrendPipelineProvider().name).toBe("runtime-current-brain");
  });

  it("rejects unknown provider names", () => {
    expect(() => resolveTrendPipelineProviderName("not-a-provider")).toThrow(
      /Unknown trend pipeline provider/
    );
  });
});

describe("Claude Code SDK scaffold", () => {
  it("builds a Claude print-mode command with structured-json flags", () => {
    const command = buildClaudeCodeSdkPrintCommand({
      prompt: "Generate a hub section",
      jsonSchema: '{"type":"object"}',
      model: "sonnet",
      effort: "high",
      maxTurns: 6,
      maxBudgetUsd: 4,
      cwd: "/tmp/project",
    });

    expect(command.command).toBe(
      path.join(process.cwd(), "scripts", "claude-cli.sh")
    );
    expect(command.cwd).toBe("/tmp/project");
    expect(command.args).toEqual([
      "-p",
      "Generate a hub section",
      "--output-format",
      "json",
      "--json-schema",
      '{"type":"object"}',
      "--model",
      "sonnet",
      "--effort",
      "high",
      "--max-turns",
      "6",
      "--max-budget-usd",
      "4.00",
    ]);
  });

  it("loads a disk artifact through the scaffolded provider", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "claude-trend-artifacts-"));
    process.env.CLAUDE_CODE_TREND_ARTIFACT_ROOT = root;

    const artifactPath = getClaudeCodeArtifactPath(
      "deep-dive-generation",
      "home",
      "quiet-luxury"
    );
    fs.mkdirSync(path.dirname(artifactPath), { recursive: true });
    fs.writeFileSync(
      artifactPath,
      JSON.stringify(
        {
          version: 1,
          provider: "claude-code-sdk",
          kind: "deep-dive-generation",
          category: "home",
          entityKey: "quiet-luxury",
          generatedAtUtc: "2026-03-24T00:00:00.000Z",
          model: "claude-sonnet-4-6",
          promptHash: "artifact-hash",
          payload: {
            data: { title: "Quiet Luxury" },
            model: "claude-sonnet-4-6",
            promptHash: "artifact-hash",
          },
        },
        null,
        2
      ),
      "utf8"
    );

    const result = await claudeCodeSdkProvider.generateDeepDive({
      category: "home",
      slug: "quiet-luxury",
      trendName: "Quiet Luxury",
    });

    expect(result.model).toBe("claude-sonnet-4-6");
    expect(result.promptHash).toBe("artifact-hash");
    expect(result.data).toEqual({ title: "Quiet Luxury" });
  });
});
