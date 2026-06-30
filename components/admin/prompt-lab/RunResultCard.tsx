"use client";

import { Badge, Skeleton } from "@/components/admin/ui";
import {
  asOutputCards,
  formatDate,
  statusLabel,
  stringify,
  type PromptLabCheck,
  type PromptLabRun,
  type RunStatus,
} from "./types";

function statusTone(status: RunStatus): "success" | "warning" | "danger" {
  if (status === "publishable") return "success";
  if (status === "clean-no-output") return "warning";
  return "danger";
}

function checkIcon(status: PromptLabCheck["status"]): { icon: string; className: string } {
  if (status === "pass") return { icon: "check_circle", className: "text-emerald-700" };
  if (status === "warn") return { icon: "warning", className: "text-amber-700" };
  return { icon: "error", className: "text-red-700" };
}

export function RunResultSkeleton({ title }: { title: string }) {
  return (
    <div className="border border-gray-200 bg-white p-4">
      <p className="text-xs font-body uppercase text-gray-500">{title}</p>
      <Skeleton className="mt-3 h-6 w-40" />
      <Skeleton className="mt-3 h-4 w-full" />
      <Skeleton className="mt-2 h-4 w-3/4" />
      <Skeleton className="mt-4 h-20 w-full" />
    </div>
  );
}

export default function RunResultCard({
  title,
  run,
  testId,
}: {
  title: string;
  run: PromptLabRun | null;
  testId?: string;
}) {
  if (!run) {
    return (
      <div className="border border-dashed border-gray-300 bg-white p-4" data-testid={testId}>
        <p className="text-sm font-body text-gray-500">{title}: no run yet.</p>
      </div>
    );
  }

  const cards = asOutputCards(run.responseBody).slice(0, 4);
  const tone = statusTone(run.evaluation.status);

  return (
    <div className="border border-gray-200 bg-white p-4" data-testid={testId}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs font-body uppercase text-gray-500">{title}</p>
        <Badge tone={tone} icon={tone === "success" ? "check_circle" : tone === "warning" ? "warning" : "error"}>
          {statusLabel(run.evaluation.status)}
          {run.evaluation.status === "publishable" &&
            ` — ${run.evaluation.outputCount} output${run.evaluation.outputCount === 1 ? "" : "s"} produced`}
        </Badge>
      </div>

      <p className="mt-3 text-sm font-body text-gray-700">{run.evaluation.message}</p>

      {run.evaluation.blockingReasons.length > 0 && (
        <ul className="mt-2 space-y-1 border border-red-200 bg-red-50 p-2 text-xs font-body text-red-800">
          {run.evaluation.blockingReasons.map((reason, i) => (
            <li key={i}>• {reason}</li>
          ))}
        </ul>
      )}

      <div className="mt-4 space-y-2">
        {run.evaluation.checks.map((check) => {
          const { icon, className } = checkIcon(check.status);
          return (
            <div key={check.label} className="flex gap-2 text-sm font-body">
              <span className={`material-symbols-outlined text-[17px] ${className}`}>{icon}</span>
              <div>
                <p className="font-semibold text-gray-800">{check.label}</p>
                <p className="text-gray-500">{check.detail}</p>
              </div>
            </div>
          );
        })}
      </div>

      {cards.length > 0 && (
        <div className="mt-4 border-t border-gray-100 pt-4">
          <p className="mb-2 text-xs font-body font-semibold uppercase text-gray-500">
            Output Preview
          </p>
          <div className="grid gap-2">
            {cards.map((card, index) => (
              <div key={index} className="border border-gray-100 bg-gray-50 p-3">
                <p className="font-body text-sm font-semibold text-primary">
                  {String(card.title || card.themeName || card.name || "Untitled")}
                </p>
                <p className="mt-1 line-clamp-2 text-xs font-body text-gray-600">
                  {String(card.description || card.why || card.summary || "")}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      <details className="mt-4 border-t border-gray-100 pt-3">
        <summary className="cursor-pointer text-xs font-body font-semibold uppercase text-gray-500">
          Technical details
        </summary>
        <p className="mt-2 text-xs font-body text-gray-500">
          Prompt hash <span className="font-mono text-primary">{run.promptHash}</span> · HTTP{" "}
          {run.responseStatus} · {formatDate(run.createdAtUtc)}
        </p>
        <p className="mt-2 text-xs font-body font-semibold uppercase text-gray-500">
          Raw Response
        </p>
        <pre className="mt-1 max-h-96 overflow-auto bg-gray-950 p-3 text-xs leading-5 text-gray-100">
          {stringify(run.responseBody)}
        </pre>
        <p className="mt-2 text-xs font-body font-semibold uppercase text-gray-500">
          Request Payload
        </p>
        <pre className="mt-1 max-h-60 overflow-auto bg-gray-950 p-3 text-xs leading-5 text-gray-100">
          {stringify(run.requestPayload)}
        </pre>
      </details>
    </div>
  );
}
