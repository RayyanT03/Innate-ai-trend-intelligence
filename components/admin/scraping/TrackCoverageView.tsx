"use client";

import Link from "next/link";
import type { AggregatedSource } from "@/types/scraping";
import { Badge, Card, EmptyState } from "@/components/admin/ui";
import { coverageInfo } from "@/lib/scraping-status";

interface TrackCoverageViewProps {
  sources: AggregatedSource[];
}

interface TrackSection {
  key: string;
  title: string;
  filter: (s: AggregatedSource) => boolean;
}

const SECTIONS: TrackSection[] = [
  {
    key: "home",
    title: "Priority Home",
    filter: (s) =>
      s.is_priority_source && s.priority_tracks.some((t) => t.toLowerCase().includes("home")),
  },
  {
    key: "beauty",
    title: "Priority Beauty",
    filter: (s) =>
      s.is_priority_source && s.priority_tracks.some((t) => t.toLowerCase().includes("beauty")),
  },
  {
    key: "non-priority",
    title: "Non-Priority",
    filter: (s) => !s.is_priority_source,
  },
];

function SectionTable({ title, list }: { title: string; list: AggregatedSource[] }) {
  const sorted = [...list].sort((a, b) => {
    const urgencyDelta =
      coverageInfo(a.coverage_assessment).urgency - coverageInfo(b.coverage_assessment).urgency;
    if (urgencyDelta !== 0) return urgencyDelta;
    return a.source_name.localeCompare(b.source_name);
  });

  const counts = new Map<string, number>();
  for (const source of list) {
    counts.set(source.coverage_assessment, (counts.get(source.coverage_assessment) ?? 0) + 1);
  }

  return (
    <Card
      title={title}
      icon="track_changes"
      padding={false}
      actions={
        <div className="flex flex-wrap gap-1">
          {[...counts.entries()].map(([assessment, count]) => {
            const info = coverageInfo(assessment);
            return (
              <Badge key={assessment} tone={info.tone} size="xs" title={info.help}>
                {count} {info.label.toLowerCase()}
              </Badge>
            );
          })}
        </div>
      }
    >
      {sorted.length === 0 ? (
        <p className="px-5 py-4 text-xs text-gray-400 font-body">No sources in this track.</p>
      ) : (
        <table className="w-full text-sm font-body">
          <thead>
            <tr className="border-b border-gray-100 text-left">
              <th className="px-5 py-2.5 text-xs uppercase tracking-wider text-gray-400 font-medium">
                Source
              </th>
              <th className="px-5 py-2.5 text-xs uppercase tracking-wider text-gray-400 font-medium">
                Coverage
              </th>
              <th className="px-5 py-2.5 text-xs uppercase tracking-wider text-gray-400 font-medium text-right">
                12m Articles
              </th>
              <th className="px-5 py-2.5 text-xs uppercase tracking-wider text-gray-400 font-medium">
                Next Action
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((source) => {
              const coverage = coverageInfo(source.coverage_assessment);
              return (
                <tr key={source.slug} className="border-b border-gray-50 hover:bg-cream/40">
                  <td className="px-5 py-2.5">
                    <Link
                      href={`/admin/scraping/${source.slug}`}
                      className="text-primary hover:underline font-medium"
                    >
                      {source.source_name}
                    </Link>
                  </td>
                  <td className="px-5 py-2.5">
                    <Badge tone={coverage.tone} dot size="xs" title={coverage.help}>
                      {coverage.label}
                    </Badge>
                  </td>
                  <td className="px-5 py-2.5 text-right text-gray-700 tabular-nums">
                    {source.recent_articles_12m}
                  </td>
                  <td className="px-5 py-2.5 max-w-[280px]">
                    <span
                      className="block text-xs text-gray-500 truncate"
                      title={source.next_action}
                    >
                      {source.next_action || "—"}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export default function TrackCoverageView({ sources }: TrackCoverageViewProps) {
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
    <div className="space-y-6" data-testid="track-coverage-view">
      {SECTIONS.map((section) => (
        <SectionTable
          key={section.key}
          title={section.title}
          list={sources.filter(section.filter)}
        />
      ))}
    </div>
  );
}
