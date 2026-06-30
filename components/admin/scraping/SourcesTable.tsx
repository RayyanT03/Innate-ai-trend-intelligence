"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import type { AggregatedSource } from "@/types/scraping";
import { ageDays, formatUtc, timeAgo } from "@/lib/format-time";
import { Badge, EmptyState } from "@/components/admin/ui";
import {
  coverageInfo,
  lastRunTone,
  tierInfo,
  validationInfo,
  type StatusTone,
} from "@/lib/scraping-status";
import SourceRowDetail from "./SourceRowDetail";

interface SourcesTableProps {
  sources: AggregatedSource[];
  /** "compact" shows the 7 key columns; "detailed" appends the technical ones. */
  columns?: "compact" | "detailed";
}

const TONE_TEXT: Record<StatusTone, string> = {
  success: "text-emerald-700",
  info: "text-blue-700",
  warning: "text-amber-700",
  danger: "text-red-700",
  neutral: "text-gray-400",
};

function Th({
  children,
  align = "left",
}: {
  children: React.ReactNode;
  align?: "left" | "right";
}) {
  return (
    <th
      className={`px-4 py-3 text-xs uppercase tracking-wider text-gray-400 font-medium ${
        align === "right" ? "text-right" : "text-left"
      }`}
    >
      {children}
    </th>
  );
}

export default function SourcesTable({ sources, columns = "compact" }: SourcesTableProps) {
  const [expandedSlug, setExpandedSlug] = useState<string | null>(null);
  const detailed = columns === "detailed";
  const columnCount = detailed ? 11 : 7;

  if (sources.length === 0) {
    return (
      <EmptyState
        icon="search_off"
        title="No sources match your filters"
        description="Try clearing the segment filter or broadening your search."
      />
    );
  }

  return (
    <div className="bg-white shadow-sm border border-gray-100 overflow-x-auto">
      <table className="w-full text-sm font-body">
        <thead>
          <tr className="border-b border-gray-100 text-left">
            <Th>Source</Th>
            <Th>Priority</Th>
            <Th>Coverage</Th>
            <Th align="right">12m Articles</Th>
            <Th>Last Run</Th>
            <Th>Next Action</Th>
            {detailed && (
              <>
                <Th>Groups</Th>
                <Th>Tier</Th>
                <Th>Policy / Health</Th>
                <Th>Validation</Th>
              </>
            )}
            <Th align="right">
              <span className="sr-only">Details</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {sources.map((source) => {
            const coverage = coverageInfo(source.coverage_assessment);
            const tier = tierInfo(source.collection_tier);
            const validation = validationInfo(source.validation_status);
            const runDays = ageDays(source.last_run_completed_at_utc);
            const runTone = lastRunTone(runDays);
            const expanded = expandedSlug === source.slug;
            const uniqueGroups = [...new Set([...source.home_groups, ...source.beauty_groups])];

            return (
              <Fragment key={source.slug}>
                <tr
                  className={`border-b border-gray-50 transition-colors ${
                    expanded ? "bg-cream/60" : "hover:bg-cream/40"
                  }`}
                >
                  <td className="px-4 py-3">
                    <Link
                      href={`/admin/scraping/${source.slug}`}
                      className="text-primary hover:underline font-medium"
                    >
                      {source.source_name}
                    </Link>
                    <div className="flex gap-1 mt-1">
                      {source.in_home && (
                        <span className="text-[10px] px-1.5 py-0.5 bg-blue-50 text-blue-600">
                          HOME
                        </span>
                      )}
                      {source.in_beauty && (
                        <span className="text-[10px] px-1.5 py-0.5 bg-pink-50 text-pink-600">
                          BEAUTY
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {source.is_priority_source ? (
                      <div className="flex items-center gap-1">
                        <Badge tone="danger" size="xs">
                          {source.priority_level || "P?"}
                        </Badge>
                        {source.priority_quarantined === "yes" && (
                          <Badge tone="warning" size="xs" icon="warning" title="Quarantined">
                            Q
                          </Badge>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-gray-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={coverage.tone} dot title={coverage.help}>
                      {coverage.label}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right text-gray-700 tabular-nums">
                    {source.recent_articles_12m}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`text-xs font-medium ${TONE_TEXT[runTone]}`}
                      title={formatUtc(source.last_run_completed_at_utc)}
                    >
                      {timeAgo(source.last_run_completed_at_utc)}
                    </span>
                  </td>
                  <td className="px-4 py-3 max-w-[220px]">
                    <span className="block text-xs text-gray-500 truncate" title={source.next_action}>
                      {source.next_action || "—"}
                    </span>
                  </td>
                  {detailed && (
                    <>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1 max-w-[160px]">
                          {uniqueGroups.slice(0, 3).map((g) => (
                            <span
                              key={g}
                              className="text-[10px] px-1.5 py-0.5 bg-gray-100 text-gray-600"
                            >
                              {g}
                            </span>
                          ))}
                          {uniqueGroups.length > 3 && (
                            <span className="text-[10px] text-gray-400">
                              +{uniqueGroups.length - 3}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={tier.tone} size="xs">
                          {tier.label}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 min-w-[180px]">
                        <div className="space-y-1 text-[11px] text-gray-500">
                          <span className="px-1.5 py-0.5 bg-gray-100 text-gray-700">
                            weight max {source.source_usage_max_weight}
                          </span>
                          <div>
                            {source.health_status.replace(/_/g, " ")}
                            {source.repair_strategy ? ` · ${source.repair_strategy}` : ""}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={validation.tone} size="xs">
                          {validation.label}
                        </Badge>
                      </td>
                    </>
                  )}
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      aria-expanded={expanded}
                      aria-label={`${expanded ? "Hide" : "Show"} details for ${source.source_name}`}
                      data-testid={`row-expand-${source.slug}`}
                      onClick={() => setExpandedSlug(expanded ? null : source.slug)}
                      className="text-gray-400 hover:text-primary transition-colors"
                    >
                      <span
                        className={`material-symbols-outlined text-[20px] transition-transform ${
                          expanded ? "rotate-180" : ""
                        }`}
                      >
                        expand_more
                      </span>
                    </button>
                  </td>
                </tr>
                {expanded && (
                  <tr className="border-b border-gray-100" data-testid={`row-detail-${source.slug}`}>
                    <td colSpan={columnCount} className="p-0">
                      <SourceRowDetail source={source} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
