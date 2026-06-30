"use client";

import type { ArticleSnippet, SourceDetail as SourceDetailType } from "@/types/scraping";
import StatusBadge from "./StatusBadge";
import { ageDays, formatUtc, timeAgo } from "@/lib/format-time";
import { Badge, CopyButton } from "@/components/admin/ui";
import { coverageInfo } from "@/lib/scraping-status";

type ArticleWithLooseFields = ArticleSnippet & {
  date?: string;
  scraped_at_utc?: string;
};

interface SourceDetailProps {
  source: SourceDetailType;
}

function Section({ title, icon, children }: { title: string; icon: string; children: React.ReactNode }) {
  return (
    <div className="bg-white shadow-sm border border-gray-100 mb-6">
      <div className="px-5 py-4 border-b border-gray-100 flex items-center gap-2">
        <span className="material-symbols-outlined text-primary text-[20px]">{icon}</span>
        <h3 className="font-display text-lg text-primary">{title}</h3>
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

function MetadataRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between items-start py-2 border-b border-gray-50 last:border-0">
      <span className="text-sm text-gray-500 font-body">{label}</span>
      <span className="text-sm text-primary font-body text-right max-w-[60%] break-all">
        {value}
      </span>
    </div>
  );
}

export default function SourceDetail({ source }: SourceDetailProps) {
  const allGroups = [...new Set([...source.home_groups, ...source.beauty_groups])];
  const hasTrackerCoverage =
    source.recent_articles_12m > 0 ||
    !!source.last_collection_run ||
    !!source.last_run_completed_at_utc;
  const latestScrapeAgeDays = ageDays(source.last_run_completed_at_utc);
  const latestScrapeStale =
    latestScrapeAgeDays !== null && latestScrapeAgeDays > 7;

  return (
    <div>
      {/* Header badges */}
      <div className="flex flex-wrap gap-2 mb-6">
        <StatusBadge value={source.collection_tier} />
        {source.in_home && (
          <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium font-body bg-blue-50 text-blue-700">
            Home
          </span>
        )}
        {source.in_beauty && (
          <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium font-body bg-pink-50 text-pink-700">
            Beauty
          </span>
        )}
        {allGroups.map((g) => (
          <span
            key={g}
            className="inline-flex items-center px-2 py-0.5 text-xs font-medium font-body bg-gray-100 text-gray-600"
          >
            {g}
          </span>
        ))}
      </div>

      <Section title="Coverage Snapshot" icon="monitoring">
        <p className="text-sm text-gray-600 font-body mb-3 pb-3 border-b border-gray-100">
          {coverageInfo(source.coverage_assessment).label} —{" "}
          {source.recent_articles_12m} article{source.recent_articles_12m === 1 ? "" : "s"} in the
          last 12 months
          {source.last_run_completed_at_utc
            ? `, last scraped ${timeAgo(source.last_run_completed_at_utc)}`
            : ", never scraped"}
          . {coverageInfo(source.coverage_assessment).help}
        </p>
        <MetadataRow
          label="Coverage Assessment"
          value={
            <Badge
              tone={coverageInfo(source.coverage_assessment).tone}
              dot
              title={source.coverage_assessment}
            >
              {coverageInfo(source.coverage_assessment).label}
            </Badge>
          }
        />
        <MetadataRow label="Recent Articles (12m)" value={source.recent_articles_12m} />
        <MetadataRow
          label="Last Run (kept/candidates)"
          value={`${source.last_run_successful_articles}/${source.last_run_candidate_urls_found}`}
        />
        <MetadataRow
          label="Last Collection Run ID"
          value={
            source.last_collection_run ? (
              <span className="inline-flex items-center gap-1">
                <span className="font-mono text-xs">{source.last_collection_run}</span>
                <CopyButton value={source.last_collection_run} label="Copy run ID" />
              </span>
            ) : (
              "—"
            )
          }
        />
        <MetadataRow
          label="Last Probe Run ID"
          value={
            source.last_probe_run ? (
              <span className="inline-flex items-center gap-1">
                <span className="font-mono text-xs">{source.last_probe_run}</span>
                <CopyButton value={source.last_probe_run} label="Copy run ID" />
              </span>
            ) : (
              "—"
            )
          }
        />
        <MetadataRow
          label="Last Run Completed (UTC)"
          value={
            source.last_run_completed_at_utc
              ? source.last_run_completed_at_utc.replace("T", " ").replace("Z", "Z")
              : "—"
          }
        />
        <MetadataRow label="Source Mode" value={source.source_mode || "—"} />
        <MetadataRow label="Next Action" value={source.next_action || "—"} />
        <MetadataRow label="Health Status" value={source.health_status || "—"} />
        <MetadataRow label="Repair Strategy" value={source.repair_strategy || "—"} />
        <MetadataRow
          label="Configured Targets"
          value={source.configured_target_ids.length > 0 ? source.configured_target_ids.join(", ") : "—"}
        />
        <MetadataRow
          label="Fetch Modes"
          value={source.configured_fetch_modes.length > 0 ? source.configured_fetch_modes.join(", ") : "—"}
        />
        <MetadataRow
          label="Max Source Weight"
          value={source.source_usage_max_weight}
        />
        <MetadataRow
          label="Required Sections"
          value={
            source.source_usage_required_sections.length > 0
              ? source.source_usage_required_sections.join(", ")
              : "—"
          }
        />
        <MetadataRow
          label="Excluded Sections"
          value={
            source.source_usage_excluded_sections.length > 0
              ? source.source_usage_excluded_sections.join(", ")
              : "—"
          }
        />
        {source.article_snippets.length === 0 && hasTrackerCoverage && (
          <div className="mt-3 text-xs text-amber-700 bg-amber-50 border border-amber-200 p-2">
            Tracker shows collected coverage, but preview artifacts are not available in this worktree snapshot yet.
          </div>
        )}
      </Section>

      {/* Article Snippets */}
      <Section title="Recent Articles (Preview)" icon="article">
        {source.article_snippets.length > 0 ? (
          <div data-testid="article-list">
            <div
              className="sticky top-0 z-10 -mx-5 -mt-5 mb-4 bg-white/95 backdrop-blur-sm border-b border-gray-100 px-5 py-3 flex flex-wrap items-center gap-3 justify-between"
              data-testid="article-list-header"
            >
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-primary font-body">
                  Showing {source.article_snippets.length}{" "}
                  {source.article_snippets.length === 1 ? "article" : "articles"}
                </span>
                <span className="text-xs text-gray-400 font-body">
                  · sorted newest first
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs font-body">
                <span className="text-gray-400">latest scrape:</span>
                <span
                  className={
                    latestScrapeStale ? "text-red-700 font-medium" : "text-gray-600"
                  }
                >
                  {formatUtc(source.last_run_completed_at_utc)}
                </span>
                {latestScrapeStale && (
                  <span className="inline-flex items-center gap-0.5 text-red-700 font-medium">
                    <span className="material-symbols-outlined text-[14px]">warning</span>
                    stale
                  </span>
                )}
              </div>
            </div>

            <ul className="flex flex-col gap-3 list-none p-0 m-0">
              {source.article_snippets.map((article, i) => {
                const articleUrl = article.url || article.article_url || "";
                const publishedRaw =
                  article.published_at ||
                  (article as ArticleWithLooseFields).date ||
                  "";
                const scrapedRaw =
                  (article as ArticleWithLooseFields).scraped_at_utc || "";
                const thumbnail = article.image_urls?.[0];
                const imageCount = article.image_urls?.length || 0;
                const publishedFormatted = publishedRaw
                  ? new Date(publishedRaw).toLocaleDateString()
                  : "no date";
                const publishedAgo = publishedRaw ? timeAgo(publishedRaw) : "no date";
                const titleText = article.title || "Untitled";

                return (
                  <li
                    key={`${articleUrl || "no-url"}-${i}`}
                    data-testid="article-card"
                    className="group flex gap-4 min-h-[120px] p-3 border border-gray-100 bg-white hover:bg-cream/40 hover:border-gray-200 hover:shadow-sm transition-all"
                  >
                    <div className="shrink-0 w-24 h-24 bg-gray-100 flex items-center justify-center overflow-hidden relative">
                      {thumbnail ? (
                        <img
                          src={thumbnail}
                          alt={titleText}
                          className="w-full h-full object-cover"
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            const img = e.target as HTMLImageElement;
                            img.style.display = "none";
                            const fallback = img.nextElementSibling as HTMLElement | null;
                            if (fallback) fallback.style.display = "flex";
                          }}
                        />
                      ) : null}
                      <span
                        aria-hidden="true"
                        className="material-symbols-outlined text-gray-300 text-[32px] absolute inset-0 items-center justify-center"
                        style={{ display: thumbnail ? "none" : "flex" }}
                      >
                        image_not_supported
                      </span>
                    </div>

                    <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                      <div className="flex items-start gap-2">
                        {articleUrl ? (
                          <a
                            href={articleUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid="article-title-link"
                            className="text-sm font-medium text-primary hover:underline font-body line-clamp-2 flex-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-1"
                          >
                            {titleText}
                          </a>
                        ) : (
                          <span className="text-sm font-medium text-primary font-body line-clamp-2 flex-1">
                            {titleText}
                          </span>
                        )}
                        {articleUrl && (
                          <a
                            href={articleUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="Open article in new tab"
                            className="shrink-0 p-1 text-gray-400 hover:text-primary opacity-60 group-hover:opacity-100 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                          >
                            <span className="material-symbols-outlined text-[18px]">
                              open_in_new
                            </span>
                          </a>
                        )}
                      </div>

                      <p className="text-xs text-gray-600 font-body line-clamp-2">
                        {article.description || "No description available"}
                      </p>

                      <div className="flex flex-wrap items-center gap-1.5 mt-auto pt-1">
                        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 bg-gray-100 text-gray-700 font-body">
                          <span className="material-symbols-outlined text-[12px]">event</span>
                          {publishedFormatted}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 bg-gray-100 text-gray-700 font-body">
                          <span className="material-symbols-outlined text-[12px]">schedule</span>
                          published {publishedAgo}
                        </span>
                        {scrapedRaw && (
                          <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 bg-blue-50 text-blue-700 font-body">
                            <span className="material-symbols-outlined text-[12px]">download</span>
                            scraped {timeAgo(scrapedRaw)}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 bg-gray-100 text-gray-700 font-body">
                          <span className="material-symbols-outlined text-[12px]">image</span>
                          {imageCount}
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <p className="text-sm text-gray-500 font-body">
            No article preview rows available for this source in the local run artifacts.
          </p>
        )}
      </Section>

      {/* Metadata */}
      <Section title="Source Metadata" icon="info">
        <MetadataRow
          label="Canonical URL"
          value={
            source.canonical_url ? (
              <a
                href={source.canonical_url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 hover:underline"
              >
                {source.canonical_url}
              </a>
            ) : (
              "—"
            )
          }
        />
        <MetadataRow label="HTTP Status" value={source.http_status || "—"} />
        <MetadataRow label="Requires Login" value={source.requires_login} />
        <MetadataRow label="Tier" value={<StatusBadge value={source.collection_tier} />} />
        <MetadataRow label="Rationale" value={source.rationale || "—"} />
        {source.audit && (
          <>
            <MetadataRow label="Fetch OK" value={source.audit.fetch_ok} />
            <MetadataRow label="Article Links Found" value={source.audit.article_link_count} />
            <MetadataRow label="Login Signals" value={source.audit.login_signal_count} />
            <MetadataRow label="Audited At" value={new Date(source.audit.audited_at_utc).toLocaleString()} />
          </>
        )}
      </Section>

      {/* Collection History */}
      {source.collection_history.length > 0 && (
        <Section title="Collection History" icon="history">
          <div className="space-y-3">
            {[...source.collection_history].reverse().map((run, i) => (
              <div
                key={i}
                className={`flex items-center gap-3 p-3 border-l-3 ${
                  run.success ? "border-l-emerald-400 bg-emerald-50/30" : "border-l-red-400 bg-red-50/30"
                }`}
              >
                <span
                  className={`material-symbols-outlined text-[18px] ${
                    run.success ? "text-emerald-600" : "text-red-600"
                  }`}
                >
                  {run.success ? "check_circle" : "error"}
                </span>
                <div className="flex-1">
                  <p className="text-sm font-body text-primary">
                    {run.successful_articles}/{run.attempted_articles} articles collected
                  </p>
                  {run.error && (
                    <p className="text-xs text-red-600 font-body mt-0.5">{run.error}</p>
                  )}
                </div>
                <span className="text-xs text-gray-400 font-body">{run.url}</span>
              </div>
            ))}
          </div>
        </Section>
      )}

      {/* Validation Reports */}
      {source.validation_reports.length > 0 && (
        <Section title="Validation" icon="verified">
          <div className="space-y-3">
            {[...source.validation_reports].reverse().map((report, i) => (
              <div key={i} className="p-3 bg-gray-50/50 border border-gray-100">
                <div className="flex items-center justify-between mb-2">
                  <StatusBadge value={report.status} type="validation" />
                  <span className="text-xs text-gray-400 font-body">
                    {report.records_found} records, {report.unique_url_count} unique URLs
                  </span>
                </div>
                {report.issues.length > 0 && (
                  <ul className="text-xs text-red-600 font-body space-y-1 mt-2">
                    {report.issues.map((issue, j) => (
                      <li key={j}>• {issue}</li>
                    ))}
                  </ul>
                )}
                {report.warnings.length > 0 && (
                  <ul className="text-xs text-yellow-700 font-body space-y-1 mt-2">
                    {report.warnings.map((warn, j) => (
                      <li key={j}>• {warn}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </Section>
      )}

      {/* Probe Results */}
      {source.probe_results.length > 0 && (
        <Section title="Probe Results" icon="radar">
          {[...source.probe_results].reverse().map((probe, i) => (
            <div key={i} className="mb-4 last:mb-0">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
                <div className="p-2 bg-gray-50 text-center">
                  <p className="text-lg font-medium text-primary font-body">
                    {probe.candidate_url_count ?? 0}
                  </p>
                  <p className="text-[10px] text-gray-400 font-body uppercase">Candidate URLs</p>
                </div>
                <div className="p-2 bg-gray-50 text-center">
                  <p className="text-lg font-medium text-primary font-body">
                    {probe.date_signal_count ?? 0}
                  </p>
                  <p className="text-[10px] text-gray-400 font-body uppercase">Date Signals</p>
                </div>
                <div className="p-2 bg-gray-50 text-center">
                  <p className="text-lg font-medium text-primary font-body">
                    {probe.href_count ?? 0}
                  </p>
                  <p className="text-[10px] text-gray-400 font-body uppercase">Total HRefs</p>
                </div>
                <div className="p-2 bg-gray-50 text-center">
                  <p className="text-lg font-medium text-primary font-body">
                    {probe.article_checks?.length ?? 0}
                  </p>
                  <p className="text-[10px] text-gray-400 font-body uppercase">Articles Checked</p>
                </div>
              </div>

              {/* Article checks */}
              {(probe.article_checks?.length ?? 0) > 0 && (
                <div className="space-y-2 mb-3">
                  {(probe.article_checks ?? []).map((check, j) => (
                    <div
                      key={j}
                      className={`flex items-center gap-2 p-2 text-xs font-body ${
                        check.success ? "bg-emerald-50/50" : "bg-red-50/50"
                      }`}
                    >
                      <span
                        className={`material-symbols-outlined text-[14px] ${
                          check.success ? "text-emerald-600" : "text-red-500"
                        }`}
                      >
                        {check.success ? "check" : "close"}
                      </span>
                      <a
                        href={check.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 hover:underline truncate"
                      >
                        {check.snapshot?.title || check.url}
                      </a>
                      <span className="text-gray-400 shrink-0 ml-auto">
                        {check.snapshot?.body_text_length
                          ? `${Math.round(check.snapshot.body_text_length / 1000)}k chars`
                          : ""}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Screenshot */}
              {probe.screenshot_path && (
                <div className="mt-3">
                  <p className="text-xs text-gray-400 font-body mb-2">Screenshot</p>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/admin/scraping/screenshot?path=${encodeURIComponent(probe.screenshot_path)}`}
                    alt={`Screenshot of ${probe.source_name}`}
                    className="max-w-full border border-gray-200 max-h-[400px] object-contain"
                    loading="lazy"
                    decoding="async"
                    onError={(e) => {
                      (e.target as HTMLImageElement).style.display = "none";
                    }}
                  />
                </div>
              )}
            </div>
          ))}
        </Section>
      )}

      {/* Commerce Discovery */}
      {source.commerce_results.length > 0 && (
        <Section title="Commerce Discovery" icon="storefront">
          {[...source.commerce_results].reverse().map((commerce, i) => (
            <div key={i} className="space-y-2 mb-4 last:mb-0">
              {commerce.recommended_editorial_url && (
                <div className="flex items-center gap-2 p-2 bg-blue-50/50">
                  <span className="material-symbols-outlined text-blue-600 text-[16px]">article</span>
                  <span className="text-xs text-gray-500 font-body">Editorial:</span>
                  <a
                    href={commerce.recommended_editorial_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-blue-600 hover:underline font-body truncate"
                  >
                    {commerce.recommended_editorial_url}
                  </a>
                </div>
              )}
              {commerce.recommended_product_url && (
                <div className="flex items-center gap-2 p-2 bg-purple-50/50">
                  <span className="material-symbols-outlined text-purple-600 text-[16px]">
                    shopping_bag
                  </span>
                  <span className="text-xs text-gray-500 font-body">Products:</span>
                  <a
                    href={commerce.recommended_product_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-purple-600 hover:underline font-body truncate"
                  >
                    {commerce.recommended_product_url}
                  </a>
                </div>
              )}
              <div className="flex gap-3 text-xs text-gray-400 font-body">
                <span>{commerce.editorial_candidates_found} editorial candidates</span>
                <span>{commerce.product_candidates_found} product candidates</span>
              </div>
            </div>
          ))}
        </Section>
      )}

      {/* Product Snippets */}
      {source.product_snippets.length > 0 && (
        <Section title="Recent Products" icon="shopping_bag">
          <div className="grid gap-4 sm:grid-cols-2">
            {source.product_snippets.map((product, i) => (
              <div key={i} className="flex gap-3 p-3 bg-gray-50/50 border border-gray-100">
                {product.image_urls?.[0] && (
                  <img
                    src={product.image_urls[0]}
                    alt=""
                    className="w-16 h-16 object-cover shrink-0 bg-gray-200"
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.target as HTMLImageElement).style.display = "none";
                    }}
                  />
                )}
                <div className="flex-1 min-w-0">
                  <a
                    href={product.product_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm font-medium text-primary hover:underline font-body line-clamp-1"
                  >
                    {product.title || "Untitled"}
                  </a>
                  {product.price && (
                    <p className="text-sm text-emerald-700 font-body font-medium mt-0.5">
                      {product.price}
                    </p>
                  )}
                  <p className="text-xs text-gray-500 font-body mt-0.5 line-clamp-2">
                    {product.description || ""}
                  </p>
                  <p className="text-[10px] text-gray-400 font-body mt-1">
                    {product.image_urls?.length || 0} image refs
                  </p>
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {/* Empty state if no data sections */}
      {source.collection_history.length === 0 &&
        source.probe_results.length === 0 &&
        source.article_snippets.length === 0 &&
        source.product_snippets.length === 0 &&
        source.commerce_results.length === 0 &&
        !hasTrackerCoverage && (
          <div className="bg-white p-8 shadow-sm border border-gray-100 text-center">
            <span className="material-symbols-outlined text-gray-300 text-[48px]">
              inbox
            </span>
            <p className="text-gray-500 font-body text-sm mt-2">
              No collection data available for this source yet
            </p>
          </div>
        )}
    </div>
  );
}
