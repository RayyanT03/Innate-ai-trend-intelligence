import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync } from "fs";
import { mkdir, readFile, rm, writeFile } from "fs/promises";
import path from "path";
import {
  getSectionGenerationConfig,
  saveSectionGenerationConfig,
} from "@/lib/section-config";

const CONFIG_PATH = path.join(
  process.cwd(),
  "data",
  "prompts",
  "section-configs.json"
);

let backup: string | null = null;

beforeEach(async () => {
  if (existsSync(CONFIG_PATH)) {
    backup = await readFile(CONFIG_PATH, "utf-8");
  } else {
    backup = null;
  }
});

afterEach(async () => {
  if (backup === null) {
    if (existsSync(CONFIG_PATH)) {
      await rm(CONFIG_PATH, { force: true });
    }
    return;
  }

  await mkdir(path.dirname(CONFIG_PATH), { recursive: true });
  await writeFile(CONFIG_PATH, backup, "utf-8");
});

describe("section-config store", () => {
  it("returns null when no config exists for scope", async () => {
    const result = await getSectionGenerationConfig({
      surface: "hub",
      category: "home-overview",
      sectionKey: "sustained",
    });

    expect(result).toBeNull();
  });

  it("normalizes and persists prompt/source-group settings", async () => {
    const saved = await saveSectionGenerationConfig(
      {
        surface: "hub",
        category: "beauty-overview",
        sectionKey: "emerging",
      },
      {
        promptOverride: "  Custom beauty prompt  ",
        sourceGroups: ["editorial", " trade-shows ", "editorial", ""],
      }
    );

    expect(saved.promptOverride).toBe("Custom beauty prompt");
    expect(saved.sourceGroups).toEqual(["editorial", "trade-shows"]);
    expect(saved.updatedAtUtc).toBeTruthy();

    const loaded = await getSectionGenerationConfig({
      surface: "hub",
      category: "beauty-overview",
      sectionKey: "emerging",
    });
    expect(loaded?.promptOverride).toBe("Custom beauty prompt");
    expect(loaded?.sourceGroups).toEqual(["editorial", "trade-shows"]);
  });

  it("supports clearing prompt/source groups by saving empty values", async () => {
    await saveSectionGenerationConfig(
      {
        surface: "deep-dive",
        category: "home",
        sectionKey: "marketDynamics",
      },
      {
        promptOverride: "temporary prompt",
        sourceGroups: ["editorial"],
      }
    );

    const cleared = await saveSectionGenerationConfig(
      {
        surface: "deep-dive",
        category: "home",
        sectionKey: "marketDynamics",
      },
      {
        promptOverride: "   ",
        sourceGroups: [],
      }
    );

    expect(cleared.promptOverride).toBeUndefined();
    expect(cleared.sourceGroups).toBeUndefined();
  });
});
