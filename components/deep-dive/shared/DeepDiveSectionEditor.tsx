"use client";

import { useState } from "react";
import MaterialIcon from "@/components/shared/MaterialIcon";
import ImagePicker from "@/components/home/ImagePicker";
import CitationLinks from "@/components/shared/CitationLinks";
import type { TrendImage } from "@/types/home";
import type {
  SectionRegenerationOptions,
  SourceGroupOption,
} from "@/types/regeneration";

// ---------------------------------------------------------------------------
// Field descriptors — tell the editor what fields exist in a section
// ---------------------------------------------------------------------------

export interface TextField {
  type: "text" | "textarea";
  key: string;
  label: string;
}

export interface ImageField {
  type: "image";
  key: string; // path to imageUrl
  label: string;
  alternativesKey?: string; // path to alternativeImages[]
  citationsKey?: string; // path to citationUrls[]
}

export type FieldDescriptor = TextField | ImageField;

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface DeepDiveSectionEditorProps {
  sectionKey: string;
  sectionLabel: string;
  promptEndpoint?: string;
  children: React.ReactNode;
  /** The raw section data object (e.g. data.designSignals) */
  sectionData: Record<string, unknown>;
  /** Field descriptors for the edit form */
  fields?: FieldDescriptor[];
  /** Whether to show edit controls (parent manages editing state) */
  isEditing: boolean;
  isRegenerating: boolean;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSave: (updatedData: Record<string, unknown>) => void;
  onRegenerate: (options: SectionRegenerationOptions) => void;
}

/**
 * Get a value from a nested path like "signals.0.imageUrl"
 */
function getByPath(obj: unknown, path: string): unknown {
  const parts = path.split(".");
  let current = obj;
  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/**
 * Set a value on a nested path (immutably creates a new object)
 */
function setByPath(
  obj: Record<string, unknown>,
  path: string,
  value: unknown
): Record<string, unknown> {
  const result = JSON.parse(JSON.stringify(obj));
  const parts = path.split(".");
  let current = result;
  for (let i = 0; i < parts.length - 1; i++) {
    current = current[parts[i]] as Record<string, unknown>;
  }
  current[parts[parts.length - 1]] = value;
  return result;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function DeepDiveSectionEditor({
  sectionKey,
  sectionLabel,
  promptEndpoint,
  children,
  sectionData,
  fields,
  isEditing,
  isRegenerating,
  onStartEdit,
  onCancelEdit,
  onSave,
  onRegenerate,
}: DeepDiveSectionEditorProps) {
  const [editData, setEditData] = useState<Record<string, unknown> | null>(
    null
  );
  const [promptText, setPromptText] = useState("");
  const [showRegenPanel, setShowRegenPanel] = useState(false);
  const [loadingPrompt, setLoadingPrompt] = useState(false);
  const [promptError, setPromptError] = useState<string | null>(null);
  const [sourceGroups, setSourceGroups] = useState<string[]>([]);
  const [sourceGroupsMode, setSourceGroupsMode] = useState<"all" | "custom">(
    "all"
  );
  const [sourceGroupOptions, setSourceGroupOptions] = useState<
    SourceGroupOption[]
  >([]);

  // Start editing — snapshot the current data
  function handleStartEdit() {
    setEditData(JSON.parse(JSON.stringify(sectionData)));
    onStartEdit();
  }

  function handleCancel() {
    setEditData(null);
    onCancelEdit();
  }

  function handleSave() {
    if (editData) {
      onSave(editData);
    }
    setEditData(null);
  }

  async function handleStartRegenerate() {
    setShowRegenPanel(true);
    setPromptError(null);

    if (!promptEndpoint) {
      setPromptText("");
      return;
    }

    setLoadingPrompt(true);
    try {
      const response = await fetch(promptEndpoint);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to load prompt");
      }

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
    } catch (error) {
      setPromptError(
        error instanceof Error ? error.message : "Failed to load prompt"
      );
    } finally {
      setLoadingPrompt(false);
    }
  }

  function handleRegenerate() {
    onRegenerate({
      promptOverride: promptText.trim() || undefined,
      sourceGroups: sourceGroupsMode === "custom" ? sourceGroups : [],
    });
    setShowRegenPanel(false);
    setPromptText("");
  }

  function toggleSourceGroup(groupKey: string) {
    setSourceGroups((prev) =>
      prev.includes(groupKey)
        ? prev.filter((item) => item !== groupKey)
        : [...prev, groupKey]
    );
  }

  function updateField(path: string, value: unknown) {
    if (!editData) return;
    setEditData(setByPath(editData, path, value));
  }

  // ------- Regeneration Panel -------
  if (showRegenPanel || isRegenerating) {
    return (
      <div className="relative" data-section-key={sectionKey}>
        <div className="bg-primary/5 border border-primary/10 p-6 mb-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <MaterialIcon
                name="auto_awesome"
                className="text-lg text-primary/60"
              />
              <span className="text-[10px] uppercase tracking-widest font-bold text-primary/60">
                Regenerate — {sectionLabel}
              </span>
            </div>
            {!isRegenerating && (
              <button
                onClick={() => setShowRegenPanel(false)}
                className="text-[10px] uppercase tracking-widest font-bold text-gray-400 hover:text-primary transition-colors"
              >
                Cancel
              </button>
            )}
          </div>

          {isRegenerating ? (
            <div className="flex items-center gap-3 py-4">
              <div className="w-2 h-2 bg-primary/60 rounded-full animate-pulse" />
              <span className="text-sm text-gray-500">
                Regenerating {sectionLabel}...
              </span>
            </div>
          ) : (
            <>
              {loadingPrompt ? (
                <div className="text-xs text-gray-400 py-4">Loading prompt...</div>
              ) : (
                <textarea
                  value={promptText}
                  onChange={(e) => setPromptText(e.target.value)}
                  placeholder={`Editable prompt for ${sectionLabel.toLowerCase()} regeneration`}
                  rows={10}
                  className="w-full bg-white border border-primary/10 focus:border-primary/30 focus:outline-none px-3 py-2 text-sm text-gray-700 leading-relaxed resize-y placeholder:text-gray-400 placeholder:text-xs mb-3 font-mono"
                />
              )}
              {promptError && (
                <div className="text-xs text-red-500 mb-3">{promptError}</div>
              )}
              <div className="mb-3">
                <div className="text-[9px] uppercase tracking-widest font-bold text-primary/50 mb-2">
                  Source Profile
                </div>
                <div className="flex flex-wrap gap-3 text-xs text-gray-600">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name={`deep-dive-source-mode-${sectionKey}`}
                      checked={sourceGroupsMode === "all"}
                      onChange={() => setSourceGroupsMode("all")}
                    />
                    All approved sources
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name={`deep-dive-source-mode-${sectionKey}`}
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
              <button
                data-testid={`deep-dive-regenerate-generate-${sectionKey}`}
                onClick={handleRegenerate}
                disabled={
                  loadingPrompt ||
                  !!promptError ||
                  (sourceGroupsMode === "custom" && sourceGroups.length === 0)
                }
                className="flex items-center gap-1.5 bg-primary text-white px-4 py-1.5 text-[10px] uppercase tracking-widest font-bold hover:bg-primary/90 transition-colors"
              >
                <MaterialIcon name="auto_awesome" className="text-sm" />
                Generate
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  // ------- Edit Mode -------
  if (isEditing && editData && fields) {
    return (
      <div
        className="relative border border-primary/20 bg-white p-6"
        data-section-key={sectionKey}
      >
        {/* Toolbar */}
        <div className="flex items-center justify-between mb-6 pb-3 border-b border-gray-100">
          <span className="text-[10px] uppercase tracking-widest font-bold text-primary/60">
            Editing — {sectionLabel}
          </span>
          <div className="flex items-center gap-3">
            <button
              onClick={handleCancel}
              className="text-[10px] uppercase tracking-widest font-bold text-gray-400 hover:text-primary transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              className="flex items-center gap-1.5 bg-primary text-white px-4 py-1.5 text-[10px] uppercase tracking-widest font-bold hover:bg-primary/90 transition-colors"
            >
              <MaterialIcon name="save" className="text-sm" />
              Save Changes
            </button>
          </div>
        </div>

        {/* Field editors */}
        <div className="space-y-6">
          {fields.map((field) => (
            <div key={field.key}>
              <label className="text-[9px] uppercase tracking-widest text-gray-400 font-bold block mb-1.5">
                {field.label}
              </label>

              {field.type === "text" && (
                <input
                  type="text"
                  value={(getByPath(editData, field.key) as string) || ""}
                  onChange={(e) => updateField(field.key, e.target.value)}
                  className="w-full border border-gray-200 focus:border-primary/30 focus:outline-none px-3 py-2 text-sm"
                />
              )}

              {field.type === "textarea" && (
                <textarea
                  value={(getByPath(editData, field.key) as string) || ""}
                  onChange={(e) => updateField(field.key, e.target.value)}
                  rows={3}
                  className="w-full border border-gray-200 focus:border-primary/30 focus:outline-none px-3 py-2 text-sm resize-none"
                />
              )}

              {field.type === "image" && (
                <div>
                  <ImagePicker
                    currentUrl={
                      (getByPath(editData, field.key) as string) || ""
                    }
                    alternatives={
                      field.alternativesKey
                        ? ((getByPath(editData, field.alternativesKey) as TrendImage[]) || [])
                        : []
                    }
                    onSelect={(url) => updateField(field.key, url)}
                    alt={field.label}
                  />
                  {field.citationsKey && (
                    <CitationLinks
                      citationUrls={
                        (getByPath(editData, field.citationsKey) as string[]) ||
                        []
                      }
                    />
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ------- Default: section content with hover toolbar -------
  return (
    <div className="relative group/editor" data-section-key={sectionKey}>
      {/* Hover toolbar */}
      <div className="relative z-10 mb-3 flex justify-end">
        <div className="opacity-0 group-hover/editor:opacity-100 transition-opacity flex items-center gap-2 bg-white/95 backdrop-blur-sm px-2 py-1 border border-gray-100 shadow-sm">
        <button
          onClick={handleStartEdit}
          disabled={!fields || fields.length === 0}
          className="flex items-center gap-1 bg-white shadow-sm border border-gray-200 px-3 py-1 text-[9px] uppercase tracking-widest font-bold text-gray-500 hover:text-primary hover:border-primary/30 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <MaterialIcon name="edit_note" className="text-sm" />
          Edit
        </button>
        <button
          onClick={handleStartRegenerate}
          className="flex items-center gap-1 bg-white shadow-sm border border-gray-200 px-3 py-1 text-[9px] uppercase tracking-widest font-bold text-gray-500 hover:text-primary hover:border-primary/30 transition-colors"
        >
          <MaterialIcon name="auto_awesome" className="text-sm" />
          Regenerate
        </button>
        </div>
      </div>

      {children}
    </div>
  );
}
