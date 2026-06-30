"use client";

import { Badge, CopyButton, Expander } from "@/components/admin/ui";
import { formatDate, hubLabel, type PromptLabSection } from "./types";

export default function SectionHeader({ section }: { section: PromptLabSection }) {
  const liveStatus =
    section.currentPromptSource === "default"
      ? "using the default prompt file"
      : "using a production override";

  return (
    <section className="border border-gray-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-body font-semibold uppercase text-gray-500">
            {hubLabel(section.hub)} / {section.sectionType}
          </p>
          <h2 className="mt-1 font-display text-2xl text-primary">{section.title}</h2>
          <p className="mt-1 text-sm font-body text-gray-600">
            {section.subtitle || section.sectionId}
          </p>
          {/* Plain-language live status first; hashes live in the expander. */}
          <p className="mt-2 text-sm font-body text-gray-600">
            Live prompt: {liveStatus}, last updated {formatDate(section.configUpdatedAtUtc)}.
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <Badge tone="info" icon="memory" title="Generation engine for this section">
            {section.processSummary.providerLabel}
          </Badge>
          <Badge tone="neutral" size="xs" title="How prompt tests run">
            scheduled incremental dry-run
          </Badge>
        </div>
      </div>

      <Expander label="Technical details" icon="settings" className="mt-4" testId="technical-details">
        <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2 pt-2 text-sm font-body">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-gray-500">Route</dt>
            <dd className="font-mono text-xs text-primary break-all text-right">
              {section.endpoint}
              <CopyButton value={section.endpoint} label="Copy route" className="ml-1" />
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-gray-500">Current prompt hash</dt>
            <dd className="font-mono text-xs text-primary">
              {section.currentPromptHash}
              <CopyButton value={section.currentPromptHash} label="Copy hash" className="ml-1" />
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-gray-500">Default prompt hash</dt>
            <dd className="font-mono text-xs text-gray-600">{section.defaultPromptHash}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-gray-500">Source groups</dt>
            <dd className="text-right text-gray-700">
              {section.sourceGroups.length
                ? section.sourceGroups.join(", ")
                : "All production groups"}
            </dd>
          </div>
        </dl>
      </Expander>
    </section>
  );
}
