"use client";

import { useEffect, useMemo, useState } from "react";

import MaterialIcon from "@/components/shared/MaterialIcon";

interface SectionPromptEditorModalProps {
  sectionId: string;
  sectionName: string;
  loadEndpoint: string;
  saveEndpoint: string;
  onClose: () => void;
  onSaved?: (nextPrompt: string) => void;
}

interface PromptConfigResponse {
  prompt: string;
  promptParts?: {
    masterPrompt?: string | null;
    masterPromptLabel?: string;
    editablePrompt?: string;
    editablePromptLabel?: string;
    outputFormat?: string | null;
    outputFormatLabel?: string;
  };
  sectionConfig?: {
    promptOverride?: string;
    updatedAtUtc?: string;
  };
}

interface ReadOnlyPromptBlockProps {
  label: string;
  value: string | null;
  emptyMessage: string;
}

function ReadOnlyPromptBlock({
  label,
  value,
  emptyMessage,
}: ReadOnlyPromptBlockProps) {
  return (
    <div className="border border-primary/10 bg-[#faf7f2]">
      <div className="border-b border-primary/10 px-4 py-3">
        <p className="text-[10px] uppercase tracking-[0.2em] font-bold text-primary/50">
          {label}
        </p>
      </div>
      <div className="px-4 py-4">
        {value ? (
          <textarea
            value={value}
            readOnly
            aria-label={label}
            className="min-h-[16rem] w-full resize-y border border-primary/10 bg-white px-4 py-4 font-mono text-xs leading-5 text-primary/80"
            spellCheck={false}
          />
        ) : (
          <p className="text-xs leading-5 text-gray-500">{emptyMessage}</p>
        )}
      </div>
    </div>
  );
}

export default function SectionPromptEditorModal({
  sectionId,
  sectionName,
  loadEndpoint,
  saveEndpoint,
  onClose,
  onSaved,
}: SectionPromptEditorModalProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [originalPrompt, setOriginalPrompt] = useState("");
  const [updatedAtUtc, setUpdatedAtUtc] = useState<string | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [masterPrompt, setMasterPrompt] = useState<string | null>(null);
  const [masterPromptLabel, setMasterPromptLabel] = useState("Shared Master Prompt");
  const [editablePromptLabel, setEditablePromptLabel] = useState("Section Prompt");
  const [outputFormat, setOutputFormat] = useState<string | null>(null);
  const [outputFormatLabel, setOutputFormatLabel] = useState("JSON Output Contract");

  useEffect(() => {
    let active = true;

    async function loadConfig() {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(loadEndpoint);
        const payload = (await response.json()) as PromptConfigResponse;
        if (!response.ok) {
          throw new Error(
            (payload as { error?: string }).error || "Failed to load prompt"
          );
        }
        if (!active) {
          return;
        }
        const nextPrompt = payload.promptParts?.editablePrompt || payload.prompt || "";
        setPrompt(nextPrompt);
        setOriginalPrompt(nextPrompt);
        setUpdatedAtUtc(payload.sectionConfig?.updatedAtUtc || null);
        setMasterPrompt(payload.promptParts?.masterPrompt || null);
        setMasterPromptLabel(
          payload.promptParts?.masterPromptLabel || "Shared Master Prompt"
        );
        setEditablePromptLabel(
          payload.promptParts?.editablePromptLabel || "Section Prompt"
        );
        setOutputFormat(payload.promptParts?.outputFormat || null);
        setOutputFormatLabel(
          payload.promptParts?.outputFormatLabel || "JSON Output Contract"
        );
      } catch (err) {
        if (!active) {
          return;
        }
        setError(err instanceof Error ? err.message : "Failed to load prompt");
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadConfig();

    return () => {
      active = false;
    };
  }, [loadEndpoint]);

  const hasChanges = useMemo(
    () => prompt.trim() !== originalPrompt.trim(),
    [originalPrompt, prompt]
  );

  async function handleConfirmSave() {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(saveEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sectionId,
          promptOverride: prompt,
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || "Failed to save prompt");
      }
      onSaved?.(prompt);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save prompt");
      setShowConfirm(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[80] bg-black/30 backdrop-blur-sm flex items-center justify-center overflow-y-auto px-4 py-6">
      <div className="flex max-h-[calc(100svh-2rem)] w-full max-w-4xl flex-col overflow-hidden bg-white border border-primary/10 shadow-2xl">
        <div className="px-6 py-5 border-b border-primary/10 flex items-start justify-between gap-4">
          <div>
            <p className="text-[10px] uppercase tracking-[0.25em] font-bold text-primary/45">
              Edit Section Prompt
            </p>
            <h3 className="font-display text-3xl text-primary mt-2">
              {sectionName}
            </h3>
            <p className="text-sm text-gray-500 mt-2 max-w-2xl">
              The editable field below changes only the section-level prompt used
              for future refreshes and regenerations. The shared master prompt and
              JSON output contract are shown separately so they are not confused
              with the editable section prompt.
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-primary/50 hover:text-primary transition-colors"
            aria-label="Close prompt editor"
          >
            <MaterialIcon name="close" className="text-2xl" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {updatedAtUtc && (
            <p className="text-[10px] uppercase tracking-[0.2em] text-gray-400 font-bold">
              Last prompt change: {updatedAtUtc}
            </p>
          )}

          {error && (
            <div className="px-4 py-3 bg-red-50 border border-red-100 text-sm text-red-700">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-16 text-center text-sm text-gray-500">
              Loading prompt configuration...
            </div>
          ) : (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                <ReadOnlyPromptBlock
                  label={masterPromptLabel}
                  value={masterPrompt}
                  emptyMessage="No separate shared master prompt is configured for this flow."
                />

                <ReadOnlyPromptBlock
                  label={outputFormatLabel}
                  value={outputFormat}
                  emptyMessage="No separate output contract is configured for this flow."
                />
              </div>

              <div className="space-y-2">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] font-bold text-primary/50">
                    {editablePromptLabel}
                  </p>
                  <p className="mt-2 text-xs text-gray-500">
                    This is the only prompt block edited here.
                  </p>
                </div>
                <textarea
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  className="w-full min-h-[420px] border border-primary/10 px-4 py-4 text-sm leading-6 text-primary resize-y focus:outline-none focus:ring-2 focus:ring-primary/20"
                  spellCheck={false}
                />
              </div>

              <div className="flex items-center justify-between gap-4 border-t border-primary/10 pt-4">
                <div className="text-xs text-gray-500">
                  Save only when you want future generations to use this new
                  prompt.
                </div>
                <div className="flex items-center gap-3">
                  <button
                    onClick={onClose}
                    className="px-4 py-2 text-[10px] uppercase tracking-widest font-bold text-primary/60 hover:text-primary"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => setShowConfirm(true)}
                    disabled={!hasChanges || saving}
                    className="inline-flex items-center gap-2 bg-primary text-white px-5 py-2 text-[10px] uppercase tracking-widest font-bold hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <MaterialIcon name="save" className="text-base" />
                    Save Prompt
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {showConfirm && (
          <div className="border-t border-primary/10 bg-[#f7f3ed] px-6 py-5 shrink-0">
            <p className="text-[10px] uppercase tracking-[0.2em] font-bold text-primary/50 mb-2">
              Confirm Prompt Change
            </p>
            <p className="text-sm text-primary/80 max-w-3xl">
              You are about to change the saved section-level generation prompt for{" "}
              <span className="font-semibold">{sectionName}</span>. This will
              affect future client-visible generation results. The shared master
              prompt and output contract will not change. Are you sure you want
              to save this edit?
            </p>
            <div className="mt-4 flex items-center justify-end gap-3">
              <button
                onClick={() => setShowConfirm(false)}
                className="px-4 py-2 text-[10px] uppercase tracking-widest font-bold text-primary/60 hover:text-primary"
              >
                Review Again
              </button>
              <button
                onClick={handleConfirmSave}
                disabled={saving}
                className="inline-flex items-center gap-2 bg-primary text-white px-5 py-2 text-[10px] uppercase tracking-widest font-bold hover:bg-primary/90 disabled:opacity-50"
              >
                <MaterialIcon name="warning" className="text-base" />
                {saving ? "Saving..." : "Yes, Save Prompt"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
