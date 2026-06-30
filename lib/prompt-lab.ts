import { existsSync } from "fs";
import path from "path";
import { randomUUID } from "crypto";

import {
  getSectionGenerationConfig,
  saveSectionGenerationConfig,
  type SectionConfigCategory,
  type SectionConfigScope,
} from "@/lib/section-config";
import { hashPrompt, readJSON, writeJSON } from "@/lib/data";
import {
  getScheduledRefreshApiPath,
  getScheduledRefreshCategoryEngine,
  SCHEDULED_REFRESH_SECTIONS,
  type ScheduledRefreshCategoryEngine,
  type ScheduledRefreshHub,
  type ScheduledRefreshSection,
  type ScheduledRefreshSectionType,
} from "@/lib/scheduled-refresh";
import {
  getHomeAgentSdkCategoryConfig,
  isHomeAgentSdkSectionId,
} from "@/lib/home-agent-sdk-categories";
import {
  getBeautyAgentSdkCategoryConfig,
  isBeautyAgentSdkSectionId,
} from "@/lib/beauty-agent-sdk-categories";
import {
  agentSdkOutputFormatInstructions,
  sharedMasterPrompt,
} from "@/lib/shared-prompts";
import {
  loadThemePrompt,
  THEME_SYNTHESIS_OUTPUT_FORMAT_INSTRUCTIONS,
} from "@/lib/theme-synthesis";

export type PromptLabHub = ScheduledRefreshHub;
export type PromptLabSectionType = ScheduledRefreshSectionType;
export type PromptLabRunStatus = "publishable" | "clean-no-output" | "failed";
export type PromptLabPromptSource = "current" | "edited";
export type PromptLabHistoryChangeType = "baseline" | "publish" | "restore";

export interface PromptLabPromptParts {
  masterPrompt: string | null;
  masterPromptLabel: string;
  editablePrompt: string;
  editablePromptLabel: string;
  outputFormat: string;
  outputFormatLabel: string;
}

export interface PromptLabProcessSummary {
  route: string;
  mode: "incremental";
  refreshTrigger: "scheduled";
  dryRun: true;
  background: false;
  debug: true;
  engine: ScheduledRefreshCategoryEngine | null;
  providerLabel: string;
}

export interface PromptLabSectionManifest {
  hub: PromptLabHub;
  sectionId: string;
  sectionType: PromptLabSectionType;
  dashboardCategory: Extract<
    SectionConfigCategory,
    "home-overview" | "beauty-overview"
  >;
  sourceCategory: "home" | "beauty";
  title: string;
  subtitle: string;
  endpoint: string;
  engine: ScheduledRefreshCategoryEngine | null;
  sourceGroups: string[];
  currentPrompt: string;
  currentPromptHash: string;
  currentPromptSource: "default" | "production-override";
  defaultPrompt: string;
  defaultPromptHash: string;
  promptParts: PromptLabPromptParts;
  processSummary: PromptLabProcessSummary;
  configUpdatedAtUtc?: string;
}

export interface PromptLabCheck {
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

export interface PromptLabRunEvaluation {
  status: PromptLabRunStatus;
  publishable: boolean;
  outputCount: number;
  warningCount: number;
  errorCount: number;
  message: string;
  checks: PromptLabCheck[];
  blockingReasons: string[];
}

export interface PromptLabRun {
  id: string;
  createdAtUtc: string;
  hub: PromptLabHub;
  sectionId: string;
  sectionType: PromptLabSectionType;
  endpoint: string;
  engine: ScheduledRefreshCategoryEngine | null;
  sourceGroups: string[];
  prompt: string;
  promptHash: string;
  promptSource: PromptLabPromptSource;
  requestPayload: Record<string, unknown>;
  responseStatus: number;
  responseBody: unknown;
  evaluation: PromptLabRunEvaluation;
  publishedAtUtc?: string;
  publishedHistoryId?: string;
}

export interface PromptLabHistoryEntry {
  id: string;
  version: string;
  hub: PromptLabHub;
  sectionId: string;
  sectionType: PromptLabSectionType;
  prompt: string;
  promptHash: string;
  sourceGroups: string[];
  changedAtUtc: string;
  changedBy: "admin-prompt-lab";
  changeType: PromptLabHistoryChangeType;
  note?: string;
  runId?: string;
  restoredFromHistoryId?: string;
}

type PromptLabRunStore = PromptLabRun[];
type PromptLabHistoryStore = Record<string, PromptLabHistoryEntry[]>;

const PROMPT_LAB_RUNS_PATH = path.join(
  process.cwd(),
  "data",
  "prompts",
  "prompt-lab-runs.json"
);
const PROMPT_HISTORY_PATH = path.join(
  process.cwd(),
  "data",
  "prompts",
  "section-config-history.json"
);

function dashboardCategoryForHub(
  hub: PromptLabHub
): "home-overview" | "beauty-overview" {
  return hub === "home" ? "home-overview" : "beauty-overview";
}

function sourceCategoryForHub(hub: PromptLabHub): "home" | "beauty" {
  return hub;
}

function sectionConfigScope(
  section: Pick<PromptLabSectionManifest, "dashboardCategory" | "sectionId">
): SectionConfigScope {
  return {
    surface: "hub",
    category: section.dashboardCategory,
    sectionKey: section.sectionId,
  };
}

function historyKey(hub: PromptLabHub, sectionId: string): string {
  return `${hub}:${sectionId}`;
}

function normalizePrompt(prompt: string): string {
  return prompt.trim();
}

function sameStringArray(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((item, index) => item === right[index]);
}

function providerLabelFor(
  sectionType: PromptLabSectionType,
  engine: ScheduledRefreshCategoryEngine | null
): string {
  if (sectionType === "theme") {
    return "Claude web response streaming";
  }
  if (engine === "sdk") {
    return "Claude Agent SDK rollback";
  }
  return "Claude web response streaming";
}

function titleFromId(sectionId: string): string {
  return sectionId
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

async function getDefaultPromptParts(
  section: ScheduledRefreshSection
): Promise<{
  title: string;
  subtitle: string;
  defaultPrompt: string;
  parts: PromptLabPromptParts;
}> {
  if (section.type === "theme") {
    const defaultPrompt = await loadThemePrompt(section.hub);
    return {
      title:
        section.sectionId === "sustained-themes"
          ? "Sustained Themes"
          : "Emerging Themes",
      subtitle: "Theme synthesis from current category cards",
      defaultPrompt,
      parts: {
        masterPrompt: null,
        masterPromptLabel: "Shared Master Prompt",
        editablePrompt: defaultPrompt,
        editablePromptLabel: "Theme Synthesis Prompt",
        outputFormat: THEME_SYNTHESIS_OUTPUT_FORMAT_INSTRUCTIONS,
        outputFormatLabel: "JSON Output Contract",
      },
    };
  }

  if (section.hub === "home" && isHomeAgentSdkSectionId(section.sectionId)) {
    const category = getHomeAgentSdkCategoryConfig(section.sectionId);
    return {
      title: category.sectionTitle,
      subtitle: category.sectionSubtitle,
      defaultPrompt: category.prompt,
      parts: {
        masterPrompt: sharedMasterPrompt("home"),
        masterPromptLabel: "Shared Master Prompt",
        editablePrompt: category.prompt,
        editablePromptLabel: "Category Prompt",
        outputFormat: agentSdkOutputFormatInstructions("home"),
        outputFormatLabel: "JSON Output Contract",
      },
    };
  }

  if (
    section.hub === "beauty" &&
    isBeautyAgentSdkSectionId(section.sectionId)
  ) {
    const category = getBeautyAgentSdkCategoryConfig(section.sectionId);
    return {
      title: category.sectionTitle,
      subtitle: category.sectionSubtitle,
      defaultPrompt: category.prompt,
      parts: {
        masterPrompt: sharedMasterPrompt("beauty"),
        masterPromptLabel: "Shared Master Prompt",
        editablePrompt: category.prompt,
        editablePromptLabel: "Category Prompt",
        outputFormat: agentSdkOutputFormatInstructions("beauty"),
        outputFormatLabel: "JSON Output Contract",
      },
    };
  }

  throw new Error(`Unsupported prompt lab section: ${section.hub}/${section.sectionId}`);
}

export async function listPromptLabSections(): Promise<PromptLabSectionManifest[]> {
  const manifests: PromptLabSectionManifest[] = [];

  for (const section of SCHEDULED_REFRESH_SECTIONS) {
    const dashboardCategory = dashboardCategoryForHub(section.hub);
    const config = await getSectionGenerationConfig({
      surface: "hub",
      category: dashboardCategory,
      sectionKey: section.sectionId,
    });
    const defaultParts = await getDefaultPromptParts(section);
    const currentPrompt = normalizePrompt(
      config?.promptOverride || defaultParts.defaultPrompt
    );
    const defaultPrompt = normalizePrompt(defaultParts.defaultPrompt);
    const endpoint = getScheduledRefreshApiPath(section);
    const engine =
      section.type === "category" ? getScheduledRefreshCategoryEngine() : null;

    manifests.push({
      hub: section.hub,
      sectionId: section.sectionId,
      sectionType: section.type,
      dashboardCategory,
      sourceCategory: sourceCategoryForHub(section.hub),
      title: defaultParts.title || titleFromId(section.sectionId),
      subtitle: defaultParts.subtitle,
      endpoint,
      engine,
      sourceGroups: config?.sourceGroups || [],
      currentPrompt,
      currentPromptHash: hashPrompt(currentPrompt),
      currentPromptSource: config?.promptOverride
        ? "production-override"
        : "default",
      defaultPrompt,
      defaultPromptHash: hashPrompt(defaultPrompt),
      promptParts: {
        ...defaultParts.parts,
        editablePrompt: currentPrompt,
      },
      processSummary: {
        route: endpoint,
        mode: "incremental",
        refreshTrigger: "scheduled",
        dryRun: true,
        background: false,
        debug: true,
        engine,
        providerLabel: providerLabelFor(section.type, engine),
      },
      configUpdatedAtUtc: config?.updatedAtUtc,
    });
  }

  return manifests;
}

export async function getPromptLabSection(
  hub: PromptLabHub,
  sectionId: string
): Promise<PromptLabSectionManifest | null> {
  const sections = await listPromptLabSections();
  return sections.find((section) => section.hub === hub && section.sectionId === sectionId) || null;
}

export function buildPromptLabPreviewPayload(
  section: PromptLabSectionManifest,
  prompt: string
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    sectionId: section.sectionId,
    mode: "incremental",
    background: false,
    refreshTrigger: "scheduled",
    dryRun: true,
    debug: true,
    previewPromptOverride: normalizePrompt(prompt),
    persistSectionConfig: false,
  };

  if (section.sectionType === "category" && section.engine) {
    payload.engine = section.engine;
  }

  if (section.sourceGroups.length > 0) {
    payload.sourceGroups = section.sourceGroups;
  }

  return payload;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function countArrayField(record: Record<string, unknown>, field: string): number {
  const value = record[field];
  return Array.isArray(value) ? value.length : 0;
}

function getNestedArrayCount(value: unknown, field: string): number {
  const record = asRecord(value);
  const nested = record ? record[field] : null;
  return Array.isArray(nested) ? nested.length : 0;
}

function collectStringArray(record: Record<string, unknown>, field: string): string[] {
  const value = record[field];
  return Array.isArray(value) ? value.map(String).filter(Boolean) : [];
}

function hasPersistenceEvidence(body: Record<string, unknown>): boolean {
  if (typeof body.version === "string" && body.version.length > 0) {
    return true;
  }
  if (Array.isArray(body.versions) && body.versions.length > 0) {
    return true;
  }
  if (body.queued === true) {
    return true;
  }
  return false;
}

export function summarizePromptLabRunResponse(args: {
  responseStatus: number;
  responseBody: unknown;
  requestPayload: Record<string, unknown>;
}): PromptLabRunEvaluation {
  const body = asRecord(args.responseBody);
  const checks: PromptLabCheck[] = [];
  const blockingReasons: string[] = [];

  const httpOk = args.responseStatus >= 200 && args.responseStatus < 300;
  checks.push({
    label: "Route response",
    status: httpOk ? "pass" : "fail",
    detail: `HTTP ${args.responseStatus}`,
  });
  if (!httpOk) {
    blockingReasons.push(`Route returned HTTP ${args.responseStatus}.`);
  }

  const routeError = body?.error ? String(body.error) : "";
  const successFalse = body?.success === false;
  if (routeError || successFalse) {
    checks.push({
      label: "Generation result",
      status: "fail",
      detail: routeError || "Route reported success:false.",
    });
    blockingReasons.push(routeError || "Route reported success:false.");
  } else {
    checks.push({
      label: "Generation result",
      status: "pass",
      detail: "No route-level generation error.",
    });
  }

  const dryRunRequested = args.requestPayload.dryRun === true;
  const persisted = body ? hasPersistenceEvidence(body) : false;
  if (dryRunRequested && !persisted) {
    checks.push({
      label: "Dry-run safety",
      status: "pass",
      detail: "Preview run requested dryRun and returned no persistence evidence.",
    });
  } else {
    checks.push({
      label: "Dry-run safety",
      status: "fail",
      detail: persisted
        ? "Preview response contains version/queue persistence evidence."
        : "Preview request did not include dryRun:true.",
    });
    blockingReasons.push("Preview did not prove dry-run safety.");
  }

  const validationIssues = body
    ? [
        ...collectStringArray(body, "issues"),
        ...collectStringArray(body, "validationIssues"),
        ...collectStringArray(body, "sectionCoverageIssues"),
      ]
    : [];
  if (validationIssues.length > 0) {
    checks.push({
      label: "Format and validation",
      status: "fail",
      detail: `${validationIssues.length} blocking issue(s).`,
    });
    blockingReasons.push(...validationIssues.slice(0, 6));
  } else {
    checks.push({
      label: "Format and validation",
      status: "pass",
      detail: "No route validation or coverage issues returned.",
    });
  }

  const outputCount = body
    ? countArrayField(body, "newCards") +
      countArrayField(body, "queuedCards") +
      getNestedArrayCount(body.data, "trends") +
      countArrayField(body, "themes")
    : 0;
  const duplicateRejectedCount =
    body && typeof body.duplicateRejectedCount === "number"
      ? body.duplicateRejectedCount
      : 0;
  const message = body?.message ? String(body.message) : "";
  if (outputCount > 0) {
    checks.push({
      label: "Output availability",
      status: "pass",
      detail: `${outputCount} candidate output item(s) passed production processing.`,
    });
  } else if (duplicateRejectedCount > 0) {
    checks.push({
      label: "Output availability",
      status: "warn",
      detail: `${duplicateRejectedCount} duplicate candidate(s) rejected; no publishable new output.`,
    });
  } else {
    checks.push({
      label: "Output availability",
      status: "warn",
      detail: message || "No new candidate output returned.",
    });
  }

  const failed = blockingReasons.length > 0;
  const status: PromptLabRunStatus = failed
    ? "failed"
    : outputCount > 0
      ? "publishable"
      : "clean-no-output";

  return {
    status,
    publishable: status === "publishable",
    outputCount,
    warningCount: checks.filter((check) => check.status === "warn").length,
    errorCount: checks.filter((check) => check.status === "fail").length,
    message:
      status === "publishable"
        ? "This prompt produced output through the production refresh process."
        : status === "clean-no-output"
          ? "The production process completed, but no new output was available to compare."
          : "The production process found blocking issues.",
    checks,
    blockingReasons,
  };
}

async function readRunStore(): Promise<PromptLabRunStore> {
  if (!existsSync(PROMPT_LAB_RUNS_PATH)) {
    return [];
  }
  return readJSON<PromptLabRunStore>(PROMPT_LAB_RUNS_PATH);
}

async function writeRunStore(store: PromptLabRunStore): Promise<void> {
  const sorted = [...store].sort((left, right) =>
    right.createdAtUtc.localeCompare(left.createdAtUtc)
  );
  await writeJSON(PROMPT_LAB_RUNS_PATH, sorted);
}

export async function recordPromptLabRun(args: {
  section: PromptLabSectionManifest;
  prompt: string;
  promptSource: PromptLabPromptSource;
  requestPayload: Record<string, unknown>;
  responseStatus: number;
  responseBody: unknown;
}): Promise<PromptLabRun> {
  const prompt = normalizePrompt(args.prompt);
  const evaluation = summarizePromptLabRunResponse({
    responseStatus: args.responseStatus,
    responseBody: args.responseBody,
    requestPayload: args.requestPayload,
  });
  const run: PromptLabRun = {
    id: randomUUID(),
    createdAtUtc: new Date().toISOString(),
    hub: args.section.hub,
    sectionId: args.section.sectionId,
    sectionType: args.section.sectionType,
    endpoint: args.section.endpoint,
    engine: args.section.engine,
    sourceGroups: args.section.sourceGroups,
    prompt,
    promptHash: hashPrompt(prompt),
    promptSource: args.promptSource,
    requestPayload: args.requestPayload,
    responseStatus: args.responseStatus,
    responseBody: args.responseBody,
    evaluation,
  };

  const store = await readRunStore();
  store.unshift(run);
  await writeRunStore(store);
  return run;
}

export async function getPromptLabRun(runId: string): Promise<PromptLabRun | null> {
  const store = await readRunStore();
  return store.find((run) => run.id === runId) || null;
}

export async function markPromptLabRunPublished(
  runId: string,
  historyId: string
): Promise<void> {
  const store = await readRunStore();
  const index = store.findIndex((run) => run.id === runId);
  if (index === -1) return;
  store[index] = {
    ...store[index],
    publishedAtUtc: new Date().toISOString(),
    publishedHistoryId: historyId,
  };
  await writeRunStore(store);
}

export async function listPromptLabRuns(args?: {
  hub?: PromptLabHub;
  sectionId?: string;
  limit?: number;
}): Promise<PromptLabRun[]> {
  const store = await readRunStore();
  const filtered = store.filter((run) => {
    if (args?.hub && run.hub !== args.hub) return false;
    if (args?.sectionId && run.sectionId !== args.sectionId) return false;
    return true;
  });
  return filtered.slice(0, args?.limit ?? 20);
}

async function readHistoryStore(): Promise<PromptLabHistoryStore> {
  if (!existsSync(PROMPT_HISTORY_PATH)) {
    return {};
  }
  return readJSON<PromptLabHistoryStore>(PROMPT_HISTORY_PATH);
}

async function writeHistoryStore(store: PromptLabHistoryStore): Promise<void> {
  await writeJSON(PROMPT_HISTORY_PATH, store);
}

function nextHistoryVersion(entries: PromptLabHistoryEntry[]): string {
  return `p${entries.length}`;
}

async function appendHistoryEntry(
  section: PromptLabSectionManifest,
  entry: Omit<
    PromptLabHistoryEntry,
    "id" | "version" | "hub" | "sectionId" | "sectionType" | "changedBy"
  >
): Promise<PromptLabHistoryEntry> {
  const store = await readHistoryStore();
  const key = historyKey(section.hub, section.sectionId);
  const entries = store[key] || [];
  const next: PromptLabHistoryEntry = {
    id: randomUUID(),
    version: nextHistoryVersion(entries),
    hub: section.hub,
    sectionId: section.sectionId,
    sectionType: section.sectionType,
    changedBy: "admin-prompt-lab",
    ...entry,
  };
  store[key] = [...entries, next];
  await writeHistoryStore(store);
  return next;
}

async function ensureHistoryBaseline(
  section: PromptLabSectionManifest
): Promise<void> {
  const store = await readHistoryStore();
  const key = historyKey(section.hub, section.sectionId);
  if (store[key]?.length) {
    return;
  }
  store[key] = [
    {
      id: randomUUID(),
      version: "p0",
      hub: section.hub,
      sectionId: section.sectionId,
      sectionType: section.sectionType,
      prompt: section.currentPrompt,
      promptHash: section.currentPromptHash,
      sourceGroups: section.sourceGroups,
      changedAtUtc:
        section.configUpdatedAtUtc || new Date().toISOString(),
      changedBy: "admin-prompt-lab",
      changeType: "baseline",
      note: "Current production prompt before Prompt Lab changes.",
    },
  ];
  await writeHistoryStore(store);
}

export async function listPromptLabHistory(
  hub: PromptLabHub,
  sectionId: string
): Promise<PromptLabHistoryEntry[]> {
  const store = await readHistoryStore();
  return [...(store[historyKey(hub, sectionId)] || [])].sort((left, right) =>
    right.changedAtUtc.localeCompare(left.changedAtUtc)
  );
}

function assertRunStillMatchesProductionContext(
  run: PromptLabRun,
  section: PromptLabSectionManifest
): void {
  if (run.hub !== section.hub || run.sectionId !== section.sectionId) {
    throw new Error("Run does not belong to the selected section.");
  }
  if (run.endpoint !== section.endpoint) {
    throw new Error("Production endpoint changed after this run. Run the prompt again.");
  }
  if (run.engine !== section.engine) {
    throw new Error("Production engine changed after this run. Run the prompt again.");
  }
  if (!sameStringArray(run.sourceGroups, section.sourceGroups)) {
    throw new Error("Production source groups changed after this run. Run the prompt again.");
  }
}

export async function publishPromptLabRun(args: {
  runId: string;
  note?: string;
}): Promise<{
  run: PromptLabRun;
  historyEntry: PromptLabHistoryEntry;
}> {
  const run = await getPromptLabRun(args.runId);
  if (!run) {
    throw new Error("Prompt Lab run not found.");
  }
  if (!run.evaluation.publishable) {
    throw new Error("Only publishable Prompt Lab runs can be published.");
  }
  if (hashPrompt(run.prompt) !== run.promptHash) {
    throw new Error("Run prompt hash does not match the saved prompt.");
  }

  const section = await getPromptLabSection(run.hub, run.sectionId);
  if (!section) {
    throw new Error("Prompt Lab section no longer exists.");
  }
  assertRunStillMatchesProductionContext(run, section);
  await ensureHistoryBaseline(section);

  const config = await saveSectionGenerationConfig(sectionConfigScope(section), {
    promptOverride: run.prompt,
    sourceGroups: run.sourceGroups,
  });
  const historyEntry = await appendHistoryEntry(section, {
    prompt: config.promptOverride || "",
    promptHash: hashPrompt(config.promptOverride || ""),
    sourceGroups: config.sourceGroups || [],
    changedAtUtc: config.updatedAtUtc,
    changeType: "publish",
    note: args.note?.trim() || undefined,
    runId: run.id,
  });
  await markPromptLabRunPublished(run.id, historyEntry.id);

  return {
    run: {
      ...run,
      publishedAtUtc: new Date().toISOString(),
      publishedHistoryId: historyEntry.id,
    },
    historyEntry,
  };
}

export async function restorePromptLabHistoryEntry(args: {
  hub: PromptLabHub;
  sectionId: string;
  historyId: string;
  note?: string;
}): Promise<PromptLabHistoryEntry> {
  const section = await getPromptLabSection(args.hub, args.sectionId);
  if (!section) {
    throw new Error("Prompt Lab section not found.");
  }
  const history = await listPromptLabHistory(args.hub, args.sectionId);
  const entry = history.find((item) => item.id === args.historyId);
  if (!entry) {
    throw new Error("Prompt history entry not found.");
  }

  await ensureHistoryBaseline(section);
  const config = await saveSectionGenerationConfig(sectionConfigScope(section), {
    promptOverride: entry.prompt,
    sourceGroups: entry.sourceGroups,
  });

  return appendHistoryEntry(section, {
    prompt: config.promptOverride || "",
    promptHash: hashPrompt(config.promptOverride || ""),
    sourceGroups: config.sourceGroups || [],
    changedAtUtc: config.updatedAtUtc,
    changeType: "restore",
    note: args.note?.trim() || `Restored ${entry.version}.`,
    restoredFromHistoryId: entry.id,
  });
}
