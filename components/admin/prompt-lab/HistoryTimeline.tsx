"use client";

import { Badge, Button, CopyButton, Expander } from "@/components/admin/ui";
import PromptDiff from "./PromptDiff";
import { formatDate, type PromptHistoryEntry, type PromptLabSection } from "./types";

const CHANGE_TYPE_META: Record<
  PromptHistoryEntry["changeType"],
  { icon: string; tone: "neutral" | "success" | "info"; label: string }
> = {
  baseline: { icon: "flag", tone: "neutral", label: "Baseline" },
  publish: { icon: "publish", tone: "success", label: "Published" },
  restore: { icon: "restore", tone: "info", label: "Restored" },
};

interface HistoryTimelineProps {
  section: PromptLabSection;
  onRestore: (entry: PromptHistoryEntry) => void;
}

export default function HistoryTimeline({ section, onRestore }: HistoryTimelineProps) {
  return (
    <section className="border border-gray-200 bg-white p-5">
      <h3 className="font-display text-xl text-primary">Prompt History</h3>
      {section.history.length === 0 ? (
        <p className="mt-4 text-sm font-body text-gray-500">
          History will start when the first Prompt Lab publish or restore happens.
        </p>
      ) : (
        <ol className="mt-4 relative space-y-0">
          {section.history.map((entry, index) => {
            const meta = CHANGE_TYPE_META[entry.changeType];
            const isLast = index === section.history.length - 1;
            return (
              <li
                key={entry.id}
                data-testid={`history-entry-${entry.version}`}
                className="relative flex gap-4 pb-5"
              >
                {/* Timeline rail */}
                <div className="flex flex-col items-center">
                  <span
                    className={`z-10 flex h-8 w-8 shrink-0 items-center justify-center border ${
                      meta.tone === "success"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : meta.tone === "info"
                          ? "border-blue-200 bg-blue-50 text-blue-700"
                          : "border-gray-200 bg-gray-50 text-gray-500"
                    }`}
                  >
                    <span className="material-symbols-outlined text-[16px]">{meta.icon}</span>
                  </span>
                  {!isLast && <span className="w-px flex-1 bg-gray-200" aria-hidden />}
                </div>

                <div className="flex-1 min-w-0 pt-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={meta.tone} size="xs">
                        {entry.version}
                      </Badge>
                      <span className="text-sm font-body font-semibold text-gray-800">
                        {meta.label}
                      </span>
                      <span className="text-xs font-body text-gray-400">
                        {formatDate(entry.changedAtUtc)}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      icon="restore"
                      data-testid={`restore-entry-${entry.version}`}
                      onClick={() => onRestore(entry)}
                    >
                      Restore
                    </Button>
                  </div>

                  <p className="mt-1 text-sm font-body text-gray-600">
                    {entry.note || "No note recorded."}
                  </p>
                  <p className="mt-1 text-xs font-body text-gray-400">
                    hash <span className="font-mono">{entry.promptHash}</span>
                    <CopyButton value={entry.promptHash} label="Copy hash" className="ml-1" />
                  </p>

                  <div className="mt-2 space-y-2">
                    <Expander label="View this prompt" icon="description">
                      <textarea
                        readOnly
                        value={entry.prompt}
                        className="mt-2 min-h-[160px] w-full resize-y border border-gray-200 bg-gray-50 px-3 py-2 font-mono text-xs leading-5 text-gray-700"
                      />
                    </Expander>
                    {entry.prompt.trim() !== section.currentPrompt.trim() && (
                      <Expander label="Compare to live prompt" icon="difference">
                        <div className="pt-2">
                          <PromptDiff oldText={section.currentPrompt} newText={entry.prompt} />
                        </div>
                      </Expander>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
