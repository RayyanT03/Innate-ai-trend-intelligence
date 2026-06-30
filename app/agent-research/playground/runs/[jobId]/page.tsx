import Link from "next/link";
import { notFound } from "next/navigation";

import { getPlaygroundRunDetail } from "@/app/agent-research/_lib/agent-research-playground-data";

export default async function AgentResearchPlaygroundRunPage({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  const { jobId } = await params;
  const detail = await getPlaygroundRunDetail(jobId);
  if (!detail) notFound();

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-10">
      <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-7 shadow-[0_20px_60px_-45px_rgba(25,18,12,0.45)]">
        <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-stone-500">
          Playground Run
        </p>
        <h2 className="mt-3 font-display text-4xl text-stone-950">
          {detail.job.title}
        </h2>
        <div className="mt-4 flex flex-wrap gap-3 text-sm text-stone-700">
          <span className="rounded-full bg-stone-100 px-3 py-2">
            {detail.job.providerLabel}
          </span>
          <span className="rounded-full bg-stone-100 px-3 py-2">
            {detail.job.model}
          </span>
          <span className="rounded-full bg-stone-100 px-3 py-2">
            {detail.job.status}
          </span>
        </div>
        <div className="mt-6 flex flex-wrap gap-3 text-sm">
          {detail.finalTextUrl ? (
            <Link
              href={detail.finalTextUrl}
              className="rounded-full bg-stone-900 px-4 py-2 text-white"
            >
              Raw .txt
            </Link>
          ) : null}
          {detail.finalJsonUrl ? (
            <Link
              href={detail.finalJsonUrl}
              className="rounded-full border border-stone-300 bg-white px-4 py-2 text-stone-700"
            >
              Output JSON
            </Link>
          ) : null}
          <Link
            href="/agent-research/playground"
            className="rounded-full border border-stone-300 bg-white px-4 py-2 text-stone-700"
          >
            Back to playground
          </Link>
        </div>
      </section>

      {detail.finalJsonPreview ? (
        <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6">
          <h3 className="font-display text-2xl text-stone-950">Final JSON</h3>
          <pre className="mt-4 max-h-[36rem] overflow-auto rounded-2xl bg-stone-950 p-4 text-xs leading-6 text-stone-100">
            {detail.finalJsonPreview}
          </pre>
        </section>
      ) : null}

      {!detail.finalJsonPreview && detail.finalTextPreview ? (
        <section className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6">
          <h3 className="font-display text-2xl text-stone-950">Final Raw Output</h3>
          <pre className="mt-4 max-h-[36rem] overflow-auto rounded-2xl bg-stone-950 p-4 text-xs leading-6 text-stone-100">
            {detail.finalTextPreview}
          </pre>
        </section>
      ) : null}

      <section className="grid gap-6 lg:grid-cols-[0.8fr_1.2fr]">
        <article className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6">
          <h3 className="font-display text-2xl text-stone-950">Status</h3>
          <dl className="mt-4 space-y-3 text-sm leading-6 text-stone-700">
            <div>
              <dt className="font-semibold text-stone-900">Created</dt>
              <dd>{detail.job.createdAtUtc}</dd>
            </div>
            <div>
              <dt className="font-semibold text-stone-900">Updated</dt>
              <dd>{detail.job.updatedAtUtc}</dd>
            </div>
            {detail.job.startedAtUtc ? (
              <div>
                <dt className="font-semibold text-stone-900">Started</dt>
                <dd>{detail.job.startedAtUtc}</dd>
              </div>
            ) : null}
            {detail.job.completedAtUtc ? (
              <div>
                <dt className="font-semibold text-stone-900">Completed</dt>
                <dd>{detail.job.completedAtUtc}</dd>
              </div>
            ) : null}
          </dl>
          <h4 className="mt-6 text-sm font-semibold uppercase tracking-[0.2em] text-stone-500">
            Logs
          </h4>
          <div className="mt-3 space-y-3 text-sm leading-6 text-stone-700">
            {detail.job.logs.length > 0 ? (
              detail.job.logs.map((log) => (
                <div
                  key={`${log.atUtc}-${log.message}`}
                  className="rounded-2xl bg-stone-50 p-3"
                >
                  <p className="text-xs uppercase tracking-[0.2em] text-stone-500">
                    {log.level} · {log.atUtc}
                  </p>
                  <p className="mt-1">{log.message}</p>
                </div>
              ))
            ) : (
              <p>No logs captured yet.</p>
            )}
          </div>
        </article>

        <article className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6">
          <h3 className="font-display text-2xl text-stone-950">Stages</h3>
          <div className="mt-4 space-y-4">
            {detail.job.stages.map((stage) => (
              <div
                key={stage.id}
                className="rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-stone-900">
                      {stage.label}
                    </p>
                    <p className="text-xs uppercase tracking-[0.2em] text-stone-500">
                      {stage.status}
                    </p>
                  </div>
                </div>
                {stage.summary ? (
                  <pre className="mt-4 overflow-x-auto rounded-2xl bg-stone-950 p-4 text-xs leading-6 text-stone-100">
                    {JSON.stringify(stage.summary, null, 2)}
                  </pre>
                ) : null}
                <div className="mt-4 flex flex-wrap gap-3 text-sm">
                  {stage.promptArtifactId ? (
                    <Link
                      href={`/agent-research/playground/runs/${detail.job.id}/artifacts/${stage.promptArtifactId}`}
                      className="rounded-full border border-stone-300 bg-white px-4 py-2 text-stone-700"
                    >
                      Prompt
                    </Link>
                  ) : null}
                  {stage.rawOutputArtifactId ? (
                    <Link
                      href={`/agent-research/playground/runs/${detail.job.id}/artifacts/${stage.rawOutputArtifactId}`}
                      className="rounded-full border border-stone-300 bg-white px-4 py-2 text-stone-700"
                    >
                      Raw Output
                    </Link>
                  ) : null}
                  {stage.parsedOutputArtifactId ? (
                    <Link
                      href={`/agent-research/playground/runs/${detail.job.id}/artifacts/${stage.parsedOutputArtifactId}`}
                      className="rounded-full border border-stone-300 bg-white px-4 py-2 text-stone-700"
                    >
                      Parsed JSON
                    </Link>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </article>
      </section>
    </main>
  );
}
