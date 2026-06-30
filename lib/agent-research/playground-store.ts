import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

import type {
  PlaygroundArtifactRecord,
  PlaygroundJobInput,
  PlaygroundJobListItem,
  PlaygroundJobRecord,
  PlaygroundJobStatus,
  PlaygroundStageRecord,
} from "@/lib/agent-research/playground-types";

const ROOT_DIR = path.join(
  process.cwd(),
  "tmp",
  "agent-research-playground"
);
const JOBS_DIR = path.join(ROOT_DIR, "jobs");

function nowUtc(): string {
  return new Date().toISOString();
}

function getJobDir(jobId: string): string {
  return path.join(JOBS_DIR, jobId);
}

function getJobRecordPath(jobId: string): string {
  return path.join(getJobDir(jobId), "job.json");
}

export function getPlaygroundRootDir(): string {
  return ROOT_DIR;
}

export async function ensurePlaygroundDirs(): Promise<void> {
  await mkdir(JOBS_DIR, { recursive: true });
}

export async function createPlaygroundJob(args: {
  kind: PlaygroundJobRecord["kind"];
  title: string;
  providerLabel: string;
  model: string;
  input: PlaygroundJobInput;
}): Promise<PlaygroundJobRecord> {
  await ensurePlaygroundDirs();
  const id = randomUUID();
  const createdAtUtc = nowUtc();
  const record: PlaygroundJobRecord = {
    id,
    kind: args.kind,
    status: "queued",
    title: args.title,
    providerLabel: args.providerLabel,
    model: args.model,
    createdAtUtc,
    updatedAtUtc: createdAtUtc,
    input: args.input,
    logs: [],
    stages: [],
    artifacts: [],
  };
  await mkdir(getJobDir(id), { recursive: true });
  await writeFile(getJobRecordPath(id), JSON.stringify(record, null, 2), "utf8");
  return record;
}

export async function readPlaygroundJob(
  jobId: string
): Promise<PlaygroundJobRecord | null> {
  try {
    const raw = await readFile(getJobRecordPath(jobId), "utf8");
    return JSON.parse(raw) as PlaygroundJobRecord;
  } catch {
    return null;
  }
}

export async function writePlaygroundJob(
  record: PlaygroundJobRecord
): Promise<void> {
  record.updatedAtUtc = nowUtc();
  await mkdir(getJobDir(record.id), { recursive: true });
  await writeFile(
    getJobRecordPath(record.id),
    JSON.stringify(record, null, 2),
    "utf8"
  );
}

export async function updatePlaygroundJob(
  jobId: string,
  updater: (record: PlaygroundJobRecord) => PlaygroundJobRecord
): Promise<PlaygroundJobRecord> {
  const current = await readPlaygroundJob(jobId);
  if (!current) {
    throw new Error(`Playground job not found: ${jobId}`);
  }
  const next = updater(current);
  await writePlaygroundJob(next);
  return next;
}

export async function appendPlaygroundLog(
  jobId: string,
  message: string,
  level: "info" | "error" = "info"
): Promise<PlaygroundJobRecord> {
  return updatePlaygroundJob(jobId, (record) => ({
    ...record,
    logs: [
      ...record.logs,
      {
        atUtc: nowUtc(),
        level,
        message,
      },
    ],
  }));
}

export async function upsertPlaygroundStage(
  jobId: string,
  stage: Partial<PlaygroundStageRecord> & Pick<PlaygroundStageRecord, "id" | "label">
): Promise<PlaygroundJobRecord> {
  return updatePlaygroundJob(jobId, (record) => {
    const existingIndex = record.stages.findIndex((item) => item.id === stage.id);
    const merged: PlaygroundStageRecord = {
      ...(existingIndex >= 0 ? record.stages[existingIndex] : {}),
      ...stage,
      id: stage.id,
      label: stage.label,
      status: stage.status ?? "queued",
      startedAtUtc: stage.startedAtUtc,
      completedAtUtc: stage.completedAtUtc,
      promptArtifactId: stage.promptArtifactId,
      rawOutputArtifactId: stage.rawOutputArtifactId,
      parsedOutputArtifactId: stage.parsedOutputArtifactId,
      summary: stage.summary,
      notes: stage.notes,
    };

    const stages =
      existingIndex >= 0
        ? record.stages.map((item, index) =>
            index === existingIndex ? merged : item
          )
        : [...record.stages, merged];

    return {
      ...record,
      currentStageId: stage.id,
      stages,
    };
  });
}

export async function writePlaygroundArtifact(args: {
  jobId: string;
  label: string;
  fileName: string;
  content: string;
  contentType: string;
  kind: PlaygroundArtifactRecord["kind"];
}): Promise<PlaygroundArtifactRecord> {
  const record = await readPlaygroundJob(args.jobId);
  if (!record) {
    throw new Error(`Playground job not found: ${args.jobId}`);
  }
  const artifactDir = path.join(getJobDir(args.jobId), "artifacts");
  await mkdir(artifactDir, { recursive: true });
  const relativePath = path.join("artifacts", args.fileName);
  await writeFile(path.join(getJobDir(args.jobId), relativePath), args.content, "utf8");
  const artifact: PlaygroundArtifactRecord = {
    id: randomUUID(),
    label: args.label,
    kind: args.kind,
    fileName: args.fileName,
    relativePath,
    contentType: args.contentType,
  };
  await updatePlaygroundJob(args.jobId, (current) => ({
    ...current,
    artifacts: [...current.artifacts, artifact],
  }));
  return artifact;
}

export async function setPlaygroundJobStatus(
  jobId: string,
  status: PlaygroundJobStatus,
  extra?: Partial<PlaygroundJobRecord>
): Promise<PlaygroundJobRecord> {
  return updatePlaygroundJob(jobId, (record) => ({
    ...record,
    ...(status === "running" && !record.startedAtUtc
      ? { startedAtUtc: nowUtc() }
      : {}),
    ...(status === "completed" || status === "failed"
      ? { completedAtUtc: nowUtc() }
      : {}),
    ...(extra ?? {}),
    status,
  }));
}

export async function listPlaygroundJobs(
  limit = 20
): Promise<PlaygroundJobListItem[]> {
  await ensurePlaygroundDirs();
  const entries = await readdir(JOBS_DIR, { withFileTypes: true });
  const jobs: PlaygroundJobListItem[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const record = await readPlaygroundJob(entry.name);
    if (!record) continue;
    jobs.push({
      id: record.id,
      kind: record.kind,
      status: record.status,
      title: record.title,
      providerLabel: record.providerLabel,
      model: record.model,
      createdAtUtc: record.createdAtUtc,
      updatedAtUtc: record.updatedAtUtc,
      completedAtUtc: record.completedAtUtc,
      currentStageId: record.currentStageId,
      finalTextArtifactId: record.finalTextArtifactId,
      finalJsonArtifactId: record.finalJsonArtifactId,
    });
  }
  return jobs
    .sort((left, right) => right.createdAtUtc.localeCompare(left.createdAtUtc))
    .slice(0, limit);
}

export async function readPlaygroundArtifactText(args: {
  jobId: string;
  artifactId: string;
}): Promise<{ artifact: PlaygroundArtifactRecord; content: string } | null> {
  const record = await readPlaygroundJob(args.jobId);
  if (!record) return null;
  const artifact = record.artifacts.find((item) => item.id === args.artifactId);
  if (!artifact) return null;
  const content = await readFile(
    path.join(getJobDir(args.jobId), artifact.relativePath),
    "utf8"
  );
  return { artifact, content };
}
