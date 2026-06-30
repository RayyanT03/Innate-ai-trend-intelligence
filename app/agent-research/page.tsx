import Link from "next/link";

import { getAgentResearchData } from "./_lib/agent-research-data";

function StatCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="rounded-[2rem] border border-stone-300/80 bg-white/85 p-5 shadow-[0_20px_60px_-40px_rgba(35,24,16,0.55)]">
      <p className="text-[11px] font-semibold uppercase tracking-[0.3em] text-stone-500">
        {label}
      </p>
      <p className="mt-3 font-display text-4xl text-stone-950">{value}</p>
      <p className="mt-3 text-sm leading-6 text-stone-600">{detail}</p>
    </div>
  );
}

export default async function AgentResearchOverviewPage() {
  const data = await getAgentResearchData();
  const biophilicSpotlight = data.fullLoopSpotlights.find((spotlight) =>
    spotlight.caseId.includes("biophilic")
  );

  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-12 px-6 py-10">
      <section className="grid gap-8 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="rounded-[2.25rem] border border-stone-300/80 bg-[#fffaf3]/95 p-8 shadow-[0_30px_80px_-50px_rgba(27,20,14,0.55)]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-stone-500">
            Recommended Loop
          </p>
          <h2 className="mt-4 max-w-3xl font-display text-5xl leading-tight text-stone-950">
            Treat trend generation as a research system, not a writing prompt.
          </h2>
          <p className="mt-5 max-w-3xl text-lg leading-8 text-stone-700">
            The current best direction is a bounded planner/search/read/critic
            loop: broad support sweep, bounded LLM scoring, critic, falsifier,
            repair, hard evidence gate, then narration only after the evidence
            pack is locked.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/agent-research/benchmarks"
              className="rounded-full bg-stone-900 px-5 py-3 text-sm font-medium text-white transition hover:bg-stone-700"
            >
              Inspect benchmark outputs
            </Link>
            <a
              href="#workflow"
              className="rounded-full border border-stone-300 bg-white px-5 py-3 text-sm font-medium text-stone-700 transition hover:border-stone-400 hover:text-stone-950"
            >
              See stage-by-stage prompts
            </a>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
          <StatCard
            label="Broad Support"
            value={`${data.overview.averageBroadHighSources}`}
            detail="Average highly relevant source families available across the benchmark cases before final-pack collapse."
          />
          <StatCard
            label="Final Pack"
            value={`${data.overview.averageDeterministicHighSources}`}
            detail="Average highly relevant source families actually surfaced by the deterministic final pack."
          />
          <StatCard
            label="Support Gap"
            value={`${data.overview.averageSupportGap}`}
            detail="Average number of corroborating source families being left on the table right now."
          />
          <StatCard
            label="LLM Scorer Wins"
            value={`${data.overview.llmScorerWins}/${data.overview.benchmarkCaseCount}`}
            detail="How often the best bounded LLM scorer beat the deterministic final-pack score in the current experiment set."
          />
        </div>
      </section>

      <section
        id="workflow"
        className="rounded-[2.25rem] border border-stone-300/80 bg-[#fdfaf5]/90 p-8 shadow-[0_25px_80px_-55px_rgba(25,18,12,0.5)]"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-stone-500">
              Workflow Map
            </p>
            <h2 className="mt-3 font-display text-4xl text-stone-950">
              The current recommended reasoning workflow
            </h2>
          </div>
          <p className="max-w-2xl text-sm leading-7 text-stone-600">
            This is influenced by the public frontier-lab pattern
            planner/search/read/critic/search-again, but grounded in our tests:
            deterministic retrieval keeps the loop inspectable, and the LLM is
            strongest as scorer, critic, falsifier, and narrator after the pack
            is fixed.
          </p>
        </div>

        <div className="mt-8 grid gap-5 lg:grid-cols-2 xl:grid-cols-3">
          {data.workflowStages.map((stage, index) => (
            <article
              key={stage.name}
              className="relative overflow-hidden rounded-[1.75rem] border border-stone-300/80 bg-white p-6"
            >
              <div className="absolute right-5 top-5 rounded-full bg-stone-100 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-stone-500">
                Step {index + 1}
              </div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-stone-500">
                {stage.owner}
              </p>
              <h3 className="mt-3 font-display text-2xl text-stone-950">
                {stage.name}
              </h3>
              <p className="mt-4 text-sm leading-7 text-stone-700">{stage.why}</p>
              <dl className="mt-5 space-y-3 text-sm text-stone-600">
                <div>
                  <dt className="font-semibold text-stone-800">Model</dt>
                  <dd>{stage.model}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-stone-800">Tools</dt>
                  <dd>{stage.tools.join(" · ")}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-stone-800">Output</dt>
                  <dd>{stage.output}</dd>
                </div>
              </dl>
              <pre className="mt-5 overflow-x-auto rounded-2xl bg-stone-950 p-4 text-xs leading-6 text-stone-100">
                {stage.prompt}
              </pre>
            </article>
          ))}
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-[0.85fr_1.15fr]">
        <article className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-7 shadow-[0_20px_60px_-45px_rgba(25,18,12,0.45)]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-stone-500">
            Hard Evidence Gate
          </p>
          <h2 className="mt-3 font-display text-3xl text-stone-950">
            What a pass now has to prove
          </h2>
          <div className="mt-6 space-y-4">
            {data.gateRules.map((rule) => (
              <div
                key={rule.label}
                className="rounded-[1.4rem] border border-stone-200 bg-stone-50/80 p-4"
              >
                <p className="text-sm font-semibold text-stone-900">{rule.label}</p>
                <p className="mt-1 font-display text-2xl text-stone-950">
                  {rule.threshold}
                </p>
                <p className="mt-2 text-sm leading-6 text-stone-600">
                  {rule.reason}
                </p>
              </div>
            ))}
          </div>
        </article>

        <article className="rounded-[2rem] border border-stone-300/80 bg-[#fffaf1]/95 p-7 shadow-[0_20px_60px_-45px_rgba(25,18,12,0.45)]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-stone-500">
            Why This Matters
          </p>
          <h2 className="mt-3 font-display text-3xl text-stone-950">
            The main issue is pack collapse, not corpus scarcity
          </h2>
          <div className="mt-6 space-y-4 text-sm leading-7 text-stone-700">
            <p>
              In the latest benchmark slice, broad support averaged{" "}
              <span className="font-semibold text-stone-950">
                {data.overview.averageBroadHighSources}
              </span>{" "}
              highly relevant source families, but the deterministic final pack
              surfaced only{" "}
              <span className="font-semibold text-stone-950">
                {data.overview.averageDeterministicHighSources}
              </span>
              .
            </p>
            <p>
              That is why a trend can look weak in the final pack even when the
              corpus has strong corroboration underneath. We should treat broad
              support as a first-class measurement, then force the pack builder
              to reflect it.
            </p>
            <p>
              Current default recommendation:
              <span className="font-semibold text-stone-950">
                {" "}
                deterministic retrieval + broad-support measurement, GPT-5.4
                chat low as scorer, GPT-5.4 responses low as critic and
                falsifier, hard gate before narration.
              </span>
            </p>
          </div>
        </article>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        {data.sampleComparisons.map((comparison) => (
          <article
            key={comparison.title}
            className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-7 shadow-[0_20px_60px_-45px_rgba(25,18,12,0.45)]"
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-stone-500">
              Sample Comparison
            </p>
            <h2 className="mt-3 font-display text-3xl text-stone-950">
              {comparison.title}
            </h2>
            <p className="mt-3 text-sm font-semibold text-stone-700">
              {comparison.caseLabel}
            </p>
            <p className="mt-4 text-sm leading-7 text-stone-700">
              {comparison.observation}
            </p>
            <p className="mt-4 rounded-2xl bg-stone-100/80 p-4 text-sm leading-7 text-stone-700">
              {comparison.supportSummary}
            </p>
            <div className="mt-6 grid gap-4 lg:grid-cols-2">
              <div className="rounded-[1.4rem] border border-stone-200 bg-stone-50/80 p-4">
                <p className="text-xs font-semibold uppercase tracking-[0.25em] text-stone-500">
                  Baseline Pack
                </p>
                <ul className="mt-3 space-y-3 text-sm leading-6 text-stone-700">
                  {comparison.baselineTitles.map((title) => (
                    <li key={title}>{title}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-[1.4rem] border border-stone-200 bg-[#f4efe4] p-4">
                <p className="text-xs font-semibold uppercase tracking-[0.25em] text-stone-500">
                  Improved Pack
                </p>
                <ul className="mt-3 space-y-3 text-sm leading-6 text-stone-700">
                  {comparison.improvedTitles.map((title) => (
                    <li key={title}>{title}</li>
                  ))}
                </ul>
              </div>
            </div>
          </article>
        ))}
      </section>

      {biophilicSpotlight?.bestRun ? (
        <section className="rounded-[2.2rem] border border-stone-300/80 bg-stone-950 p-8 text-stone-100 shadow-[0_30px_80px_-50px_rgba(25,18,12,0.7)]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-stone-400">
            Full-Loop Spotlight
          </p>
          <div className="mt-4 grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              <h2 className="font-display text-4xl text-white">
                {biophilicSpotlight.label}
              </h2>
              <p className="mt-4 text-sm leading-7 text-stone-300">
                Best current run: {biophilicSpotlight.bestRun.label}. Weighted
                baseline was score {biophilicSpotlight.weightedBaselineScore} /{" "}
                {biophilicSpotlight.weightedBaselineHighSources} high-source
                families / {biophilicSpotlight.weightedBaselineLowRelevance} low
                fillers. The best reranked pack moved to score{" "}
                {biophilicSpotlight.bestRun.totalScore} /{" "}
                {biophilicSpotlight.bestRun.highSources} high-source families /{" "}
                {biophilicSpotlight.bestRun.lowRelevance} low fillers.
              </p>
            </div>
            <div className="grid gap-4">
              <div className="rounded-[1.4rem] border border-white/10 bg-white/5 p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.25em] text-stone-400">
                  Coverage Critic
                </p>
                <pre className="mt-3 overflow-x-auto text-xs leading-6 text-stone-100">
                  {JSON.stringify(
                    {
                      missingCoverage:
                        biophilicSpotlight.bestRun.coveragePlan?.missingCoverage,
                      rationale:
                        biophilicSpotlight.bestRun.coveragePlan?.rationale,
                    },
                    null,
                    2
                  )}
                </pre>
              </div>
              <div className="rounded-[1.4rem] border border-white/10 bg-white/5 p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.25em] text-stone-400">
                  Falsifier
                </p>
                <pre className="mt-3 overflow-x-auto text-xs leading-6 text-stone-100">
                  {JSON.stringify(
                    {
                      counterSignals:
                        biophilicSpotlight.bestRun.falsifierPlan?.counterSignals,
                      shouldRepair:
                        biophilicSpotlight.bestRun.falsifierPlan?.shouldRepair,
                    },
                    null,
                    2
                  )}
                </pre>
              </div>
            </div>
          </div>
        </section>
      ) : null}
    </main>
  );
}
