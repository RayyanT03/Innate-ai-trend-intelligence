"use client";

import { useMemo } from "react";
import { diffLines, type DiffLine, type WordSegment } from "@/lib/text-diff";

interface PromptDiffProps {
  /** The live/current prompt (left side of the comparison). */
  oldText: string;
  /** The edited prompt (right side of the comparison). */
  newText: string;
}

function SegmentSpans({ segments, op }: { segments: WordSegment[]; op: "added" | "removed" }) {
  return (
    <>
      {segments.map((segment, i) =>
        segment.op === "same" ? (
          <span key={i}>{segment.text}</span>
        ) : (
          <mark
            key={i}
            className={
              op === "added"
                ? "bg-emerald-200/80 text-emerald-950"
                : "bg-red-200/80 text-red-950 line-through decoration-red-400"
            }
          >
            {/* Make whitespace-only changes visible instead of invisible. */}
            {/^\s+$/.test(segment.text) ? (
              <span className="opacity-60">{segment.text.replace(/ /g, "·").replace(/\t/g, "→")}</span>
            ) : (
              segment.text
            )}
          </mark>
        )
      )}
    </>
  );
}

function DiffRow({ line }: { line: DiffLine }) {
  const rowClass =
    line.op === "added"
      ? "bg-emerald-50"
      : line.op === "removed"
        ? "bg-red-50"
        : "bg-white";
  const marker = line.op === "added" ? "+" : line.op === "removed" ? "−" : " ";
  const markerClass =
    line.op === "added"
      ? "text-emerald-700"
      : line.op === "removed"
        ? "text-red-700"
        : "text-gray-300";

  return (
    <div className={`flex ${rowClass}`}>
      <span className="w-10 shrink-0 select-none border-r border-gray-100 px-1 text-right text-gray-300">
        {line.oldLine ?? ""}
      </span>
      <span className="w-10 shrink-0 select-none border-r border-gray-100 px-1 text-right text-gray-300">
        {line.newLine ?? ""}
      </span>
      <span className={`w-5 shrink-0 select-none text-center font-semibold ${markerClass}`}>
        {marker}
      </span>
      <span className="whitespace-pre-wrap break-all pr-2">
        {line.segments && line.op !== "same" ? (
          <SegmentSpans segments={line.segments} op={line.op} />
        ) : (
          line.text || " "
        )}
      </span>
    </div>
  );
}

export default function PromptDiff({ oldText, newText }: PromptDiffProps) {
  const diff = useMemo(() => diffLines(oldText, newText), [oldText, newText]);

  if (diff.tooLarge) {
    return (
      <p className="border border-amber-200 bg-amber-50 p-3 text-sm font-body text-amber-800">
        The prompt is too large to diff in the browser. The editor content is still exactly
        what will be tested.
      </p>
    );
  }

  if (diff.addedCount === 0 && diff.removedCount === 0) {
    return (
      <p className="border border-gray-200 bg-gray-50 p-3 text-sm font-body text-gray-500">
        No changes vs the live prompt.
      </p>
    );
  }

  return (
    <div data-testid="diff-view">
      <p className="mb-2 text-xs font-body text-gray-500">
        <span className="font-semibold text-emerald-700">+{diff.addedCount}</span> /{" "}
        <span className="font-semibold text-red-700">−{diff.removedCount}</span> lines vs live ·
        whitespace changes shown as <span className="font-mono">·</span> and{" "}
        <span className="font-mono">→</span>
      </p>
      <div className="max-h-[420px] overflow-auto border border-gray-200 font-mono text-xs leading-5">
        {diff.lines.map((line, i) => (
          <DiffRow key={i} line={line} />
        ))}
      </div>
    </div>
  );
}
