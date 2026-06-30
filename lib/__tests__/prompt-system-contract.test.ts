import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

import { listPromptLabSections } from "@/lib/prompt-lab";
import { agentSdkOutputFormatInstructions } from "@/lib/shared-prompts";

interface SectionConfigStoreEntry {
  promptOverride?: string;
}

function readPromptJson<T>(fileName: string): T {
  return JSON.parse(
    readFileSync(path.join(process.cwd(), "data", "prompts", fileName), "utf-8")
  ) as T;
}

describe("production prompt system contract", () => {
  it("keeps hub category prompts on the shared master and labels theme prompts as self-contained", async () => {
    const sections = await listPromptLabSections();
    const categorySections = sections.filter((section) => section.sectionType === "category");
    const themeSections = sections.filter((section) => section.sectionType === "theme");

    expect(categorySections.length).toBeGreaterThan(0);
    expect(themeSections.length).toBeGreaterThan(0);

    for (const section of categorySections) {
      expect(section.promptParts.masterPrompt, `${section.hub}/${section.sectionId}`).toContain(
        "Innate AI Trend Intelligence System"
      );
      expect(section.promptParts.editablePrompt, `${section.hub}/${section.sectionId}`).not.toContain(
        "Innate AI Trend Intelligence System"
      );
      expect(section.promptParts.outputFormat, `${section.hub}/${section.sectionId}`).toContain(
        "OUTPUT FORMAT"
      );
    }

    for (const section of themeSections) {
      expect(section.promptParts.masterPrompt, `${section.hub}/${section.sectionId}`).toBeNull();
      expect(section.promptParts.editablePrompt, `${section.hub}/${section.sectionId}`).toContain("the brand");
      expect(section.promptParts.outputFormat, `${section.hub}/${section.sectionId}`).toContain(
        "JSON array"
      );
    }
  });

  it("stores section config overrides as editable fragments, not fully composed category prompts", () => {
    const sharedMaster = readPromptJson<{ systemPrompt: string }>(
      "shared-master-prompt.json"
    ).systemPrompt;
    const sectionConfigs = readPromptJson<Record<string, SectionConfigStoreEntry>>(
      "section-configs.json"
    );
    const categoryOutputContracts = [
      agentSdkOutputFormatInstructions("home").trim(),
      agentSdkOutputFormatInstructions("beauty").trim(),
    ];

    for (const [key, config] of Object.entries(sectionConfigs)) {
      const override = config.promptOverride || "";
      expect(override, key).not.toContain(sharedMaster);
      for (const outputContract of categoryOutputContracts) {
        expect(override, key).not.toContain(outputContract);
      }
    }
  });

  it("documents standalone legacy prompt families separately from the shared category master", () => {
    const sharedMaster = readPromptJson<{ systemPrompt: string }>(
      "shared-master-prompt.json"
    ).systemPrompt;
    const standaloneFiles = [
      "home-overview.json",
      "beauty-overview.json",
      "home.json",
      "beauty.json",
    ];

    for (const fileName of standaloneFiles) {
      const promptConfig = readPromptJson<{ systemPrompt: string }>(fileName);
      expect(promptConfig.systemPrompt, fileName).toContain("the brand");
      expect(promptConfig.systemPrompt, fileName).not.toBe(sharedMaster);
    }
  });
});
