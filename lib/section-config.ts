import path from "path";
import { existsSync } from "fs";
import { readJSON, writeJSON } from "@/lib/data";

export type SectionConfigSurface = "hub" | "deep-dive";
export type SectionConfigCategory =
  | "home-overview"
  | "beauty-overview"
  | "beauty-skin-body"
  | "home"
  | "beauty";

export interface SectionConfigScope {
  surface: SectionConfigSurface;
  category: SectionConfigCategory;
  sectionKey: string;
}

export interface SectionGenerationConfig {
  promptOverride?: string;
  sourceGroups?: string[];
  updatedAtUtc: string;
}

type SectionConfigStore = Record<string, SectionGenerationConfig>;

const SECTION_CONFIG_PATH = path.join(
  process.cwd(),
  "data",
  "prompts",
  "section-configs.json"
);

function normalizeSourceGroups(sourceGroups?: string[]): string[] | undefined {
  if (!sourceGroups || sourceGroups.length === 0) {
    return undefined;
  }

  const normalized = [...new Set(sourceGroups.map((item) => item.trim()).filter(Boolean))];
  return normalized.length > 0 ? normalized : undefined;
}

function normalizePromptOverride(promptOverride?: string): string | undefined {
  const trimmed = promptOverride?.trim();
  return trimmed ? trimmed : undefined;
}

function buildSectionConfigKey(scope: SectionConfigScope): string {
  return `${scope.surface}:${scope.category}:${scope.sectionKey}`;
}

async function readStore(): Promise<SectionConfigStore> {
  if (!existsSync(SECTION_CONFIG_PATH)) {
    return {};
  }
  return readJSON<SectionConfigStore>(SECTION_CONFIG_PATH);
}

export async function getSectionGenerationConfig(
  scope: SectionConfigScope
): Promise<SectionGenerationConfig | null> {
  const store = await readStore();
  const existing = store[buildSectionConfigKey(scope)];
  if (!existing) {
    return null;
  }

  return {
    promptOverride: normalizePromptOverride(existing.promptOverride),
    sourceGroups: normalizeSourceGroups(existing.sourceGroups),
    updatedAtUtc: existing.updatedAtUtc,
  };
}

export async function saveSectionGenerationConfig(
  scope: SectionConfigScope,
  updates: {
    promptOverride?: string;
    sourceGroups?: string[];
  }
): Promise<SectionGenerationConfig> {
  const store = await readStore();
  const key = buildSectionConfigKey(scope);

  const nextConfig: SectionGenerationConfig = {
    promptOverride: normalizePromptOverride(updates.promptOverride),
    sourceGroups: normalizeSourceGroups(updates.sourceGroups),
    updatedAtUtc: new Date().toISOString(),
  };

  store[key] = nextConfig;
  await writeJSON(SECTION_CONFIG_PATH, store);
  return nextConfig;
}
