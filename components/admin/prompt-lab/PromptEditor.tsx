"use client";

import { useState } from "react";
import { Badge, Button, Expander } from "@/components/admin/ui";
import PromptDiff from "./PromptDiff";
import { promptChanged, type PromptLabSection } from "./types";

interface PromptEditorProps {
  section: PromptLabSection;
  draftPrompt: string;
  onDraftChange: (value: string) => void;
}

function ReadOnlyBlock({ label, value }: { label: string; value: string | null }) {
  return (
    <label className="block">
      <span className="block text-xs font-body font-semibold uppercase text-gray-500 mb-2">
        {label}
      </span>
      <textarea
        readOnly
        value={value || "No separate prompt block for this production route."}
        className="min-h-[140px] w-full resize-y border border-gray-200 bg-gray-50 px-3 py-2 font-mono text-xs leading-5 text-gray-700"
      />
    </label>
  );
}

export default function PromptEditor({
  section,
  draftPrompt,
  onDraftChange,
}: PromptEditorProps) {
  const [tab, setTab] = useState<"edit" | "diff">("edit");
  const dirty = promptChanged(section, draftPrompt);

  return (
    <section className="border border-gray-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="font-display text-xl text-primary">
            {section.promptParts.editablePromptLabel}
          </h3>
          <p className="mt-1 text-sm font-body text-gray-600">
            This is the only part you edit; the shared context below is read-only.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {dirty && (
            <>
              <Badge tone="warning" icon="edit">
                Modified
              </Badge>
              <Button
                size="sm"
                variant="ghost"
                icon="undo"
                onClick={() => onDraftChange(section.currentPrompt)}
              >
                Reset to live
              </Button>
            </>
          )}
          <div role="group" aria-label="Editor view" className="inline-flex border border-gray-300 bg-white">
            <button
              type="button"
              aria-pressed={tab === "edit"}
              onClick={() => setTab("edit")}
              className={`px-3 py-1.5 text-xs font-body font-medium ${
                tab === "edit" ? "bg-primary text-white" : "text-gray-600 hover:bg-cream"
              }`}
            >
              Edit
            </button>
            <button
              type="button"
              aria-pressed={tab === "diff"}
              disabled={!dirty}
              title={dirty ? "Compare your edits to the live prompt" : "No changes to compare yet"}
              onClick={() => setTab("diff")}
              className={`border-l border-gray-300 px-3 py-1.5 text-xs font-body font-medium disabled:cursor-not-allowed disabled:opacity-40 ${
                tab === "diff" ? "bg-primary text-white" : "text-gray-600 hover:bg-cream"
              }`}
            >
              Diff vs live
            </button>
          </div>
        </div>
      </div>

      {tab === "diff" && dirty ? (
        <PromptDiff oldText={section.currentPrompt} newText={draftPrompt} />
      ) : (
        <label className="block">
          <span className="mb-2 block text-xs font-body font-semibold uppercase text-gray-500">
            Edited Prompt
          </span>
          <textarea
            value={draftPrompt}
            onChange={(event) => onDraftChange(event.target.value)}
            spellCheck={false}
            className="min-h-[320px] w-full resize-y border border-gray-300 bg-white px-3 py-2 font-mono text-xs leading-5 text-gray-900 focus:border-primary focus:outline-none"
          />
        </label>
      )}
      <p className="mt-1 text-right text-[11px] font-body text-gray-400">
        {draftPrompt.length.toLocaleString()} characters
      </p>

      <div className="mt-4 space-y-3">
        <Expander
          label={`View shared context (read-only): ${section.promptParts.masterPromptLabel} & ${section.promptParts.outputFormatLabel}`}
          icon="lock"
          testId="shared-context"
        >
          <div className="grid gap-4 lg:grid-cols-2 pt-2">
            <ReadOnlyBlock
              label={section.promptParts.masterPromptLabel}
              value={section.promptParts.masterPrompt}
            />
            <ReadOnlyBlock
              label={section.promptParts.outputFormatLabel}
              value={section.promptParts.outputFormat}
            />
          </div>
          {section.promptParts.masterPrompt && (
            <p className="mt-3 text-xs font-body text-gray-500">
              These shared texts apply to all category sections.{" "}
              <a
                href="/admin/prompts/shared"
                className="text-primary underline hover:no-underline"
              >
                Edit them in Shared Prompts
              </a>
              .
            </p>
          )}
        </Expander>
        <Expander label="View current production prompt (read-only)" icon="visibility" testId="current-prompt">
          <div className="pt-2">
            <ReadOnlyBlock label="Current Production Prompt" value={section.currentPrompt} />
          </div>
        </Expander>
      </div>
    </section>
  );
}
