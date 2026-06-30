"use client";

import { Suspense, useState } from "react";
import { Button, Skeleton, Toast } from "@/components/admin/ui";
import { usePromptLab } from "@/components/admin/prompt-lab/usePromptLab";
import SectionSidebar from "@/components/admin/prompt-lab/SectionSidebar";
import SectionHeader from "@/components/admin/prompt-lab/SectionHeader";
import WorkflowStepper from "@/components/admin/prompt-lab/WorkflowStepper";
import PromptEditor from "@/components/admin/prompt-lab/PromptEditor";
import RunPanel from "@/components/admin/prompt-lab/RunPanel";
import PublishCard from "@/components/admin/prompt-lab/PublishCard";
import PublishModal from "@/components/admin/prompt-lab/PublishModal";
import HistoryTimeline from "@/components/admin/prompt-lab/HistoryTimeline";
import RestoreModal from "@/components/admin/prompt-lab/RestoreModal";
import type { PromptHistoryEntry } from "@/components/admin/prompt-lab/types";

function PromptLabSkeleton() {
  return (
    <div className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
      <div className="space-y-4">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="border border-gray-200 bg-white p-4 space-y-3">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ))}
      </div>
      <div className="space-y-6">
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    </div>
  );
}

function PromptsPageInner() {
  const lab = usePromptLab();
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<PromptHistoryEntry | null>(null);

  const section = lab.selectedSection;

  return (
    <div className="mx-auto max-w-[1680px]">
      <Toast toast={lab.toast} onDismiss={() => lab.setToast(null)} />

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-primary">Prompt Lab</h1>
          <p className="mt-1 max-w-3xl text-sm font-body text-gray-600">
            Test and publish production incremental refresh prompts for current Home and
            Beauty sections. Pick a section, edit its prompt, test it, then publish exactly
            what passed.
          </p>
        </div>
        <Button icon="refresh" disabled={lab.loading} onClick={lab.loadSections}>
          Refresh
        </Button>
      </div>

      {lab.loading && lab.sections.length === 0 ? (
        <PromptLabSkeleton />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
          <SectionSidebar
            groups={lab.groupedSections}
            selectedSection={section}
            onChoose={(next) => {
              lab.chooseSection(next);
              setPublishModalOpen(false);
              setRestoreTarget(null);
            }}
          />

          {section && (
            <main className="space-y-6">
              <SectionHeader section={section} />
              <WorkflowStepper state={lab.workflowState} />
              <PromptEditor
                section={section}
                draftPrompt={lab.draftPrompt}
                onDraftChange={lab.setDraftPrompt}
              />
              <RunPanel
                running={lab.running}
                currentRun={lab.currentRun}
                editedRun={lab.editedRun}
                draftPrompt={lab.draftPrompt}
                onRun={lab.runPrompt}
              />
              <PublishCard
                section={section}
                draftPrompt={lab.draftPrompt}
                editedRun={lab.editedRun}
                canPublish={lab.canPublish}
                onOpenPublish={() => setPublishModalOpen(true)}
              />
              <HistoryTimeline section={section} onRestore={setRestoreTarget} />
            </main>
          )}
        </div>
      )}

      {publishModalOpen && section && lab.editedRun && (
        <PublishModal
          open
          section={section}
          editedRun={lab.editedRun}
          onClose={() => setPublishModalOpen(false)}
          onPublish={lab.publishPrompt}
        />
      )}

      {restoreTarget && section && (
        <RestoreModal
          entry={restoreTarget}
          section={section}
          onClose={() => setRestoreTarget(null)}
          onRestore={lab.restorePrompt}
        />
      )}
    </div>
  );
}

export default function PromptsPage() {
  return (
    <Suspense fallback={<PromptLabSkeleton />}>
      <PromptsPageInner />
    </Suspense>
  );
}
