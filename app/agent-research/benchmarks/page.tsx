import { getAgentResearchData } from "../_lib/agent-research-data";

function ScoreBadge({
  label,
  value,
}: {
  label: string;
  value: string | number;
}) {
  return (
    <div className="rounded-full border border-stone-300/80 bg-white px-3 py-1 text-xs text-stone-700">
      <span className="font-semibold text-stone-900">{label}:</span> {value}
    </div>
  );
}

export default async function AgentResearchBenchmarksPage() {
  const data = await getAgentResearchData();

  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-8 px-6 py-10">
      <section className="rounded-[2.25rem] border border-stone-300/80 bg-[#fffaf3]/95 p-8 shadow-[0_30px_80px_-50px_rgba(27,20,14,0.55)]">
        <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-stone-500">
          Benchmarks
        </p>
        <h2 className="mt-4 font-display text-5xl text-stone-950">
          Where the process is strong, and where it still breaks
        </h2>
        <p className="mt-5 max-w-4xl text-lg leading-8 text-stone-700">
          This page is backed by the current experiment artifacts. The most
          important metric is the gap between broad support in the corpus and
          highly relevant source families that actually make it into the final
          pack.
        </p>
      </section>

      <section className="grid gap-5 xl:grid-cols-2">
        {data.benchmarkRows.map((row) => (
          <article
            key={row.caseId}
            className="rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-[0_20px_60px_-45px_rgba(25,18,12,0.45)]"
          >
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-stone-500">
                  {row.caseId}
                </p>
                <h3 className="mt-2 font-display text-3xl text-stone-950">
                  {row.label}
                </h3>
              </div>
              <div
                className={`rounded-full px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] ${
                  row.deterministicGatePass === null
                    ? "bg-stone-100 text-stone-700"
                    : row.deterministicGatePass
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800"
                }`}
              >
                {row.deterministicGatePass === null
                  ? "Gate pending"
                  : row.deterministicGatePass
                    ? "Gate pass"
                    : "Gate fail"}
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              <ScoreBadge label="Broad high sources" value={row.broadHighSources} />
              <ScoreBadge label="Broad high articles" value={row.broadHighArticles} />
              <ScoreBadge
                label="Preferred high articles"
                value={row.broadPreferredHighArticles}
              />
              <ScoreBadge
                label="Final high sources"
                value={row.deterministicFinalHighSources}
              />
              <ScoreBadge label="Support gap" value={row.supportGap} />
              <ScoreBadge
                label="Low fillers"
                value={row.deterministicFinalLowRelevance}
              />
            </div>

            <div className="mt-6 grid gap-4 lg:grid-cols-[0.95fr_1.05fr]">
              <div className="rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-4">
                <p className="text-xs font-semibold uppercase tracking-[0.25em] text-stone-500">
                  Broad Support Leaders
                </p>
                <div className="mt-3 space-y-3">
                  {row.topSources.map((source) => (
                    <div key={source.sourceName} className="border-b border-stone-200/80 pb-3 last:border-b-0 last:pb-0">
                      <p className="text-sm font-semibold text-stone-900">
                        {source.sourceName}
                      </p>
                      <p className="mt-1 text-sm leading-6 text-stone-600">
                        {source.highlyRelevantArticleCount} highly relevant
                        articles, {source.relevantArticleCount} relevant
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-[1.5rem] border border-stone-200 bg-[#f4efe4] p-4">
                <p className="text-xs font-semibold uppercase tracking-[0.25em] text-stone-500">
                  Best Current Scorer
                </p>
                {row.bestScorer ? (
                  <>
                    <h4 className="mt-3 font-display text-2xl text-stone-950">
                      {row.bestScorer.label}
                    </h4>
                    <p className="mt-2 text-sm text-stone-700">
                      {row.bestScorer.apiMode} · score {row.bestScorer.totalScore}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <ScoreBadge
                        label="High sources"
                        value={row.bestScorer.highSources}
                      />
                      <ScoreBadge
                        label="Low fillers"
                        value={row.bestScorer.lowRelevance}
                      />
                      <ScoreBadge
                        label="Gate"
                        value={row.bestScorer.gatePass ? "pass" : "fail"}
                      />
                    </div>
                    <p className="mt-4 text-sm leading-7 text-stone-700">
                      {row.bestScorer.rationale}
                    </p>
                  </>
                ) : (
                  <p className="mt-3 text-sm leading-7 text-stone-600">
                    No structured scorer result completed for this case yet.
                  </p>
                )}
              </div>
            </div>
          </article>
        ))}
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        {data.fullLoopSpotlights.map((spotlight) => (
          <article
            key={spotlight.caseId}
            className="rounded-[2rem] border border-stone-300/80 bg-stone-950 p-6 text-stone-100 shadow-[0_30px_80px_-55px_rgba(25,18,12,0.7)]"
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-stone-400">
              Full Loop Spotlight
            </p>
            <h3 className="mt-2 font-display text-3xl text-white">
              {spotlight.label}
            </h3>
            <p className="mt-4 text-sm leading-7 text-stone-300">
              Weighted baseline: score {spotlight.weightedBaselineScore},{" "}
              {spotlight.weightedBaselineHighSources} highly relevant source
              families, {spotlight.weightedBaselineLowRelevance} low fillers.
            </p>
            {spotlight.bestRun ? (
              <>
                <p className="mt-4 text-sm leading-7 text-stone-300">
                  Best rerank: {spotlight.bestRun.label}, score{" "}
                  {spotlight.bestRun.totalScore}, {spotlight.bestRun.highSources}{" "}
                  highly relevant source families,{" "}
                  {spotlight.bestRun.lowRelevance} low fillers.
                </p>
                <div className="mt-5 rounded-[1.5rem] border border-white/10 bg-white/5 p-4">
                  <p className="text-xs font-semibold uppercase tracking-[0.25em] text-stone-400">
                    Final Pack Sample
                  </p>
                  <ul className="mt-3 space-y-3 text-sm leading-6 text-stone-200">
                    {spotlight.bestRun.selectionTitles.map((title) => (
                      <li key={title}>{title}</li>
                    ))}
                  </ul>
                </div>
              </>
            ) : (
              <p className="mt-4 text-sm leading-7 text-stone-300">
                No successful rerank result captured for this case yet.
              </p>
            )}
          </article>
        ))}
      </section>
    </main>
  );
}
