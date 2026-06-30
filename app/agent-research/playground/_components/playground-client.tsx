"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import type {
  PlaygroundGenerationInput,
  PlaygroundHydrationInput,
  PlaygroundJobListItem,
  PlaygroundJobRecord,
} from "@/lib/agent-research/playground-types";

type JobDetailResponse = {
  job: PlaygroundJobRecord;
  finalTextUrl: string | null;
  finalJsonUrl: string | null;
  finalTextPreview?: string | null;
  finalJsonPreview?: string | null;
  artifactLinks: Array<{
    id: string;
    label: string;
    kind: "text" | "json";
    href: string;
  }>;
};

function SectionShell({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-[0_20px_60px_-45px_rgba(25,18,12,0.45)]">
      <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-stone-500">
        {eyebrow}
      </p>
      <h2 className="mt-3 font-display text-3xl text-stone-950">{title}</h2>
      <p className="mt-3 max-w-3xl text-sm leading-7 text-stone-700">
        {description}
      </p>
      <div className="mt-6">{children}</div>
    </section>
  );
}

function TextAreaField({
  label,
  value,
  onChange,
  rows = 10,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
}) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-stone-900">{label}</span>
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={rows}
        className="mt-2 w-full rounded-[1.4rem] border border-stone-300 bg-stone-50 px-4 py-3 font-mono text-xs leading-6 text-stone-900 shadow-inner outline-none transition focus:border-stone-500"
      />
    </label>
  );
}

function JobStatusCard({
  detail,
  emptyLabel,
}: {
  detail: JobDetailResponse | null;
  emptyLabel: string;
}) {
  if (!detail) {
    return (
      <div className="rounded-[1.5rem] border border-dashed border-stone-300 bg-stone-50/80 p-5 text-sm text-stone-600">
        {emptyLabel}
      </div>
    );
  }

  const { job } = detail;

  return (
    <div className="rounded-[1.5rem] border border-stone-300/80 bg-[#fdf8f1] p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="rounded-full bg-stone-900 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-white">
          {job.status}
        </span>
        <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-stone-600">
          {job.providerLabel}
        </span>
        <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-stone-600">
          {job.model}
        </span>
      </div>

      <p className="mt-4 text-sm font-semibold text-stone-900">{job.title}</p>
      <p className="mt-1 text-xs uppercase tracking-[0.2em] text-stone-500">
        {job.id}
      </p>

      <div className="mt-4 flex flex-wrap gap-3 text-sm">
        {detail.finalTextUrl ? (
          <a
            href={detail.finalTextUrl}
            className="rounded-full bg-stone-900 px-4 py-2 text-white"
          >
            Raw .txt
          </a>
        ) : null}
        {detail.finalJsonUrl ? (
          <a
            href={detail.finalJsonUrl}
            className="rounded-full border border-stone-300 bg-white px-4 py-2 text-stone-700"
          >
            Output JSON
          </a>
        ) : null}
        <a
          href={`/agent-research/playground/runs/${job.id}`}
          className="rounded-full border border-stone-300 bg-white px-4 py-2 text-stone-700"
        >
          Run Detail
        </a>
      </div>

      {job.summary ? (
        <pre className="mt-4 overflow-x-auto rounded-2xl bg-stone-950 p-4 text-xs leading-6 text-stone-100">
          {JSON.stringify(job.summary, null, 2)}
        </pre>
      ) : null}

      {detail.finalJsonPreview ? (
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-stone-500">
            JSON Preview
          </p>
          <pre className="mt-2 max-h-80 overflow-auto rounded-2xl bg-stone-950 p-4 text-xs leading-6 text-stone-100">
            {detail.finalJsonPreview}
          </pre>
        </div>
      ) : null}

      {!detail.finalJsonPreview && detail.finalTextPreview ? (
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-stone-500">
            Raw Preview
          </p>
          <pre className="mt-2 max-h-80 overflow-auto rounded-2xl bg-stone-950 p-4 text-xs leading-6 text-stone-100">
            {detail.finalTextPreview}
          </pre>
        </div>
      ) : null}

      <div className="mt-4 space-y-3 text-sm text-stone-700">
        {job.logs.slice(-4).map((log) => (
          <div key={`${log.atUtc}-${log.message}`} className="rounded-2xl bg-white p-3">
            <p className="text-[11px] uppercase tracking-[0.2em] text-stone-500">
              {log.level} · {log.atUtc}
            </p>
            <p className="mt-1">{log.message}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AgentResearchPlaygroundClient({
  initialGeneration,
  initialHydration,
  initialJobs,
}: {
  initialGeneration: PlaygroundGenerationInput;
  initialHydration: PlaygroundHydrationInput;
  initialJobs: PlaygroundJobListItem[];
}) {
  const [generation, setGeneration] =
    useState<PlaygroundGenerationInput>(initialGeneration);
  const [hydration, setHydration] =
    useState<PlaygroundHydrationInput>(initialHydration);
  const [jobs, setJobs] = useState<PlaygroundJobListItem[]>(initialJobs);
  const [generationJobId, setGenerationJobId] = useState<string | null>(null);
  const [hydrationJobId, setHydrationJobId] = useState<string | null>(null);
  const [generationDetail, setGenerationDetail] =
    useState<JobDetailResponse | null>(null);
  const [hydrationDetail, setHydrationDetail] =
    useState<JobDetailResponse | null>(null);
  const [loading, setLoading] = useState<"generation" | "hydration" | null>(
    null
  );
  const lastHydrationSeedRef = useRef(initialHydration.seedJsonText);

  async function refreshJobs() {
    const response = await fetch("/api/agent-research/playground/jobs", {
      cache: "no-store",
    });
    const payload = (await response.json()) as { jobs: PlaygroundJobListItem[] };
    setJobs(payload.jobs);
  }

  async function fetchJobDetail(jobId: string, kind: "generation" | "hydration") {
    const response = await fetch(`/api/agent-research/playground/jobs/${jobId}`, {
      cache: "no-store",
    });
    if (!response.ok) return;
    const payload = (await response.json()) as JobDetailResponse;
    if (kind === "generation") {
      setGenerationDetail(payload);
    } else {
      setHydrationDetail(payload);
    }
  }

  useEffect(() => {
    const interval = window.setInterval(() => {
      void refreshJobs();
      if (generationJobId) {
        void fetchJobDetail(generationJobId, "generation");
      }
      if (hydrationJobId) {
        void fetchJobDetail(hydrationJobId, "hydration");
      }
    }, 3000);
    return () => window.clearInterval(interval);
  }, [generationJobId, hydrationJobId]);

  async function startGeneration() {
    setLoading("generation");
    try {
      const response = await fetch("/api/agent-research/playground/jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind: "generation",
          input: generation,
        }),
      });
      const payload = (await response.json()) as {
        jobId: string;
        job: PlaygroundJobRecord;
      };
      setGenerationJobId(payload.jobId);
      await fetchJobDetail(payload.jobId, "generation");
      await refreshJobs();
    } finally {
      setLoading(null);
    }
  }

  async function startHydration() {
    setLoading("hydration");
    try {
      const response = await fetch("/api/agent-research/playground/jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind: "hydration",
          input: hydration,
        }),
      });
      const payload = (await response.json()) as {
        jobId: string;
        job: PlaygroundJobRecord;
      };
      setHydrationJobId(payload.jobId);
      await fetchJobDetail(payload.jobId, "hydration");
      await refreshJobs();
    } finally {
      setLoading(null);
    }
  }

  async function loadLatestGenerationJsonIntoHydration() {
    const candidateJob =
      generationDetail?.finalJsonUrl
        ? generationDetail
        : null;

    const fallbackJob = jobs.find(
      (job) => job.kind === "generation" && job.finalJsonArtifactId
    );

    const url =
      candidateJob?.finalJsonUrl ??
      (fallbackJob
        ? `/agent-research/playground/runs/${fallbackJob.id}/output.json`
        : null);

    if (!url) return;
    const response = await fetch(url);
    const text = await response.text();
    lastHydrationSeedRef.current = text;
    setHydration((current) => ({
      ...current,
      seedJsonText: text,
    }));
  }

  useEffect(() => {
    if (
      generationDetail?.job.status === "completed" &&
      generationDetail.finalJsonUrl &&
      hydration.seedJsonText === lastHydrationSeedRef.current
    ) {
      void loadLatestGenerationJsonIntoHydration();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generationDetail?.job.status]);

  const sortedJobs = useMemo(
    () => [...jobs].sort((left, right) => right.createdAtUtc.localeCompare(left.createdAtUtc)),
    [jobs]
  );

  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-8 px-6 py-10">
      <SectionShell
        eyebrow="Prompt Lab"
        title="Generation Sandbox"
        description="Edit the current master prompt and section prompt, then run the live Claude Agent SDK path. The job is persisted server-side, polled in the browser, and saved as raw text plus parsed JSON."
      >
        <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-3">
              <span className="rounded-full bg-stone-900 px-4 py-2 text-sm font-semibold text-white">
                Claude Agent SDK
              </span>
              <span className="rounded-full border border-stone-300 bg-white px-4 py-2 text-sm text-stone-700">
                {generation.model}
              </span>
            </div>
            <TextAreaField
              label="Master Prompt"
              value={generation.masterPrompt}
              onChange={(value) =>
                setGeneration((current) => ({ ...current, masterPrompt: value }))
              }
              rows={14}
            />
            <TextAreaField
              label="Section Prompt"
              value={generation.sectionPrompt}
              onChange={(value) =>
                setGeneration((current) => ({ ...current, sectionPrompt: value }))
              }
              rows={12}
            />
            <TextAreaField
              label="Additional Instructions"
              value={generation.customInstructions ?? ""}
              onChange={(value) =>
                setGeneration((current) => ({
                  ...current,
                  customInstructions: value,
                }))
              }
              rows={6}
            />
            <button
              type="button"
              onClick={() => void startGeneration()}
              disabled={loading !== null}
              className="rounded-full bg-stone-900 px-5 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-stone-400"
            >
              {loading === "generation" ? "Starting…" : "Get output"}
            </button>
          </div>
          <JobStatusCard
            detail={generationDetail}
            emptyLabel="No generation run selected yet."
          />
        </div>
      </SectionShell>

      <SectionShell
        eyebrow="Hydration Lab"
        title="Citation Image Hydration Sandbox"
        description="Inspect and edit the whole-json and repair prompts, then run the staged citation-level hydration flow. The current default repair order is strict SDK first, then WebFetch fallback."
      >
        <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-3">
              <span className="rounded-full bg-stone-900 px-4 py-2 text-sm font-semibold text-white">
                Claude Agent SDK
              </span>
              <span className="rounded-full border border-stone-300 bg-white px-4 py-2 text-sm text-stone-700">
                {hydration.model}
              </span>
              <button
                type="button"
                onClick={() => void loadLatestGenerationJsonIntoHydration()}
                className="rounded-full border border-stone-300 bg-white px-4 py-2 text-sm text-stone-700"
              >
                Use latest generation JSON
              </button>
            </div>
            <TextAreaField
              label="Seed JSON"
              value={hydration.seedJsonText}
              onChange={(value) =>
                setHydration((current) => ({ ...current, seedJsonText: value }))
              }
              rows={12}
            />
            <TextAreaField
              label="Whole-JSON Hydration Prompt"
              value={hydration.wholePromptTemplate}
              onChange={(value) =>
                setHydration((current) => ({
                  ...current,
                  wholePromptTemplate: value,
                }))
              }
              rows={14}
            />
            <TextAreaField
              label="Repair Prompt"
              value={hydration.repairPromptTemplate}
              onChange={(value) =>
                setHydration((current) => ({
                  ...current,
                  repairPromptTemplate: value,
                }))
              }
              rows={14}
            />
            <button
              type="button"
              onClick={() => void startHydration()}
              disabled={loading !== null}
              className="rounded-full bg-stone-900 px-5 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-stone-400"
            >
              {loading === "hydration" ? "Starting…" : "Run hydration"}
            </button>
          </div>
          <JobStatusCard
            detail={hydrationDetail}
            emptyLabel="No hydration run selected yet."
          />
        </div>
      </SectionShell>

      <SectionShell
        eyebrow="Recent Runs"
        title="Recent playground history"
        description="Every run is stored server-side so you can refresh, share links, and inspect prompts, raw outputs, and parsed JSON later."
      >
        <div className="grid gap-4 lg:grid-cols-2">
          {sortedJobs.map((job) => (
            <a
              key={job.id}
              href={`/agent-research/playground/runs/${job.id}`}
              className="rounded-[1.5rem] border border-stone-300/80 bg-[#fdf8f1] p-4 transition hover:border-stone-500"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-stone-900 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-white">
                  {job.kind}
                </span>
                <span className="rounded-full bg-stone-100 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-stone-600">
                  {job.status}
                </span>
              </div>
              <p className="mt-3 text-sm font-semibold text-stone-900">
                {job.title}
              </p>
              <p className="mt-1 text-xs uppercase tracking-[0.2em] text-stone-500">
                {job.model}
              </p>
              <p className="mt-3 text-xs text-stone-500">{job.createdAtUtc}</p>
            </a>
          ))}
        </div>
      </SectionShell>
    </main>
  );
}
