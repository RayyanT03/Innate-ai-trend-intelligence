import { getAgentResearchData, getEngineeringBrief } from "../_lib/agent-research-data";

export default async function AgentResearchEngineeringPage() {
  const data = await getAgentResearchData();
  const engineeringBrief = getEngineeringBrief(data);

  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-8 px-6 py-10">
      <section className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
        <article className="rounded-[2.25rem] border border-stone-300/80 bg-[#fffaf3]/95 p-8 shadow-[0_30px_80px_-50px_rgba(27,20,14,0.55)]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-stone-500">
            Engineering Brief
          </p>
          <h2 className="mt-4 font-display text-5xl text-stone-950">
            Copy-pasteable context for senior engineering review
          </h2>
          <p className="mt-5 max-w-3xl text-lg leading-8 text-stone-700">
            This page is meant for internal review and brainstorming. It
            describes the current corpus, retrieval/data infra, production
            generation flow, known flaws, benchmark learnings, and the proposed
            next architecture in a form that is easy to hand to senior
            engineers.
          </p>
        </article>

        <article className="rounded-[2.25rem] border border-stone-300/80 bg-white/90 p-8 shadow-[0_20px_60px_-45px_rgba(25,18,12,0.45)]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-stone-500">
            Current Snapshot
          </p>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="rounded-[1.4rem] border border-stone-200 bg-stone-50/80 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.25em] text-stone-500">
                Corpus
              </p>
              <p className="mt-3 font-display text-3xl text-stone-950">
                123 sources
              </p>
              <p className="mt-2 text-sm leading-6 text-stone-600">
                1089 `articles.jsonl` files and about 6.3 GB of data in the
                main collected corpus.
              </p>
            </div>
            <div className="rounded-[1.4rem] border border-stone-200 bg-stone-50/80 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.25em] text-stone-500">
                Benchmarks
              </p>
              <p className="mt-3 font-display text-3xl text-stone-950">
                {data.overview.benchmarkCaseCount} cases
              </p>
              <p className="mt-2 text-sm leading-6 text-stone-600">
                Broad-support sweep is wider than the scorer-comparison subset,
                which is why the support gap matters so much here.
              </p>
            </div>
            <div className="rounded-[1.4rem] border border-stone-200 bg-stone-50/80 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.25em] text-stone-500">
                Main Failure
              </p>
              <p className="mt-3 font-display text-3xl text-stone-950">
                Pack collapse
              </p>
              <p className="mt-2 text-sm leading-6 text-stone-600">
                Broad support exists, but the final surfaced pack still narrows
                to too few high-quality source families.
              </p>
            </div>
            <div className="rounded-[1.4rem] border border-stone-200 bg-stone-50/80 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.25em] text-stone-500">
                Current Default
              </p>
              <p className="mt-3 font-display text-3xl text-stone-950">
                Hybrid loop
              </p>
              <p className="mt-2 text-sm leading-6 text-stone-600">
                Deterministic retrieval and gating, GPT-5.4 chat low as scorer,
                GPT-5.4 responses low as critic and falsifier.
              </p>
            </div>
          </div>
        </article>
      </section>

      <section className="rounded-[2.2rem] border border-stone-300/80 bg-stone-950 p-8 shadow-[0_30px_80px_-55px_rgba(25,18,12,0.7)]">
        <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-stone-400">
          Copy-Friendly Text
        </p>
        <pre className="mt-5 overflow-x-auto whitespace-pre-wrap rounded-[1.7rem] border border-white/10 bg-white/5 p-6 font-mono text-[13px] leading-7 text-stone-100">
          {engineeringBrief}
        </pre>
      </section>
    </main>
  );
}
