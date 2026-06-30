import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  PRODUCTION_PROVIDER_USAGES,
  getActiveNonAnthropicProductionUsages,
  summarizeProductionProviderInventory,
} from "@/lib/production-provider-inventory";

const PROMPT_FILES = [
  "data/prompts/beauty-overview.json",
  "data/prompts/beauty.json",
  "data/prompts/home-overview.json",
  "data/prompts/home.json",
] as const;

function readRepoFile(relativePath: string): string {
  return readFileSync(path.join(process.cwd(), relativePath), "utf8");
}

describe("production provider inventory", () => {
  it("flags active non-Anthropic production providers separately from admin tooling", () => {
    const activeIds = getActiveNonAnthropicProductionUsages().map(
      (usage) => usage.id
    );

    expect(activeIds).toEqual([
      "perplexity-image-sourcing",
      "perplexity-source-verification",
    ]);

    expect(activeIds).not.toContain("openai-structured-json-generation");
    expect(activeIds).not.toContain("openai-supplemental-evidence");
    expect(activeIds).not.toContain("google-gemini-image-provider");
    expect(activeIds).not.toContain("admin-llm-test-openai");
  });

  it("reports provider env status without exposing secret values", () => {
    const summary = summarizeProductionProviderInventory({
      OPENAI_API_KEY: "sk-prod-secret",
      ANTHROPIC_API_KEY: "anthropic-prod-secret",
      PERPLEXITY_API_KEY: "perplexity-prod-secret",
      GEMINI_API_KEY: "gemini-prod-secret",
      IMAGE_QUALITY_VERIFIER_ENABLED: "true",
    });

    expect(summary.missingActiveProductionEnvKeys).toEqual([]);
    expect(summary.activeNonAnthropicProductionIds).toEqual([
      "perplexity-image-sourcing",
      "perplexity-source-verification",
    ]);
    expect(summary.adminOrResearchNonAnthropicIds).toEqual([
      "admin-llm-test-openai",
      "admin-llm-test-perplexity",
      "admin-llm-test-google",
    ]);
    expect(summary.anthropicProductionIds).toEqual([
      "anthropic-incremental-refresh",
      "anthropic-agent-sdk-generation",
      "anthropic-structured-json-generation",
      "anthropic-supplemental-evidence",
    ]);

    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain("sk-prod-secret");
    expect(serialized).not.toContain("anthropic-prod-secret");
    expect(serialized).not.toContain("perplexity-prod-secret");
    expect(serialized).not.toContain("gemini-prod-secret");
  });

  it("pins current prompt defaults to Claude structured generation", () => {
    const claudePromptFiles = PROMPT_FILES.filter((promptFile) => {
      const payload = JSON.parse(readRepoFile(promptFile)) as { model?: string };
      return payload.model?.startsWith("claude-");
    });
    const openAiUsage = PRODUCTION_PROVIDER_USAGES.find(
      (usage) => usage.id === "openai-structured-json-generation"
    );
    const anthropicUsage = PRODUCTION_PROVIDER_USAGES.find(
      (usage) => usage.id === "anthropic-structured-json-generation"
    );

    expect(claudePromptFiles).toEqual([...PROMPT_FILES]);
    expect(openAiUsage?.defaultActive).toBe(false);
    expect(anthropicUsage?.callSites).toEqual(
      expect.arrayContaining([...PROMPT_FILES])
    );
  });

  it("pins the Perplexity image-sourcing default used by generated hubs and deep dives", () => {
    const source = readRepoFile("lib/image-sourcing.ts");

    expect(source).toMatch(
      /export async function sourceImagesForTrends[\s\S]*getImageProvider\("perplexity"\)/
    );
    expect(source).toMatch(
      /export async function sourceImagesForDeepDive[\s\S]*getImageProvider\("perplexity"\)/
    );
  });

  it("keeps migration actions attached to every active non-Anthropic production usage", () => {
    for (const usage of getActiveNonAnthropicProductionUsages()) {
      expect(usage.migrationStatus).toBe("non-anthropic-active");
      expect(usage.migrationAction).toEqual(expect.any(String));
      expect(usage.migrationAction?.length).toBeGreaterThan(40);
    }
  });
});
