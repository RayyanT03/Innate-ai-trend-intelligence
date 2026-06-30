"use client";

import type { RunSummaryStats } from "@/types/scraping";
import { ageHours, formatUtc, timeAgo } from "@/lib/format-time";
import { Badge, Expander, StatCard } from "@/components/admin/ui";
import { COVERAGE_STATUS } from "@/lib/scraping-status";

interface RunsSummaryProps {
  stats: RunSummaryStats;
}

function trackerTone(generatedAt: string | undefined): "default" | "warning" | "danger" {
  if (!generatedAt) return "danger";
  const hours = ageHours(generatedAt);
  if (hours === null) return "danger";
  if (hours > 72) return "danger";
  if (hours > 24) return "warning";
  return "default";
}

export default function RunsSummary({ stats }: RunsSummaryProps) {
  const sweep = stats.last_status_tracker;
  const priority = stats.priority_status_tracker;
  const hasLegacyRuns = Boolean(
    stats.last_probe || stats.last_validation || stats.last_product_batch
  );

  return (
    <div className="mb-8">
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-4 mb-4">
      <StatCard
        icon="schedule"
        label="Sweep Tracker"
        tone={trackerTone(sweep?.generated_at)}
        testId="stat-card-sweep-tracker"
        value={sweep ? timeAgo(sweep.generated_at) : "No tracker"}
        sub={
          sweep ? (
            <>
              <Badge tone={COVERAGE_STATUS.high_confidence_full_12m.tone} size="xs" title={`Updated ${formatUtc(sweep.generated_at)}`}>
                {sweep.high_confidence_full_12m} full
              </Badge>
              <Badge tone={COVERAGE_STATUS.high_confidence_no_recent_12m.tone} size="xs">
                {sweep.high_confidence_no_recent_12m} no recent
              </Badge>
              {sweep.partial_confidence > 0 && (
                <Badge tone={COVERAGE_STATUS.partial_confidence.tone} size="xs">
                  {sweep.partial_confidence} partial
                </Badge>
              )}
              <Badge tone={COVERAGE_STATUS.not_article_source.tone} size="xs">
                {sweep.not_article_source} non-article
              </Badge>
              {sweep.insufficient_evidence > 0 && (
                <Badge tone={COVERAGE_STATUS.insufficient_evidence.tone} size="xs">
                  {sweep.insufficient_evidence} needs review
                </Badge>
              )}
              {sweep.zero_yield > 0 && (
                <Badge tone={COVERAGE_STATUS.zero_yield.tone} size="xs">
                  {sweep.zero_yield} no recent yield
                </Badge>
              )}
              {sweep.blocked > 0 && (
                <Badge tone={COVERAGE_STATUS.blocked.tone} size="xs">
                  {sweep.blocked} blocked
                </Badge>
              )}
            </>
          ) : (
            <span className="text-xs text-gray-400 font-body">—</span>
          )
        }
      />
      <StatCard
        icon="priority_high"
        label="Priority Tracker"
        tone={trackerTone(priority?.generated_at)}
        testId="stat-card-priority-tracker"
        value={priority ? timeAgo(priority.generated_at) : "No tracker"}
        sub={
          priority ? (
            <>
              <Badge tone="neutral" size="xs" title={`Updated ${formatUtc(priority.generated_at)}`}>
                {priority.priority_sources_total} sources
              </Badge>
              <Badge tone="success" size="xs">
                {priority.with_recent_articles_12m} recent
              </Badge>
              <Badge tone="success" size="xs">
                {priority.article_collected} collected
              </Badge>
              <Badge tone="info" size="xs">
                {priority.article_covered_existing} covered
              </Badge>
              {priority.article_zero_yield > 0 && (
                <Badge tone="warning" size="xs">
                  {priority.article_zero_yield} zero-yield
                </Badge>
              )}
              {priority.article_failed > 0 && (
                <Badge tone="danger" size="xs">
                  {priority.article_failed} failed
                </Badge>
              )}
            </>
          ) : (
            <span className="text-xs text-gray-400 font-body">
              Re-run build_priority_status_tracker.cjs
            </span>
          )
        }
      />
      <StatCard
        icon="download"
        label="Last Collection"
        testId="stat-card-last-collection"
        tone={trackerTone(stats.last_collection?.completed_at)}
        value={stats.last_collection ? timeAgo(stats.last_collection.completed_at) : "No runs"}
        sub={
          stats.last_collection ? (
            <>
              <Badge tone="neutral" size="xs">{stats.last_collection.label}</Badge>
              <span className="text-xs text-gray-500 font-body">
                {stats.last_collection.sources} sources · {stats.last_collection.succeeded_tasks}/
                {stats.last_collection.total_tasks} tasks
              </span>
              {stats.last_collection.failed_tasks > 0 && (
                <Badge tone="danger" size="xs">
                  {stats.last_collection.failed_tasks} failed
                </Badge>
              )}
            </>
          ) : undefined
        }
      />
      <StatCard
        icon="verified"
        label="Scrape Jobs"
        testId="stat-card-scrape-jobs"
        tone={trackerTone(stats.scrape_jobs?.generated_at)}
        value={stats.scrape_jobs ? timeAgo(stats.scrape_jobs.generated_at) : "No data"}
        sub={
          stats.scrape_jobs ? (
            <>
              <Badge tone="success" size="xs">
                {stats.scrape_jobs.recent_completed}/{stats.scrape_jobs.recent_total} recent jobs
              </Badge>
              {stats.scrape_jobs.recent_failed > 0 && (
                <Badge tone="danger" size="xs">
                  {stats.scrape_jobs.recent_failed} failed
                </Badge>
              )}
              {stats.scrape_jobs.needs_repair > 0 && (
                <Badge tone="warning" size="xs">
                  {stats.scrape_jobs.needs_repair} need repair
                </Badge>
              )}
              {stats.scrape_jobs.verification_failed === 0 ? (
                <Badge tone="success" size="xs" icon="check_circle">
                  verification clean
                </Badge>
              ) : (
                <Badge tone="warning" size="xs">
                  {stats.scrape_jobs.verification_failed} verify fails
                </Badge>
              )}
            </>
          ) : undefined
        }
      />
      <StatCard
        icon="event_repeat"
        label="Weekly Refresh"
        testId="stat-card-weekly-refresh"
        value={
          stats.scrape_jobs?.weekly_refresh
            ? timeAgo(stats.scrape_jobs.weekly_refresh.completed_at)
            : "No runs"
        }
        sub={
          stats.scrape_jobs?.weekly_refresh ? (
            <span className="text-xs text-gray-500 font-body">
              {stats.scrape_jobs.weekly_refresh.sources} sources ·{" "}
              {stats.scrape_jobs.weekly_refresh.succeeded_tasks}/
              {stats.scrape_jobs.weekly_refresh.total_tasks} tasks
            </span>
          ) : undefined
        }
      />
    </div>
    {hasLegacyRuns && (
      <Expander label="Manual pipeline runs (legacy)" icon="history" testId="legacy-runs">
        <div className="pt-2 space-y-1.5 text-xs font-body text-gray-600">
          <p className="text-gray-400">
            One-off manual runs from the earlier collection pipeline, superseded by the
            scheduled scrape jobs above. Shown for historical reference.
          </p>
          {stats.last_probe && (
            <p>
              Playwright probe — {formatUtc(stats.last_probe.completed_at)} ·{" "}
              {stats.last_probe.sources} sources, {stats.last_probe.with_candidates} with URLs
            </p>
          )}
          {stats.last_validation && (
            <p>
              Tier validation — {formatUtc(stats.last_validation.validated_at)} ·{" "}
              {stats.last_validation.pass} pass / {stats.last_validation.warn} warn /{" "}
              {stats.last_validation.fail} fail
            </p>
          )}
          {stats.last_product_batch && (
            <p>
              Product batch — {formatUtc(stats.last_product_batch.created_at)} ·{" "}
              {stats.last_product_batch.sources} sources, {stats.last_product_batch.products}{" "}
              products
            </p>
          )}
        </div>
      </Expander>
    )}
    </div>
  );
}
