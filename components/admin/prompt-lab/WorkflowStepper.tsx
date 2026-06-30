"use client";

import type { WorkflowState } from "./types";

const STEPS = [
  { key: "edit", label: "Edit", icon: "edit" },
  { key: "test", label: "Test", icon: "science" },
  { key: "review", label: "Review", icon: "fact_check" },
  { key: "publish", label: "Publish", icon: "publish" },
] as const;

function stepProgress(state: WorkflowState): number {
  // Index of the step the user is currently ON.
  switch (state) {
    case "live":
      return 0;
    case "edited-untested":
      return 1;
    case "testing":
      return 1;
    case "tested-failing":
      return 2;
    case "tested-passing":
      return 3;
  }
}

const HINTS: Record<WorkflowState, string> = {
  live: "This matches the live prompt. Edit it to start a change.",
  "edited-untested": "You have unsaved edits. Run the edited prompt to test it.",
  testing: "Testing your edited prompt through the production dry-run…",
  "tested-failing":
    "The last test didn't pass. Review the results below, adjust the prompt, and test again.",
  "tested-passing":
    "Your tested prompt passed. You can publish exactly what was tested.",
};

export default function WorkflowStepper({ state }: { state: WorkflowState }) {
  const progress = stepProgress(state);

  return (
    <div
      data-testid="workflow-state"
      data-state={state}
      className="border border-gray-200 bg-white px-5 py-4"
    >
      <ol className="flex flex-wrap items-center gap-2">
        {STEPS.map((step, index) => {
          const reached = index <= progress;
          const isCurrent = index === progress;
          return (
            <li key={step.key} className="flex items-center gap-2">
              {index > 0 && (
                <span
                  className={`hidden sm:block h-px w-8 ${reached ? "bg-primary" : "bg-gray-200"}`}
                  aria-hidden
                />
              )}
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-body font-semibold uppercase tracking-wide ${
                  isCurrent
                    ? "bg-primary text-white"
                    : reached
                      ? "bg-primary/10 text-primary"
                      : "bg-gray-100 text-gray-400"
                }`}
              >
                <span className="material-symbols-outlined text-[14px]">{step.icon}</span>
                {index + 1}. {step.label}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-sm font-body text-gray-600">{HINTS[state]}</p>
    </div>
  );
}
