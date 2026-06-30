export type PlaygroundJobKind = "generation" | "hydration";

export type PlaygroundJobStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed";

export type PlaygroundLogLevel = "info" | "error";

export type PlaygroundRepairStep = "agent" | "webfetch";

export interface PlaygroundLogEntry {
  atUtc: string;
  level: PlaygroundLogLevel;
  message: string;
}

export interface PlaygroundArtifactRecord {
  id: string;
  label: string;
  kind: "text" | "json";
  fileName: string;
  relativePath: string;
  contentType: string;
}

export interface PlaygroundStageRecord {
  id: string;
  label: string;
  status: PlaygroundJobStatus;
  startedAtUtc?: string;
  completedAtUtc?: string;
  promptArtifactId?: string;
  rawOutputArtifactId?: string;
  parsedOutputArtifactId?: string;
  summary?: Record<string, unknown>;
  notes?: string[];
}

export interface PlaygroundGenerationInput {
  provider: "claude-agent-sdk";
  model: string;
  masterPrompt: string;
  sectionPrompt: string;
  customInstructions?: string;
}

export interface PlaygroundHydrationInput {
  provider: "claude-agent-sdk";
  model: string;
  seedJsonText: string;
  wholePromptTemplate: string;
  repairPromptTemplate: string;
  repairOrder: PlaygroundRepairStep[];
}

export type PlaygroundJobInput =
  | PlaygroundGenerationInput
  | PlaygroundHydrationInput;

export interface PlaygroundJobRecord {
  id: string;
  kind: PlaygroundJobKind;
  status: PlaygroundJobStatus;
  title: string;
  providerLabel: string;
  model: string;
  createdAtUtc: string;
  updatedAtUtc: string;
  startedAtUtc?: string;
  completedAtUtc?: string;
  currentStageId?: string;
  input: PlaygroundJobInput;
  logs: PlaygroundLogEntry[];
  stages: PlaygroundStageRecord[];
  artifacts: PlaygroundArtifactRecord[];
  finalTextArtifactId?: string;
  finalJsonArtifactId?: string;
  summary?: Record<string, unknown>;
  error?: string;
}

export interface PlaygroundJobListItem {
  id: string;
  kind: PlaygroundJobKind;
  status: PlaygroundJobStatus;
  title: string;
  providerLabel: string;
  model: string;
  createdAtUtc: string;
  updatedAtUtc: string;
  completedAtUtc?: string;
  currentStageId?: string;
  finalTextArtifactId?: string;
  finalJsonArtifactId?: string;
}
