"use client";

import type { AggregatedSource } from "@/types/scraping";
import { Badge, CopyButton } from "@/components/admin/ui";
import { LinkButton } from "@/components/admin/ui/Button";
import {
  articleStatusInfo,
  tierInfo,
  validationInfo,
} from "@/lib/scraping-status";

function DetailGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wider text-gray-400 font-body mb-2">{title}</p>
      <div className="space-y-1.5 text-xs font-body text-gray-700">{children}</div>
    </div>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="text-gray-500 shrink-0">{label}</span>
      <span className="text-right min-w-0">{children}</span>
    </div>
  );
}

export default function SourceRowDetail({ source }: { source: AggregatedSource }) {
  const tier = tierInfo(source.collection_tier);
  const validation = validationInfo(source.validation_status);
  const articleStatus = articleStatusInfo(source.priority_article_status);
  const allGroups = [...new Set([...source.home_groups, ...source.beauty_groups])];

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-6 px-6 py-4 bg-cream-light/60 border-t border-gray-100">
      <DetailGroup title="Priority pipeline">
        {source.is_priority_source ? (
          <>
            <DetailRow label="Level">
              <Badge tone="danger" size="xs">{source.priority_level || "P?"}</Badge>
            </DetailRow>
            <DetailRow label="Tracks">
              {source.priority_tracks.length ? source.priority_tracks.join(", ") : "—"}
            </DetailRow>
            <DetailRow label="Article status">
              <Badge tone={articleStatus.tone} size="xs">{articleStatus.label}</Badge>
            </DetailRow>
            <DetailRow label="12m articles (priority)">
              {source.priority_recent_articles_12m}
            </DetailRow>
            <DetailRow label="Probe">{source.priority_probe_status || "—"}</DetailRow>
            {source.priority_quarantined === "yes" && (
              <DetailRow label="Quarantined">
                <Badge tone="warning" size="xs">yes</Badge>
              </DetailRow>
            )}
          </>
        ) : (
          <p className="text-gray-400">Not a priority source.</p>
        )}
        <DetailRow label="Groups">{allGroups.length ? allGroups.join(", ") : "—"}</DetailRow>
        <DetailRow label="Tier">
          <Badge tone={tier.tone} size="xs">{tier.label}</Badge>
        </DetailRow>
      </DetailGroup>

      <DetailGroup title="Config & policy">
        <DetailRow label="Fetch modes">
          {source.configured_fetch_modes.length
            ? source.configured_fetch_modes.map((m) => m.replace(/_/g, " ")).join(", ")
            : "—"}
        </DetailRow>
        <DetailRow label="Targets">{source.configured_target_ids.length}</DetailRow>
        <DetailRow label="Max weight">{source.source_usage_max_weight}</DetailRow>
        <DetailRow label="Required sections">
          {source.source_usage_required_sections.length}
        </DetailRow>
        <DetailRow label="Excluded sections">
          {source.source_usage_excluded_sections.length}
        </DetailRow>
        <DetailRow label="Health">
          <span>{source.health_status.replace(/_/g, " ")}</span>
        </DetailRow>
        <DetailRow label="Repair strategy">{source.repair_strategy || "—"}</DetailRow>
      </DetailGroup>

      <DetailGroup title="Runs & validation">
        <DetailRow label="Validation">
          <Badge tone={validation.tone} size="xs">{validation.label}</Badge>
        </DetailRow>
        <DetailRow label="Last run articles">
          {source.last_run_successful_articles}/{source.last_run_candidate_urls_found} candidates
        </DetailRow>
        {source.last_collection_run && (
          <DetailRow label="Collection run">
            <span className="font-mono text-[11px]">{source.last_collection_run}</span>{" "}
            <CopyButton value={source.last_collection_run} label="Copy run ID" />
          </DetailRow>
        )}
        {source.last_probe_run && (
          <DetailRow label="Probe run">
            <span className="font-mono text-[11px]">{source.last_probe_run}</span>{" "}
            <CopyButton value={source.last_probe_run} label="Copy run ID" />
          </DetailRow>
        )}
        <DetailRow label="Next action">{source.next_action || "—"}</DetailRow>
        <div className="pt-2">
          <LinkButton href={`/admin/scraping/${source.slug}`} size="sm" icon="open_in_new">
            Open full detail
          </LinkButton>
        </div>
      </DetailGroup>
    </div>
  );
}
