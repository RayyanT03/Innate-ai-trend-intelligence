"use client";

import { useEffect, useState } from "react";
import MaterialIcon from "@/components/shared/MaterialIcon";
import type {
  SectionRegenerationOptions,
  SourceGroupOption,
} from "@/types/regeneration";

interface HubRegeneratePanelProps {
  sectionId: string;
  sectionDescription: string;
  onGenerate: (options: SectionRegenerationOptions) => void;
  onCancel: () => void;
  apiBasePath: "/api/home" | "/api/beauty" | "/api/beauty-skin-body";
  panelTestIdPrefix: string;
  generateButtonTestId: string;
  sourceModeNamePrefix: string;
}

export default function HubRegeneratePanel({
  sectionId,
  sectionDescription,
  onGenerate,
  onCancel,
  apiBasePath,
  panelTestIdPrefix,
  generateButtonTestId,
  sourceModeNamePrefix,
}: HubRegeneratePanelProps) {
  const [promptText, setPromptText] = useState("");
  const [sourceGroups, setSourceGroups] = useState<string[]>([]);
  const [sourceGroupsMode, setSourceGroupsMode] = useState<"all" | "custom">(
    "all"
  );
  const [sourceGroupOptions, setSourceGroupOptions] = useState<
    SourceGroupOption[]
  >([]);
  const [isLoadingPrompt, setIsLoadingPrompt] = useState(true);
  const [promptError, setPromptError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadPrompt() {
      setIsLoadingPrompt(true);
      setPromptError(null);
      try {
        const response = await fetch(
          `${apiBasePath}/generate-section?sectionId=${sectionId}`
        );
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Failed to load prompt");
        }

        if (!cancelled) {
          setPromptText(data.prompt || "");
          setSourceGroups(
            Array.isArray(data.sectionConfig?.sourceGroups)
              ? data.sectionConfig.sourceGroups
              : []
          );
          setSourceGroupsMode(
            data.sectionConfig?.sourceGroupsMode === "custom" ? "custom" : "all"
          );
          setSourceGroupOptions(
            Array.isArray(data.sourceGroupOptions) ? data.sourceGroupOptions : []
          );
        }
      } catch (error) {
        if (!cancelled) {
          setPromptError(
            error instanceof Error ? error.message : "Failed to load prompt"
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoadingPrompt(false);
        }
      }
    }

    void loadPrompt();

    return () => {
      cancelled = true;
    };
  }, [apiBasePath, sectionId]);

  function toggleSourceGroup(groupKey: string) {
    setSourceGroups((prev) =>
      prev.includes(groupKey)
        ? prev.filter((item) => item !== groupKey)
        : [...prev, groupKey]
    );
  }

  function handleGenerate() {
    const options: SectionRegenerationOptions = {
      promptOverride: promptText.trim() || undefined,
      sourceGroups: sourceGroupsMode === "custom" ? sourceGroups : [],
    };
    onGenerate(options);
  }

  return (
    <div
      data-testid={`${panelTestIdPrefix}-${sectionId}`}
      className="bg-primary/5 border border-primary/10 p-4 mb-6 animate-in fade-in slide-in-from-top-2 duration-200"
    >
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <MaterialIcon name="auto_awesome" className="text-lg text-primary/60" />
          <span className="text-[10px] uppercase tracking-widest font-bold text-primary/60">
            Regenerate — {sectionDescription}
          </span>
        </div>
        <button
          onClick={onCancel}
          className="text-[10px] uppercase tracking-widest font-bold text-gray-400 hover:text-primary transition-colors"
        >
          Cancel
        </button>
      </div>

      <div className="mb-3">
        <div className="text-[9px] uppercase tracking-widest font-bold text-primary/50 mb-2">
          Editable Prompt
        </div>
        {isLoadingPrompt ? (
          <div className="text-xs text-gray-400 py-4">Loading prompt...</div>
        ) : (
          <textarea
            value={promptText}
            onChange={(e) => setPromptText(e.target.value)}
            placeholder={`Regeneration prompt for ${sectionDescription}`}
            rows={10}
            className="w-full bg-white border border-primary/10 focus:border-primary/30 focus:outline-none px-3 py-2 text-sm text-gray-700 leading-relaxed resize-y placeholder:text-gray-400 placeholder:text-xs font-mono"
          />
        )}
        {promptError && (
          <div className="text-xs text-red-500 mt-2">{promptError}</div>
        )}
      </div>

      <div className="mb-4">
        <div className="text-[9px] uppercase tracking-widest font-bold text-primary/50 mb-2">
          Source Profile
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-gray-600">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="radio"
              name={`${sourceModeNamePrefix}-${sectionId}`}
              checked={sourceGroupsMode === "all"}
              onChange={() => setSourceGroupsMode("all")}
            />
            All approved sources
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="radio"
              name={`${sourceModeNamePrefix}-${sectionId}`}
              checked={sourceGroupsMode === "custom"}
              onChange={() => setSourceGroupsMode("custom")}
            />
            Custom source groups
          </label>
        </div>
        {sourceGroupsMode === "custom" && (
          <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-2 border border-primary/10 bg-white p-3">
            {sourceGroupOptions.map((option) => (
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

      <div className="flex items-center gap-3">
        <button
          data-testid={generateButtonTestId}
          onClick={handleGenerate}
          disabled={
            isLoadingPrompt ||
            !!promptError ||
            (sourceGroupsMode === "custom" && sourceGroups.length === 0)
          }
          className="flex items-center gap-1.5 bg-primary text-white px-4 py-1.5 text-[10px] uppercase tracking-widest font-bold hover:bg-primary/90 transition-colors"
        >
          <MaterialIcon name="auto_awesome" className="text-sm" />
          Generate
        </button>
        <span className="text-[9px] text-gray-400">
          This will use AI to create new content for this section
        </span>
      </div>
    </div>
  );
}
