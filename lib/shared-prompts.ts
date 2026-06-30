import { readFileSync, statSync } from "fs";
import path from "path";
import { hashPrompt, writeJSON } from "@/lib/data";

/**
 * Shared prompt building blocks used by every Home/Beauty Agent SDK
 * category section:
 *  - the brand master context prompt (data/prompts/shared-master-prompt.json)
 *  - the per-hub JSON output contracts
 *    (outputFormatInstructions in {home,beauty}-agent-sdk-prompts.json)
 *
 * These were previously imported statically (baked in at build time).
 * This module reads them dynamically with an mtime cache so admin edits
 * take effect at the next generation without a rebuild, and provides a
 * validated save path with append-only history and restore.
 */

export type SharedPromptHub = "home" | "beauty";

export interface SharedPrompts {
  homeMasterPrompt: string;
  beautyMasterPrompt: string;
  homeOutputFormat: string;
  beautyOutputFormat: string;
}

export interface SharedPromptHistoryEntry {
  id: string;
  /** s0, s1, s2, ... */
  version: string;
  homeMasterPrompt: string;
  beautyMasterPrompt: string;
  homeOutputFormat: string;
  beautyOutputFormat: string;
  homeMasterPromptHash: string;
  beautyMasterPromptHash: string;
  homeOutputFormatHash: string;
  beautyOutputFormatHash: string;
  /** Legacy fields kept so pre-split snapshots remain readable/restorable. */
  masterPrompt?: string;
  masterPromptHash?: string;
  changedAtUtc: string;
  changedBy: "admin-shared-prompts";
  changeType: "baseline" | "publish" | "restore";
  note?: string;
  restoredFromHistoryId?: string;
}

// SHARED_PROMPTS_DIR is a test-only escape hatch so unit tests can run
// against fixture files instead of the real production prompt data.
function promptsDir(): string {
  return process.env.SHARED_PROMPTS_DIR || path.join(process.cwd(), "data", "prompts");
}

function masterPromptFile(): string {
  return path.join(promptsDir(), "shared-master-prompt.json");
}

function historyFile(): string {
  return path.join(promptsDir(), "shared-prompt-history.json");
}

function hubPromptsFile(hub: SharedPromptHub): string {
  return path.join(promptsDir(), `${hub}-agent-sdk-prompts.json`);
}

// ── Dynamic cached reads ────────────────────────────────────────────

interface CacheEntry {
  mtimeMs: number;
  json: Record<string, unknown>;
}

const fileCache = new Map<string, CacheEntry>();

function readJsonCached(filePath: string): Record<string, unknown> {
  const mtimeMs = statSync(filePath).mtimeMs;
  const cached = fileCache.get(filePath);
  if (cached && cached.mtimeMs === mtimeMs) return cached.json;
  const json = JSON.parse(readFileSync(filePath, "utf-8")) as Record<string, unknown>;
  fileCache.set(filePath, { mtimeMs, json });
  return json;
}

function masterPromptKey(hub: SharedPromptHub): "homeSystemPrompt" | "beautySystemPrompt" {
  return hub === "home" ? "homeSystemPrompt" : "beautySystemPrompt";
}

/** The hub-specific brand master context prompt used by Agent SDK category sections. */
export function sharedMasterPrompt(hub: SharedPromptHub = "home"): string {
  const json = readJsonCached(masterPromptFile());
  const value = json[masterPromptKey(hub)] ?? json.systemPrompt;
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(
      `shared-master-prompt.json is missing a ${masterPromptKey(hub)} or systemPrompt string.`
    );
  }
  return value;
}

/** The JSON output contract for a hub's Agent SDK category sections. */
export function agentSdkOutputFormatInstructions(hub: SharedPromptHub): string {
  const value = readJsonCached(hubPromptsFile(hub)).outputFormatInstructions;
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${hub}-agent-sdk-prompts.json is missing outputFormatInstructions.`);
  }
  return value;
}

export function getSharedPrompts(): SharedPrompts {
  return {
    homeMasterPrompt: sharedMasterPrompt("home"),
    beautyMasterPrompt: sharedMasterPrompt("beauty"),
    homeOutputFormat: agentSdkOutputFormatInstructions("home"),
    beautyOutputFormat: agentSdkOutputFormatInstructions("beauty"),
  };
}

// ── Validation ──────────────────────────────────────────────────────

const MAX_PROMPT_CHARS = 100_000;

/**
 * Server-side guardrails mirroring lib/__tests__/prompt-system-contract.test.ts:
 * a publish must never strip the system identity or the output contract marker.
 */
export function validateSharedPrompts(next: SharedPrompts): string[] {
  const errors: string[] = [];
  const checks: Array<[string, string, string]> = [
    ["Home master prompt", next.homeMasterPrompt, "Innate AI Trend Intelligence System"],
    ["Beauty master prompt", next.beautyMasterPrompt, "Innate AI Trend Intelligence System"],
    ["Home output contract", next.homeOutputFormat, "OUTPUT FORMAT"],
    ["Beauty output contract", next.beautyOutputFormat, "OUTPUT FORMAT"],
  ];
  for (const [label, value, requiredPhrase] of checks) {
    if (!value.trim()) {
      errors.push(`${label} must not be empty.`);
      continue;
    }
    if (value.length > MAX_PROMPT_CHARS) {
      errors.push(`${label} exceeds ${MAX_PROMPT_CHARS.toLocaleString()} characters.`);
    }
    if (!value.includes(requiredPhrase)) {
      errors.push(
        `${label} must keep the phrase "${requiredPhrase}" — it anchors the production prompt contract.`
      );
    }
  }
  return errors;
}

// ── History ─────────────────────────────────────────────────────────

function normalizeHistoryEntry(
  entry: SharedPromptHistoryEntry | (Record<string, unknown> & { id?: string })
): SharedPromptHistoryEntry {
  const legacyMaster =
    typeof entry.masterPrompt === "string" ? entry.masterPrompt : "";
  const homeMasterPrompt =
    typeof entry.homeMasterPrompt === "string"
      ? entry.homeMasterPrompt
      : legacyMaster;
  const beautyMasterPrompt =
    typeof entry.beautyMasterPrompt === "string"
      ? entry.beautyMasterPrompt
      : legacyMaster;
  const homeOutputFormat =
    typeof entry.homeOutputFormat === "string" ? entry.homeOutputFormat : "";
  const beautyOutputFormat =
    typeof entry.beautyOutputFormat === "string" ? entry.beautyOutputFormat : "";

  return {
    ...(entry as SharedPromptHistoryEntry),
    homeMasterPrompt,
    beautyMasterPrompt,
    homeOutputFormat,
    beautyOutputFormat,
    homeMasterPromptHash:
      typeof entry.homeMasterPromptHash === "string"
        ? entry.homeMasterPromptHash
        : hashPrompt(homeMasterPrompt),
    beautyMasterPromptHash:
      typeof entry.beautyMasterPromptHash === "string"
        ? entry.beautyMasterPromptHash
        : hashPrompt(beautyMasterPrompt),
    homeOutputFormatHash:
      typeof entry.homeOutputFormatHash === "string"
        ? entry.homeOutputFormatHash
        : hashPrompt(homeOutputFormat),
    beautyOutputFormatHash:
      typeof entry.beautyOutputFormatHash === "string"
        ? entry.beautyOutputFormatHash
        : hashPrompt(beautyOutputFormat),
    masterPrompt: legacyMaster || homeMasterPrompt,
    masterPromptHash:
      typeof entry.masterPromptHash === "string"
        ? entry.masterPromptHash
        : hashPrompt(legacyMaster || homeMasterPrompt),
  };
}

function readHistory(): SharedPromptHistoryEntry[] {
  try {
    const raw = readFileSync(historyFile(), "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? (parsed as Array<SharedPromptHistoryEntry | Record<string, unknown>>).map(
          normalizeHistoryEntry
        )
      : [];
  } catch {
    return [];
  }
}

export function listSharedPromptHistory(): SharedPromptHistoryEntry[] {
  // Newest first for display.
  return [...readHistory()].sort((a, b) => b.changedAtUtc.localeCompare(a.changedAtUtc));
}

export function getSharedPromptHistoryEntry(
  id: string
): SharedPromptHistoryEntry | null {
  return readHistory().find((entry) => entry.id === id) || null;
}

function buildEntry(
  snapshot: SharedPrompts,
  version: string,
  changeType: SharedPromptHistoryEntry["changeType"],
  note?: string,
  restoredFromHistoryId?: string
): SharedPromptHistoryEntry {
  return {
    id: `shared-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    version,
    homeMasterPrompt: snapshot.homeMasterPrompt,
    beautyMasterPrompt: snapshot.beautyMasterPrompt,
    homeOutputFormat: snapshot.homeOutputFormat,
    beautyOutputFormat: snapshot.beautyOutputFormat,
    homeMasterPromptHash: hashPrompt(snapshot.homeMasterPrompt),
    beautyMasterPromptHash: hashPrompt(snapshot.beautyMasterPrompt),
    homeOutputFormatHash: hashPrompt(snapshot.homeOutputFormat),
    beautyOutputFormatHash: hashPrompt(snapshot.beautyOutputFormat),
    // Legacy mirror for older tools that still display a single master prompt.
    masterPrompt: snapshot.homeMasterPrompt,
    masterPromptHash: hashPrompt(snapshot.homeMasterPrompt),
    changedAtUtc: new Date().toISOString(),
    changedBy: "admin-shared-prompts",
    changeType,
    note: note?.trim() || undefined,
    restoredFromHistoryId,
  };
}

// ── Save / restore ──────────────────────────────────────────────────

async function writePromptFiles(next: SharedPrompts): Promise<void> {
  const current = getSharedPrompts();

  if (
    next.homeMasterPrompt !== current.homeMasterPrompt ||
    next.beautyMasterPrompt !== current.beautyMasterPrompt
  ) {
    const json = {
      ...readJsonCached(masterPromptFile()),
      // Legacy fallback: old running code sees the Home master until rebuilt.
      systemPrompt: next.homeMasterPrompt,
      homeSystemPrompt: next.homeMasterPrompt,
      beautySystemPrompt: next.beautyMasterPrompt,
    };
    await writeJSON(masterPromptFile(), json);
  }
  for (const hub of ["home", "beauty"] as const) {
    const nextFormat = hub === "home" ? next.homeOutputFormat : next.beautyOutputFormat;
    if (nextFormat !== agentSdkOutputFormatInstructions(hub)) {
      const json = {
        ...readJsonCached(hubPromptsFile(hub)),
        outputFormatInstructions: nextFormat,
      };
      await writeJSON(hubPromptsFile(hub), json);
    }
  }
  fileCache.clear();
}

/**
 * Publish new shared prompt texts. Ensures a baseline history entry exists
 * for the pre-change state, validates the new texts, writes only the files
 * whose content changed, and appends an append-only history entry.
 */
export async function publishSharedPrompts(args: {
  homeMasterPrompt: string;
  beautyMasterPrompt: string;
  homeOutputFormat: string;
  beautyOutputFormat: string;
  note?: string;
}): Promise<SharedPromptHistoryEntry> {
  const next: SharedPrompts = {
    homeMasterPrompt: args.homeMasterPrompt,
    beautyMasterPrompt: args.beautyMasterPrompt,
    homeOutputFormat: args.homeOutputFormat,
    beautyOutputFormat: args.beautyOutputFormat,
  };

  const errors = validateSharedPrompts(next);
  if (errors.length > 0) {
    throw new Error(errors.join(" "));
  }

  const current = getSharedPrompts();
  if (
    next.homeMasterPrompt === current.homeMasterPrompt &&
    next.beautyMasterPrompt === current.beautyMasterPrompt &&
    next.homeOutputFormat === current.homeOutputFormat &&
    next.beautyOutputFormat === current.beautyOutputFormat
  ) {
    throw new Error("No changes to publish — all texts match the live versions.");
  }

  const history = readHistory();
  const entries: SharedPromptHistoryEntry[] = [...history];
  if (entries.length === 0) {
    entries.push(buildEntry(current, "s0", "baseline", "Pre-edit baseline snapshot"));
  }

  await writePromptFiles(next);

  const entry = buildEntry(next, `s${entries.length}`, "publish", args.note);
  entries.push(entry);
  await writeJSON(historyFile(), entries);
  return entry;
}

/** Restore a historical snapshot as the live shared prompts. */
export async function restoreSharedPrompts(args: {
  historyId: string;
  note?: string;
}): Promise<SharedPromptHistoryEntry> {
  const target = getSharedPromptHistoryEntry(args.historyId);
  if (!target) {
    throw new Error("Shared prompt history entry not found.");
  }
  const snapshot: SharedPrompts = {
    homeMasterPrompt: target.homeMasterPrompt,
    beautyMasterPrompt: target.beautyMasterPrompt,
    homeOutputFormat: target.homeOutputFormat,
    beautyOutputFormat: target.beautyOutputFormat,
  };
  const errors = validateSharedPrompts(snapshot);
  if (errors.length > 0) {
    throw new Error(`Refusing to restore an invalid snapshot: ${errors.join(" ")}`);
  }

  await writePromptFiles(snapshot);

  const entries = readHistory();
  const entry = buildEntry(
    snapshot,
    `s${entries.length}`,
    "restore",
    args.note,
    target.id
  );
  entries.push(entry);
  await writeJSON(historyFile(), entries);
  return entry;
}
