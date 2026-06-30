"use client";

import { useEffect, useMemo, useState } from "react";
import type { SourceGroupOption } from "@/types/regeneration";

export type RefreshMode = "incremental" | "full";

export interface RefreshConfirmOptions {
  // Selected source groups for this run. Empty array = all approved sources.
  // Omitted entirely when the section doesn't support source-group selection.
  sourceGroups?: string[];
}

const ALL_REFRESH_MODES: RefreshMode[] = ["incremental", "full"];

interface RefreshModalProps {
  onConfirm: (mode: RefreshMode, options?: RefreshConfirmOptions) => void;
  onCancel: () => void;
  sectionName?: string;
  allowedModes?: RefreshMode[];
  // When provided (and non-empty), the modal shows a source-group picker that
  // lets an admin scope which approved sources this refresh draws from. Only
  // meaningful for sections whose refresh actually filters sources (the
  // category sections via generate-section), so the caller decides whether to
  // pass it in.
  sourceGroupOptions?: SourceGroupOption[];
  initialSourceGroups?: string[];
  initialSourceGroupsMode?: "all" | "custom";
}

export default function RefreshModal({
  onConfirm,
  onCancel,
  sectionName,
  allowedModes,
  sourceGroupOptions,
  initialSourceGroups,
  initialSourceGroupsMode,
}: RefreshModalProps) {
  const visibleModes = useMemo(
    () => (allowedModes?.length ? allowedModes : ALL_REFRESH_MODES),
    [allowedModes]
  );
  const [mode, setMode] = useState<RefreshMode>(visibleModes[0] || "incremental");

  useEffect(() => {
    if (!visibleModes.includes(mode)) {
      setMode(visibleModes[0] || "incremental");
    }
  }, [mode, visibleModes]);

  const sourceGroupSelectionEnabled = Boolean(sourceGroupOptions?.length);
  const [sourceGroups, setSourceGroups] = useState<string[]>(
    initialSourceGroups ?? []
  );
  const [sourceGroupsMode, setSourceGroupsMode] = useState<"all" | "custom">(
    initialSourceGroupsMode ?? "all"
  );

  // Re-seed selection if the caller resolves the stored config after mount.
  useEffect(() => {
    setSourceGroups(initialSourceGroups ?? []);
  }, [initialSourceGroups]);
  useEffect(() => {
    setSourceGroupsMode(initialSourceGroupsMode ?? "all");
  }, [initialSourceGroupsMode]);

  function toggleSourceGroup(groupKey: string) {
    setSourceGroups((prev) =>
      prev.includes(groupKey)
        ? prev.filter((item) => item !== groupKey)
        : [...prev, groupKey]
    );
  }

  const customWithNoGroups =
    sourceGroupSelectionEnabled &&
    sourceGroupsMode === "custom" &&
    sourceGroups.length === 0;

  const incrementalModeAllowed = visibleModes.includes("incremental");
  const fullModeAllowed = visibleModes.includes("full");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      onClick={onCancel}
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-primary/30 backdrop-blur-sm" />

      {/* Modal */}
      <div
        className="relative w-full max-w-[420px] mx-4 bg-white shadow-2xl border border-stone-200/60 rounded-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top accent */}
        <div className="h-[2px] bg-gradient-to-r from-transparent via-amber-400/50 to-transparent" />

        <div className="px-8 pt-7 pb-8">
          {/* Header */}
          <h3 className="font-display text-2xl text-primary leading-tight">
            Refresh Intelligence
          </h3>
          {sectionName && (
            <p className="text-[10px] uppercase tracking-[0.2em] text-gray-400 font-bold mt-1">
              {sectionName}
            </p>
          )}

          {/* Options */}
          <div className="mt-6 space-y-3">
            {incrementalModeAllowed && (
              <label
                className={`flex items-start gap-3.5 p-4 rounded-lg border cursor-pointer transition-all ${
                  mode === "incremental"
                    ? "border-primary/20 bg-stone-50/80"
                    : "border-stone-200/60 hover:border-stone-300"
                }`}
                onClick={() => setMode("incremental")}
              >
                <div className="mt-0.5">
                  <div
                    className={`w-4 h-4 rounded-full border-2 flex items-center justify-center transition-colors ${
                      mode === "incremental"
                        ? "border-primary"
                        : "border-stone-300"
                    }`}
                  >
                    {mode === "incremental" && (
                      <div className="w-2 h-2 rounded-full bg-primary" />
                    )}
                  </div>
                </div>
                <div className="flex-1 min-w-0">
                  <span className="text-sm font-semibold text-primary block">
                    Incremental
                  </span>
                  <span className="text-xs text-gray-400 leading-relaxed block mt-0.5">
                    Search for new signals not already captured. Existing cards
                    stay.
                  </span>
                </div>
              </label>
            )}

            {fullModeAllowed && (
              <label
                className={`flex items-start gap-3.5 p-4 rounded-lg border cursor-pointer transition-all ${
                  mode === "full"
                    ? "border-primary/20 bg-stone-50/80"
                    : "border-stone-200/60 hover:border-stone-300"
                }`}
                onClick={() => setMode("full")}
              >
                <div className="mt-0.5">
                  <div
                    className={`w-4 h-4 rounded-full border-2 flex items-center justify-center transition-colors ${
                      mode === "full" ? "border-primary" : "border-stone-300"
                    }`}
                  >
                    {mode === "full" && (
                      <div className="w-2 h-2 rounded-full bg-primary" />
                    )}
                  </div>
                </div>
                <div className="flex-1 min-w-0">
                  <span className="text-sm font-semibold text-primary block">
                    Full (all 6)
                  </span>
                  <span className="text-xs text-gray-400 leading-relaxed block mt-0.5">
                    Run a complete new generation. Produces 6 fresh cards.
                  </span>
                </div>
              </label>
            )}
          </div>

          {/* Source profile — scope which approved sources this refresh draws from */}
          {sourceGroupSelectionEnabled && (
            <div className="mt-6">
              <div className="text-[9px] uppercase tracking-widest font-bold text-primary/50 mb-2">
                Source Profile
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-gray-600">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name={`refresh-source-mode-${sectionName ?? "section"}`}
                    checked={sourceGroupsMode === "all"}
                    onChange={() => setSourceGroupsMode("all")}
                  />
                  All approved sources
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name={`refresh-source-mode-${sectionName ?? "section"}`}
                    checked={sourceGroupsMode === "custom"}
                    onChange={() => setSourceGroupsMode("custom")}
                  />
                  Custom source groups
                </label>
              </div>
              {sourceGroupsMode === "custom" && (
                <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 border border-primary/10 bg-stone-50/60 p-3 rounded-lg">
                  {sourceGroupOptions!.map((option) => (
                    <label
                      key={option.key}
                      className="inline-flex items-center gap-2 text-xs text-gray-600 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={sourceGroups.includes(option.key)}
                        onChange={() => toggleSourceGroup(option.key)}
                      />
                      <span>
                        {option.label} ({option.count})
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Actions */}
          <button
            onClick={() => {
              const effectiveMode = visibleModes.includes(mode)
                ? mode
                : visibleModes[0];
              if (sourceGroupSelectionEnabled) {
                onConfirm(effectiveMode, {
                  sourceGroups:
                    sourceGroupsMode === "custom" ? sourceGroups : [],
                });
              } else {
                onConfirm(effectiveMode);
              }
            }}
            disabled={customWithNoGroups}
            className="mt-6 w-full py-3 bg-primary text-white text-[11px] uppercase tracking-[0.2em] font-bold hover:bg-primary/90 transition-colors rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Begin Refresh
          </button>
          <button
            onClick={onCancel}
            className="mt-2.5 w-full py-2 text-[10px] uppercase tracking-[0.2em] text-gray-400 hover:text-primary font-bold transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
