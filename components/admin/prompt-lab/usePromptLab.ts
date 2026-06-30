"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { ToastState } from "@/components/admin/ui";
import {
  computeCanPublish,
  computeWorkflowState,
  selectedKey,
  statusLabel,
  type PromptHistoryEntry,
  type PromptLabRun,
  type PromptLabSection,
} from "./types";

/**
 * All Prompt Lab state and API calls. The page and presentational
 * components consume this hook; none of them fetch on their own.
 */
export function usePromptLab() {
  const searchParams = useSearchParams();
  const [sections, setSections] = useState<PromptLabSection[]>([]);
  const [activeKey, setActiveKey] = useState("");
  const [draftPrompt, setDraftPrompt] = useState("");
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState<"current" | "edited" | null>(null);
  const [currentRun, setCurrentRun] = useState<PromptLabRun | null>(null);
  const [editedRun, setEditedRun] = useState<PromptLabRun | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const selectedSection = useMemo(
    () => sections.find((section) => selectedKey(section) === activeKey) || null,
    [activeKey, sections]
  );

  const showToast = useCallback((tone: ToastState["tone"], message: string) => {
    setToast({ message, tone });
    window.setTimeout(() => setToast(null), 5000);
  }, []);

  const loadSections = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/prompt-lab/sections");
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Failed to load Prompt Lab.");
      }
      const nextSections = data.sections as PromptLabSection[];
      setSections(nextSections);

      const requestedHub =
        searchParams.get("hub") === "beauty" ||
        searchParams.get("category") === "beauty"
          ? "beauty"
          : "home";
      const requestedSectionId = searchParams.get("sectionId");
      const preferred =
        nextSections.find(
          (section) =>
            section.hub === requestedHub &&
            (!requestedSectionId || section.sectionId === requestedSectionId)
        ) || nextSections[0];
      if (preferred) {
        setActiveKey((previous) =>
          previous && nextSections.some((section) => selectedKey(section) === previous)
            ? previous
            : selectedKey(preferred)
        );
      }
    } catch (error) {
      showToast(
        "error",
        error instanceof Error ? error.message : "Failed to load Prompt Lab."
      );
    } finally {
      setLoading(false);
    }
  }, [searchParams, showToast]);

  useEffect(() => {
    loadSections();
  }, [loadSections]);

  // Reset the working state whenever the selected section changes.
  useEffect(() => {
    if (!selectedSection) return;
    setDraftPrompt(selectedSection.currentPrompt);
    setCurrentRun(null);
    setEditedRun(null);
  }, [selectedSection]);

  const chooseSection = useCallback((section: PromptLabSection) => {
    setActiveKey(selectedKey(section));
    window.history.replaceState(
      null,
      "",
      `/admin/prompts?hub=${section.hub}&sectionId=${section.sectionId}`
    );
  }, []);

  const runPrompt = useCallback(
    async (kind: "current" | "edited") => {
      if (!selectedSection) return;
      setRunning(kind);
      try {
        // The exact raw draft is sent — no trimming or normalization — so
        // what you typed is byte-for-byte what gets tested.
        const promptOverride =
          kind === "current" ? selectedSection.currentPrompt : draftPrompt;
        const response = await fetch("/api/admin/prompt-lab/run", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            hub: selectedSection.hub,
            sectionId: selectedSection.sectionId,
            promptOverride,
          }),
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Prompt test failed.");
        }
        const run = data.run as PromptLabRun;
        if (kind === "current") {
          setCurrentRun(run);
        } else {
          setEditedRun(run);
        }
        showToast(
          run.evaluation.publishable ? "success" : "error",
          `${kind === "current" ? "Current" : "Edited"} prompt test: ${statusLabel(run.evaluation.status)}`
        );
      } catch (error) {
        showToast(
          "error",
          error instanceof Error ? error.message : "Prompt test failed."
        );
      } finally {
        setRunning(null);
      }
    },
    [selectedSection, draftPrompt, showToast]
  );

  const canPublish = computeCanPublish(selectedSection, editedRun, draftPrompt);

  const publishPrompt = useCallback(
    async (note: string): Promise<boolean> => {
      if (!canPublish || !editedRun) return false;
      try {
        const response = await fetch("/api/admin/prompt-lab/publish", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: editedRun.id, note }),
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Publish failed.");
        }
        showToast("success", "Production prompt published with history saved.");
        await loadSections();
        return true;
      } catch (error) {
        showToast(
          "error",
          error instanceof Error ? error.message : "Publish failed."
        );
        return false;
      }
    },
    [canPublish, editedRun, loadSections, showToast]
  );

  const restorePrompt = useCallback(
    async (entry: PromptHistoryEntry, note: string): Promise<boolean> => {
      if (!selectedSection) return false;
      try {
        const response = await fetch("/api/admin/prompt-lab/history", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            hub: selectedSection.hub,
            sectionId: selectedSection.sectionId,
            historyId: entry.id,
            note,
          }),
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Restore failed.");
        }
        showToast("success", `Restored ${entry.version} and saved a new history entry.`);
        await loadSections();
        return true;
      } catch (error) {
        showToast(
          "error",
          error instanceof Error ? error.message : "Restore failed."
        );
        return false;
      }
    },
    [selectedSection, loadSections, showToast]
  );

  const groupedSections = useMemo(
    () => ({
      homeThemes: sections.filter((s) => s.hub === "home" && s.sectionType === "theme"),
      homeCategories: sections.filter((s) => s.hub === "home" && s.sectionType === "category"),
      beautyThemes: sections.filter((s) => s.hub === "beauty" && s.sectionType === "theme"),
      beautyCategories: sections.filter((s) => s.hub === "beauty" && s.sectionType === "category"),
    }),
    [sections]
  );

  const workflowState = computeWorkflowState({
    section: selectedSection,
    draftPrompt,
    editedRun,
    running,
  });

  return {
    sections,
    groupedSections,
    selectedSection,
    draftPrompt,
    setDraftPrompt,
    loading,
    running,
    currentRun,
    editedRun,
    toast,
    setToast,
    canPublish,
    workflowState,
    loadSections,
    chooseSection,
    runPrompt,
    publishPrompt,
    restorePrompt,
    showToast,
  };
}
