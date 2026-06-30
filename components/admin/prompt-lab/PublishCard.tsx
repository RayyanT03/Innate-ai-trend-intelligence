"use client";

import { Button } from "@/components/admin/ui";
import { promptChanged, type PromptLabRun, type PromptLabSection } from "./types";

interface PublishCardProps {
  section: PromptLabSection;
  draftPrompt: string;
  editedRun: PromptLabRun | null;
  canPublish: boolean;
  onOpenPublish: () => void;
}

export default function PublishCard({
  section,
  draftPrompt,
  editedRun,
  canPublish,
  onOpenPublish,
}: PublishCardProps) {
  return (
    <section className="border border-gray-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="font-display text-xl text-primary">Publish</h3>
          <p className="mt-1 text-sm font-body text-gray-600">
            Publishing is enabled only after the exact edited prompt passes a production
            dry-run. What goes live is the tested version.
          </p>
        </div>
        <Button variant="primary" icon="publish" disabled={!canPublish} onClick={onOpenPublish}>
          Publish Edited Prompt
        </Button>
      </div>
      {!canPublish && (
        <p className="mt-3 text-sm font-body text-gray-500">
          {editedRun && editedRun.prompt.trim() !== draftPrompt.trim()
            ? "The edited prompt has changed since the last passing run."
            : promptChanged(section, draftPrompt)
              ? "Run the edited prompt and wait for a passing result."
              : "Edit the prompt before publishing."}
        </p>
      )}
    </section>
  );
}
