import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  agentSdkOutputFormatInstructions,
  getSharedPrompts,
  listSharedPromptHistory,
  publishSharedPrompts,
  restoreSharedPrompts,
  sharedMasterPrompt,
  validateSharedPrompts,
} from "@/lib/shared-prompts";

const BASE_HOME_MASTER =
  "You are the Innate AI Trend Intelligence System.\nBaseline home master context.";
const BASE_BEAUTY_MASTER =
  "You are the Innate AI Trend Intelligence System.\nBaseline beauty master context.";
const BASE_HOME_FORMAT = "OUTPUT FORMAT\nReturn a JSON array only (home).";
const BASE_BEAUTY_FORMAT = "OUTPUT FORMAT\nReturn a JSON array only (beauty).";

// Tricky characters that have historically broken prompt pipelines.
const TRICKY_SUFFIX =
  '\n\ttabbed "quotes" \\backslash\\ `ticks` ${tpl} {ph} émoji 🎨 trailing space ';

let dir: string;

function writeFixtures() {
  writeFileSync(
    path.join(dir, "shared-master-prompt.json"),
    JSON.stringify({ systemPrompt: BASE_HOME_MASTER, otherField: "preserved" }, null, 2)
  );
  writeFileSync(
    path.join(dir, "home-agent-sdk-prompts.json"),
    JSON.stringify(
      {
        outputFormatInstructions: BASE_HOME_FORMAT,
        subcategories: { "colour-aesthetics": { prompt: "category prompt" } },
      },
      null,
      2
    )
  );
  writeFileSync(
    path.join(dir, "beauty-agent-sdk-prompts.json"),
    JSON.stringify(
      { outputFormatInstructions: BASE_BEAUTY_FORMAT, subcategories: {} },
      null,
      2
    )
  );
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "shared-prompts-test-"));
  writeFixtures();
  process.env.SHARED_PROMPTS_DIR = dir;
});

afterEach(() => {
  delete process.env.SHARED_PROMPTS_DIR;
  rmSync(dir, { recursive: true, force: true });
});

describe("shared prompt loaders", () => {
  it("reads the master prompt and per-hub output contracts", () => {
    expect(sharedMasterPrompt()).toBe(BASE_HOME_MASTER);
    expect(sharedMasterPrompt("home")).toBe(BASE_HOME_MASTER);
    // Legacy single-master files feed both hubs until split fields are written.
    expect(sharedMasterPrompt("beauty")).toBe(BASE_HOME_MASTER);
    expect(agentSdkOutputFormatInstructions("home")).toBe(BASE_HOME_FORMAT);
    expect(agentSdkOutputFormatInstructions("beauty")).toBe(BASE_BEAUTY_FORMAT);
  });

  it("reads split Home and Beauty master prompts when present", () => {
    writeFileSync(
      path.join(dir, "shared-master-prompt.json"),
      JSON.stringify({
        systemPrompt: "legacy fallback",
        homeSystemPrompt: BASE_HOME_MASTER,
        beautySystemPrompt: BASE_BEAUTY_MASTER,
      })
    );
    expect(sharedMasterPrompt("home")).toBe(BASE_HOME_MASTER);
    expect(sharedMasterPrompt("beauty")).toBe(BASE_BEAUTY_MASTER);
  });

  it("picks up external file changes without a restart (mtime cache)", async () => {
    expect(sharedMasterPrompt()).toBe(BASE_HOME_MASTER);
    // mtime granularity can be coarse; wait so the rewrite changes mtimeMs.
    await new Promise((resolve) => setTimeout(resolve, 20));
    writeFileSync(
      path.join(dir, "shared-master-prompt.json"),
      JSON.stringify({ systemPrompt: BASE_HOME_MASTER + " v2" })
    );
    expect(sharedMasterPrompt()).toBe(BASE_HOME_MASTER + " v2");
  });
});

describe("validateSharedPrompts", () => {
  it("accepts valid texts", () => {
    expect(
      validateSharedPrompts({
        homeMasterPrompt: BASE_HOME_MASTER,
        beautyMasterPrompt: BASE_BEAUTY_MASTER,
        homeOutputFormat: BASE_HOME_FORMAT,
        beautyOutputFormat: BASE_BEAUTY_FORMAT,
      })
    ).toEqual([]);
  });

  it("rejects empty texts and missing contract anchors", () => {
    const errors = validateSharedPrompts({
      homeMasterPrompt: "missing the identity phrase",
      beautyMasterPrompt: BASE_BEAUTY_MASTER,
      homeOutputFormat: "",
      beautyOutputFormat: "no anchor here",
    });
    expect(errors.some((e) => e.includes("Innate AI Trend Intelligence System"))).toBe(true);
    expect(errors.some((e) => e.includes("must not be empty"))).toBe(true);
    expect(errors.some((e) => e.includes('"OUTPUT FORMAT"'))).toBe(true);
  });
});

describe("publishSharedPrompts", () => {
  it("round-trips tricky characters byte-for-byte and preserves sibling JSON fields", async () => {
    const newHomeMaster = BASE_HOME_MASTER + TRICKY_SUFFIX;
    const newBeautyMaster = BASE_BEAUTY_MASTER + TRICKY_SUFFIX;
    await publishSharedPrompts({
      homeMasterPrompt: newHomeMaster,
      beautyMasterPrompt: newBeautyMaster,
      homeOutputFormat: BASE_HOME_FORMAT,
      beautyOutputFormat: BASE_BEAUTY_FORMAT,
      note: "tricky test",
    });

    expect(sharedMasterPrompt("home")).toBe(newHomeMaster);
    expect(sharedMasterPrompt("beauty")).toBe(newBeautyMaster);
    const onDisk = JSON.parse(
      readFileSync(path.join(dir, "shared-master-prompt.json"), "utf-8")
    );
    expect(onDisk.systemPrompt).toBe(newHomeMaster);
    expect(onDisk.homeSystemPrompt).toBe(newHomeMaster);
    expect(onDisk.beautySystemPrompt).toBe(newBeautyMaster);
    // Sibling fields and untouched files must survive a publish.
    expect(onDisk.otherField).toBe("preserved");
    const homeJson = JSON.parse(
      readFileSync(path.join(dir, "home-agent-sdk-prompts.json"), "utf-8")
    );
    expect(homeJson.subcategories["colour-aesthetics"].prompt).toBe("category prompt");
  });

  it("writes a baseline entry before the first publish, then appends", async () => {
    await publishSharedPrompts({
      homeMasterPrompt: BASE_HOME_MASTER + " edited",
      beautyMasterPrompt: BASE_BEAUTY_MASTER + " edited",
      homeOutputFormat: BASE_HOME_FORMAT,
      beautyOutputFormat: BASE_BEAUTY_FORMAT,
      note: "first publish",
    });
    const history = listSharedPromptHistory();
    expect(history).toHaveLength(2);
    const versions = history.map((entry) => entry.version).sort();
    expect(versions).toEqual(["s0", "s1"]);
    const baseline = history.find((entry) => entry.changeType === "baseline")!;
    expect(baseline.homeMasterPrompt).toBe(BASE_HOME_MASTER);
    expect(baseline.beautyMasterPrompt).toBe(BASE_HOME_MASTER);
    const publish = history.find((entry) => entry.changeType === "publish")!;
    expect(publish.homeMasterPrompt).toBe(BASE_HOME_MASTER + " edited");
    expect(publish.beautyMasterPrompt).toBe(BASE_BEAUTY_MASTER + " edited");
    expect(publish.note).toBe("first publish");
  });

  it("rejects invalid publishes without touching files or history", async () => {
    await expect(
      publishSharedPrompts({
        homeMasterPrompt: "lost the identity",
        beautyMasterPrompt: BASE_BEAUTY_MASTER,
        homeOutputFormat: BASE_HOME_FORMAT,
        beautyOutputFormat: BASE_BEAUTY_FORMAT,
      })
    ).rejects.toThrow(/Innate AI Trend Intelligence System/);
    expect(sharedMasterPrompt()).toBe(BASE_HOME_MASTER);
    expect(listSharedPromptHistory()).toHaveLength(0);
  });

  it("rejects a no-op publish", async () => {
    await expect(
      publishSharedPrompts({
        homeMasterPrompt: BASE_HOME_MASTER,
        beautyMasterPrompt: BASE_HOME_MASTER,
        homeOutputFormat: BASE_HOME_FORMAT,
        beautyOutputFormat: BASE_BEAUTY_FORMAT,
      })
    ).rejects.toThrow(/No changes to publish/);
  });
});

describe("restoreSharedPrompts", () => {
  it("restores a historical snapshot byte-for-byte and appends a restore entry", async () => {
    const editedFormat = BASE_HOME_FORMAT + TRICKY_SUFFIX;
    await publishSharedPrompts({
      homeMasterPrompt: BASE_HOME_MASTER,
      beautyMasterPrompt: BASE_BEAUTY_MASTER,
      homeOutputFormat: editedFormat,
      beautyOutputFormat: BASE_BEAUTY_FORMAT,
      note: "edit home format",
    });
    expect(agentSdkOutputFormatInstructions("home")).toBe(editedFormat);

    const baseline = listSharedPromptHistory().find(
      (entry) => entry.changeType === "baseline"
    )!;
    const restored = await restoreSharedPrompts({
      historyId: baseline.id,
      note: "roll back",
    });

    expect(agentSdkOutputFormatInstructions("home")).toBe(BASE_HOME_FORMAT);
    expect(restored.changeType).toBe("restore");
    expect(restored.restoredFromHistoryId).toBe(baseline.id);
    expect(listSharedPromptHistory()).toHaveLength(3);
    // The live state object matches the restored snapshot exactly.
    expect(getSharedPrompts()).toEqual({
      homeMasterPrompt: BASE_HOME_MASTER,
      beautyMasterPrompt: BASE_HOME_MASTER,
      homeOutputFormat: BASE_HOME_FORMAT,
      beautyOutputFormat: BASE_BEAUTY_FORMAT,
    });
  });
});
