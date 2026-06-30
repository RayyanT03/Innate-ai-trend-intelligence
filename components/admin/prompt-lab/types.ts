export type Hub = "home" | "beauty";
export type SectionType = "theme" | "category";
export type RunStatus = "publishable" | "clean-no-output" | "failed";

export interface PromptParts {
  masterPrompt: string | null;
  masterPromptLabel: string;
  editablePrompt: string;
  editablePromptLabel: string;
  outputFormat: string;
  outputFormatLabel: string;
}

export interface PromptLabCheck {
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

export interface PromptLabRun {
  id: string;
  createdAtUtc: string;
  hub: Hub;
  sectionId: string;
  sectionType: SectionType;
  endpoint: string;
  engine: "streaming" | "sdk" | null;
  sourceGroups: string[];
  prompt: string;
  promptHash: string;
  promptSource: "current" | "edited";
  requestPayload: Record<string, unknown>;
  responseStatus: number;
  responseBody: unknown;
  evaluation: {
    status: RunStatus;
    publishable: boolean;
    outputCount: number;
    warningCount: number;
    errorCount: number;
    message: string;
    checks: PromptLabCheck[];
    blockingReasons: string[];
  };
  publishedAtUtc?: string;
}

export interface PromptHistoryEntry {
  id: string;
  version: string;
  hub: Hub;
  sectionId: string;
  sectionType: SectionType;
  prompt: string;
  promptHash: string;
  sourceGroups: string[];
  changedAtUtc: string;
  changeType: "baseline" | "publish" | "restore";
  note?: string;
  runId?: string;
}

export interface PromptLabSection {
  hub: Hub;
  sectionId: string;
  sectionType: SectionType;
  dashboardCategory: "home-overview" | "beauty-overview";
  sourceCategory: "home" | "beauty";
  title: string;
  subtitle: string;
  endpoint: string;
  engine: "streaming" | "sdk" | null;
  sourceGroups: string[];
  currentPrompt: string;
  currentPromptHash: string;
  currentPromptSource: "default" | "production-override";
  defaultPrompt: string;
  defaultPromptHash: string;
  promptParts: PromptParts;
  processSummary: {
    route: string;
    mode: "incremental";
    refreshTrigger: "scheduled";
    dryRun: true;
    background: false;
    debug: true;
    engine: "streaming" | "sdk" | null;
    providerLabel: string;
  };
  history: PromptHistoryEntry[];
  recentRuns: PromptLabRun[];
  configUpdatedAtUtc?: string;
}

/**
 * The guided-flow state for the edit → test → review → publish journey.
 * Derived entirely from existing state; never stored.
 */
export type WorkflowState =
  | "live"
  | "edited-untested"
  | "testing"
  | "tested-failing"
  | "tested-passing";

export function hubLabel(hub: Hub): string {
  return hub === "home" ? "Home" : "Beauty";
}

export function statusLabel(status: RunStatus): string {
  if (status === "publishable") return "Passed";
  if (status === "clean-no-output") return "Clean, no output";
  return "Failed";
}

export function formatDate(value?: string): string {
  if (!value) return "Not recorded";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    }).format(new Date(value));
  } catch {
    return value;
  }
}

export function stringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function asOutputCards(responseBody: unknown): Array<Record<string, unknown>> {
  const body = asRecord(responseBody);
  if (!body) return [];
  const cards: unknown[] = [];
  for (const field of ["newCards", "queuedCards", "themes"]) {
    const value = body[field];
    if (Array.isArray(value)) cards.push(...value);
  }
  const data = asRecord(body.data);
  if (Array.isArray(data?.trends)) cards.push(...data.trends);
  return cards.filter((card): card is Record<string, unknown> =>
    Boolean(card && typeof card === "object" && !Array.isArray(card))
  );
}

export function selectedKey(section: Pick<PromptLabSection, "hub" | "sectionId">): string {
  return `${section.hub}:${section.sectionId}`;
}

export function promptChanged(
  section: PromptLabSection | null,
  draftPrompt: string
): boolean {
  return Boolean(section && draftPrompt.trim() !== section.currentPrompt.trim());
}

/**
 * Publishing is allowed only when the exact edited prompt (modulo
 * leading/trailing whitespace) passed a production dry-run. What gets
 * published is the TESTED RUN's prompt (the server resolves it by runId),
 * so a content edit after testing must disable publishing.
 */
export function computeCanPublish(
  section: PromptLabSection | null,
  editedRun: PromptLabRun | null,
  draftPrompt: string
): boolean {
  return Boolean(
    section &&
      editedRun?.evaluation.publishable &&
      editedRun.prompt.trim() === draftPrompt.trim()
  );
}

export function computeWorkflowState(args: {
  section: PromptLabSection | null;
  draftPrompt: string;
  editedRun: PromptLabRun | null;
  running: "current" | "edited" | null;
}): WorkflowState {
  const { section, draftPrompt, editedRun, running } = args;
  if (running === "edited") return "testing";
  if (!section || !promptChanged(section, draftPrompt)) return "live";
  if (editedRun && editedRun.prompt.trim() === draftPrompt.trim()) {
    return editedRun.evaluation.publishable ? "tested-passing" : "tested-failing";
  }
  return "edited-untested";
}
