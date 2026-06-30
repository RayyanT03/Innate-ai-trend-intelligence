"use client";

import { useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import SectionPromptEditorModal from "@/components/hubs/SectionPromptEditorModal";
import { startSectionGenerationPolling } from "@/components/hubs/section-generation-polling";
import type { HomeData, HomeTrendSection } from "@/types/home";
import type { SectionRegenerationOptions } from "@/types/regeneration";

export interface HubSectionProps {
  section: HomeTrendSection;
  readOnly?: boolean;
  canUseGlobalControls?: boolean;
  canManageCardPoolControls?: boolean;
  onRegenerate?: (options: SectionRegenerationOptions) => void;
  isRegenerating?: boolean;
  onEdit?: () => void;
  onEditPrompt?: () => void;
  isEditing?: boolean;
  onHistorical?: () => void;
  isHistoryOpen?: boolean;
  onSave?: (updated: HomeTrendSection) => Promise<void>;
  onVersionSwitch?: (version: string) => void;
}

interface HubPageClientProps {
  initialSections: HomeData;
  apiBasePath: "/api/home" | "/api/beauty" | "/api/beauty-skin-body";
  SectionComponent: ComponentType<HubSectionProps>;
  readOnly?: boolean;
  canUseGlobalControls?: boolean;
  canManageCardPoolControls?: boolean;
}

function supportsPromptEditing(
  apiBasePath: HubPageClientProps["apiBasePath"]
): boolean {
  return apiBasePath === "/api/home" || apiBasePath === "/api/beauty";
}

export default function HubPageClient({
  initialSections,
  apiBasePath,
  SectionComponent,
  readOnly = false,
  canUseGlobalControls,
  canManageCardPoolControls,
}: HubPageClientProps) {
  const allowGlobalControls = !readOnly && canUseGlobalControls !== false;
  const allowCardPoolControls =
    !readOnly &&
    (canManageCardPoolControls ?? allowGlobalControls) !== false;
  const [sections, setSections] = useState<HomeData>(initialSections);
  const [activeVersions, setActiveVersions] = useState<Record<string, string>>(
    () =>
      Object.fromEntries(
        initialSections.map((section) => [section.id, section.activeVersion || "seed"])
      )
  );
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [promptSectionId, setPromptSectionId] = useState<string | null>(null);
  const [historySectionId, setHistorySectionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const pollingStopRef = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      pollingStopRef.current?.();
      pollingStopRef.current = null;
    },
    []
  );

  const handleRegenerate = useCallback(
    async (sectionId: string, options: SectionRegenerationOptions) => {
      if (regeneratingId) return;

      setRegeneratingId(sectionId);
      setError(null);
      setInfo(null);

      try {
        const response = await fetch(`${apiBasePath}/generate-section`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sectionId,
            background: true,
            ...(options.promptOverride
              ? { promptOverride: options.promptOverride }
              : {}),
            ...(options.sourceGroups !== undefined
              ? { sourceGroups: options.sourceGroups }
              : {}),
          }),
        });

        const result = await response.json();

        if (!response.ok) {
          const data = result;
          throw new Error(data.error || `Regeneration failed (${response.status})`);
        }

        if (response.status === 202 || result.status === "pending") {
          setInfo(
            result.message ||
              "Regeneration is running in the background. This page will refresh when it completes."
          );
          pollingStopRef.current?.();
          pollingStopRef.current = startSectionGenerationPolling({
            statusEndpoint: `${apiBasePath}/section-generation-status?sectionId=${encodeURIComponent(
              sectionId
            )}`,
            onPending: () => {
              setRegeneratingId(sectionId);
            },
            onReady: () => {
              pollingStopRef.current = null;
              window.location.reload();
            },
            onFailed: (state) => {
              pollingStopRef.current = null;
              setRegeneratingId(null);
              setInfo(null);
              setError(state.error || "Regeneration failed");
            },
            onError: (pollError) => {
              pollingStopRef.current = null;
              setRegeneratingId(null);
              setInfo(null);
              setError(pollError.message);
            },
          });
          return;
        }

        const newSection = result.data as HomeTrendSection;
        const nextVersion =
          typeof result.version === "string"
            ? result.version
            : activeVersions[sectionId] || "seed";
        setSections((prev) =>
          prev.map((s) =>
            s.id === sectionId
              ? { ...newSection, activeVersion: nextVersion }
              : s
          )
        );
        setActiveVersions((prev) => ({ ...prev, [sectionId]: nextVersion }));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Regeneration failed");
      } finally {
        if (!pollingStopRef.current) {
          setRegeneratingId(null);
        }
      }
    },
    [activeVersions, apiBasePath, regeneratingId]
  );

  const handleEdit = useCallback(
    (sectionId: string) => {
      setEditingSectionId((prev) => (prev === sectionId ? null : sectionId));
      setHistorySectionId(null);
    },
    []
  );

  const handleHistorical = useCallback((sectionId: string) => {
    setHistorySectionId((prev) => (prev === sectionId ? null : sectionId));
    setEditingSectionId(null);
  }, []);

  const handleEditPrompt = useCallback((sectionId: string) => {
    setPromptSectionId(sectionId);
    setEditingSectionId(null);
    setHistorySectionId(null);
  }, []);

  const handleSaveSection = useCallback(
    async (sectionId: string, updatedSection: HomeTrendSection) => {
      const response = await fetch(`${apiBasePath}/update-section`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sectionId,
          section: updatedSection,
          expectedVersion: activeVersions[sectionId] || "seed",
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Save failed");
      }

      const nextVersion =
        typeof data.version === "string"
          ? data.version
          : activeVersions[sectionId] || "seed";
      setSections((prev) =>
        prev.map((s) =>
          s.id === sectionId
            ? { ...updatedSection, activeVersion: nextVersion }
            : s
        )
      );
      setActiveVersions((prev) => ({ ...prev, [sectionId]: nextVersion }));
      setEditingSectionId(null);
    },
    [activeVersions, apiBasePath]
  );

  const handleVersionSwitch = useCallback(
    async (sectionId: string, version: string) => {
      try {
        const response = await fetch(
          `${apiBasePath}/section-versions?sectionId=${sectionId}&version=${version}`,
          { method: "POST" }
        );

        if (!response.ok) {
          throw new Error("Failed to switch version");
        }

        window.location.reload();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Version switch failed");
      }
    },
    [apiBasePath]
  );

  return (
    <main className="max-w-7xl mx-auto px-6 space-y-24 pb-32">
      {error && (
        <div className="bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-600 flex items-center justify-between">
          <span>{error}</span>
          <button
            onClick={() => setError(null)}
            className="text-red-400 hover:text-red-600 text-xs uppercase tracking-widest font-bold"
          >
            Dismiss
          </button>
        </div>
      )}

      {info && (
        <div className="bg-amber-50 border border-amber-100 px-4 py-3 text-sm text-amber-800 flex items-center justify-between">
          <span>{info}</span>
          <button
            onClick={() => setInfo(null)}
            className="text-amber-500 hover:text-amber-700 text-xs uppercase tracking-widest font-bold"
          >
            Dismiss
          </button>
        </div>
      )}

      {sections.map((section) => (
        <SectionComponent
          key={section.id}
          section={section}
          readOnly={readOnly}
          canUseGlobalControls={allowGlobalControls}
          canManageCardPoolControls={allowCardPoolControls}
          onRegenerate={
            !allowGlobalControls
              ? undefined
              : (options) => handleRegenerate(section.id, options)
          }
          isRegenerating={allowGlobalControls ? regeneratingId === section.id : false}
          onEdit={readOnly ? undefined : () => handleEdit(section.id)}
          onEditPrompt={
            !allowGlobalControls || !supportsPromptEditing(apiBasePath)
              ? undefined
              : () => handleEditPrompt(section.id)
          }
          isEditing={readOnly ? false : editingSectionId === section.id}
          onHistorical={allowGlobalControls ? () => handleHistorical(section.id) : undefined}
          isHistoryOpen={allowGlobalControls ? historySectionId === section.id : false}
          onSave={
            readOnly ? undefined : (updated) => handleSaveSection(section.id, updated)
          }
          onVersionSwitch={
            allowGlobalControls
              ? (version) => handleVersionSwitch(section.id, version)
              : undefined
          }
        />
      ))}

      {allowGlobalControls && promptSectionId && supportsPromptEditing(apiBasePath) && (
        <SectionPromptEditorModal
          sectionId={promptSectionId}
          sectionName={
            sections.find((section) => section.id === promptSectionId)?.title ||
            promptSectionId
          }
          loadEndpoint={`${apiBasePath}/generate-section?sectionId=${encodeURIComponent(promptSectionId)}`}
          saveEndpoint={`${apiBasePath}/section-config`}
          onClose={() => setPromptSectionId(null)}
        />
      )}
    </main>
  );
}
