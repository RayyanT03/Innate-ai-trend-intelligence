"use client";

import { Button } from "@/components/admin/ui";
import RunResultCard, { RunResultSkeleton } from "./RunResultCard";
import type { PromptLabRun } from "./types";

interface RunPanelProps {
  running: "current" | "edited" | null;
  currentRun: PromptLabRun | null;
  editedRun: PromptLabRun | null;
  draftPrompt: string;
  onRun: (kind: "current" | "edited") => void;
}

export default function RunPanel({
  running,
  currentRun,
  editedRun,
  draftPrompt,
  onRun,
}: RunPanelProps) {
  return (
    <section className="border border-gray-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-xl text-primary">Production Process Test</h3>
          <p className="mt-1 text-sm font-body text-gray-600">
            Both buttons call the same dry-run production refresh path for this section —
            nothing is saved or published by a test.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            icon="play_arrow"
            loading={running === "current"}
            disabled={Boolean(running)}
            onClick={() => onRun("current")}
          >
            {running === "current" ? "Running..." : "Run Current"}
          </Button>
          <Button
            variant="primary"
            icon="science"
            loading={running === "edited"}
            disabled={Boolean(running) || !draftPrompt.trim()}
            onClick={() => onRun("edited")}
          >
            {running === "edited" ? "Running..." : "Run Edited"}
          </Button>
        </div>
      </div>

      <div className="mt-5 grid gap-4 xl:grid-cols-2">
        {running === "current" ? (
          <RunResultSkeleton title="Current production prompt" />
        ) : (
          <RunResultCard
            title="Current production prompt"
            run={currentRun}
            testId="run-result-current"
          />
        )}
        {running === "edited" ? (
          <RunResultSkeleton title="Edited prompt" />
        ) : (
          <RunResultCard title="Edited prompt" run={editedRun} testId="run-result-edited" />
        )}
      </div>
    </section>
  );
}
