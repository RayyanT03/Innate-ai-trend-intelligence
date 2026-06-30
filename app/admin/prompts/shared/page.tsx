"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Badge,
  Button,
  Expander,
  Modal,
  Skeleton,
  Toast,
  type ToastState,
} from "@/components/admin/ui";
import PageHeader from "@/components/admin/ui/PageHeader";
import PromptDiff from "@/components/admin/prompt-lab/PromptDiff";
import RunResultCard, {
  RunResultSkeleton,
} from "@/components/admin/prompt-lab/RunResultCard";
import {
  formatDate,
  type PromptLabRun,
  type PromptLabSection,
} from "@/components/admin/prompt-lab/types";
import { diffLines } from "@/lib/text-diff";

interface SharedPrompts {
  homeMasterPrompt: string;
  beautyMasterPrompt: string;
  homeOutputFormat: string;
  beautyOutputFormat: string;
}

interface SharedPromptHistoryEntry {
  id: string;
  version: string;
  homeMasterPrompt: string;
  beautyMasterPrompt: string;
  homeOutputFormat: string;
  beautyOutputFormat: string;
  homeMasterPromptHash: string;
  beautyMasterPromptHash: string;
  homeOutputFormatHash: string;
  beautyOutputFormatHash: string;
  masterPrompt?: string;
  masterPromptHash?: string;
  changedAtUtc: string;
  changeType: "baseline" | "publish" | "restore";
  note?: string;
}

type FieldKey = keyof SharedPrompts;

const FIELDS: Array<{ key: FieldKey; title: string; description: string }> = [
  {
    key: "homeMasterPrompt",
    title: "Home Master Context Prompt",
    description:
      "The system context prepended to every Home category section — Home audience, retailer profiles, source quality rules.",
  },
  {
    key: "beautyMasterPrompt",
    title: "Beauty Master Context Prompt",
    description:
      "The system context prepended to every Beauty category section — Beauty audience, retailer profiles, source quality rules.",
  },
  {
    key: "homeOutputFormat",
    title: "Home JSON Output Contract",
    description:
      "The output format rules appended to every Home category prompt. Field names here must match what the app parses.",
  },
  {
    key: "beautyOutputFormat",
    title: "Beauty JSON Output Contract",
    description:
      "The output format rules appended to every Beauty category prompt. Field names here must match what the app parses.",
  },
];

function FieldEditor({
  field,
  liveValue,
  draftValue,
  onChange,
}: {
  field: (typeof FIELDS)[number];
  liveValue: string;
  draftValue: string;
  onChange: (value: string) => void;
}) {
  const [tab, setTab] = useState<"edit" | "diff">("edit");
  const dirty = draftValue !== liveValue;

  return (
    <section
      className="border border-gray-200 bg-white p-5"
      data-testid={`shared-editor-${field.key}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="font-display text-xl text-primary">{field.title}</h3>
          <p className="mt-1 text-sm font-body text-gray-600 max-w-2xl">
            {field.description}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {dirty && (
            <>
              <Badge tone="warning" icon="edit">
                Modified
              </Badge>
              <Button size="sm" variant="ghost" icon="undo" onClick={() => onChange(liveValue)}>
                Reset to live
              </Button>
            </>
          )}
          <div role="group" aria-label="Editor view" className="inline-flex border border-gray-300 bg-white">
            <button
              type="button"
              aria-pressed={tab === "edit"}
              onClick={() => setTab("edit")}
              className={`px-3 py-1.5 text-xs font-body font-medium ${
                tab === "edit" ? "bg-primary text-white" : "text-gray-600 hover:bg-cream"
              }`}
            >
              Edit
            </button>
            <button
              type="button"
              aria-pressed={tab === "diff"}
              disabled={!dirty}
              title={dirty ? "Compare your edits to the live text" : "No changes to compare yet"}
              onClick={() => setTab("diff")}
              className={`border-l border-gray-300 px-3 py-1.5 text-xs font-body font-medium disabled:cursor-not-allowed disabled:opacity-40 ${
                tab === "diff" ? "bg-primary text-white" : "text-gray-600 hover:bg-cream"
              }`}
            >
              Diff vs live
            </button>
          </div>
        </div>
      </div>

      {tab === "diff" && dirty ? (
        <PromptDiff oldText={liveValue} newText={draftValue} />
      ) : (
        <label className="block">
          <span className="sr-only">{field.title}</span>
          <textarea
            value={draftValue}
            onChange={(event) => onChange(event.target.value)}
            spellCheck={false}
            aria-label={field.title}
            className="min-h-[220px] w-full resize-y border border-gray-300 bg-white px-3 py-2 font-mono text-xs leading-5 text-gray-900 focus:border-primary focus:outline-none"
          />
        </label>
      )}
      <p className="mt-1 text-right text-[11px] font-body text-gray-400">
        {draftValue.length.toLocaleString()} characters
      </p>
    </section>
  );
}

export default function SharedPromptsPage() {
  const [live, setLive] = useState<SharedPrompts | null>(null);
  const [drafts, setDrafts] = useState<SharedPrompts | null>(null);
  const [history, setHistory] = useState<SharedPromptHistoryEntry[]>([]);
  const [sections, setSections] = useState<PromptLabSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<SharedPromptHistoryEntry | null>(null);

  // Post-publish verification dry-run.
  const [verifySectionKey, setVerifySectionKey] = useState("");
  const [verifyRunning, setVerifyRunning] = useState(false);
  const [verifyRun, setVerifyRun] = useState<PromptLabRun | null>(null);
  const [justPublished, setJustPublished] = useState(false);

  const showToast = useCallback((tone: ToastState["tone"], message: string) => {
    setToast({ message, tone });
    window.setTimeout(() => setToast(null), 6000);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sharedRes, sectionsRes] = await Promise.all([
        fetch("/api/admin/prompt-lab/shared-prompts"),
        fetch("/api/admin/prompt-lab/sections"),
      ]);
      const sharedData = await sharedRes.json();
      if (!sharedRes.ok) throw new Error(sharedData.error || "Failed to load shared prompts.");
      setLive(sharedData.prompts);
      setDrafts((previous) => previous ?? sharedData.prompts);
      setHistory(sharedData.history || []);

      const sectionsData = await sectionsRes.json();
      if (sectionsRes.ok && Array.isArray(sectionsData.sections)) {
        // Only Agent SDK category sections use the shared prompts.
        const categorySections = (sectionsData.sections as PromptLabSection[]).filter(
          (section) => section.sectionType === "category"
        );
        setSections(categorySections);
        if (categorySections.length > 0) {
          setVerifySectionKey(
            (previous) =>
              previous || `${categorySections[0].hub}:${categorySections[0].sectionId}`
          );
        }
      }
    } catch (error) {
      showToast(
        "error",
        error instanceof Error ? error.message : "Failed to load shared prompts."
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const changedFields = useMemo(() => {
    if (!live || !drafts) return [];
    return FIELDS.filter((field) => drafts[field.key] !== live[field.key]);
  }, [live, drafts]);

  async function publish(note: string): Promise<boolean> {
    if (!drafts) return false;
    try {
      const response = await fetch("/api/admin/prompt-lab/shared-prompts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "publish", ...drafts, note }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Publish failed.");
      setLive(data.prompts);
      setDrafts(data.prompts);
      setHistory((previous) => [data.historyEntry, ...previous]);
      setJustPublished(true);
      setVerifyRun(null);
      showToast(
        "success",
        "Shared prompts published. Run the verification test below to confirm generation still works."
      );
      return true;
    } catch (error) {
      showToast("error", error instanceof Error ? error.message : "Publish failed.");
      return false;
    }
  }

  async function restore(entry: SharedPromptHistoryEntry, note: string): Promise<boolean> {
    try {
      const response = await fetch("/api/admin/prompt-lab/shared-prompts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "restore", historyId: entry.id, note }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Restore failed.");
      setLive(data.prompts);
      setDrafts(data.prompts);
      setHistory((previous) => [data.historyEntry, ...previous]);
      showToast("success", `Restored shared prompts ${entry.version}.`);
      return true;
    } catch (error) {
      showToast("error", error instanceof Error ? error.message : "Restore failed.");
      return false;
    }
  }

  async function runVerification() {
    const section = sections.find(
      (candidate) => `${candidate.hub}:${candidate.sectionId}` === verifySectionKey
    );
    if (!section) return;
    setVerifyRunning(true);
    setVerifyRun(null);
    try {
      // No promptOverride: the production dry-run composes the section's
      // current prompt with the LIVE (just-published) shared prompts.
      const response = await fetch("/api/admin/prompt-lab/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hub: section.hub, sectionId: section.sectionId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Verification run failed.");
      const run = data.run as PromptLabRun;
      setVerifyRun(run);
      showToast(
        run.evaluation.publishable ? "success" : "error",
        `Verification run: ${run.evaluation.publishable ? "Passed" : "Did not pass"}. ${
          run.evaluation.publishable
            ? "The new shared prompts work through the production path."
            : "Consider restoring the previous version below."
        }`
      );
    } catch (error) {
      showToast(
        "error",
        error instanceof Error ? error.message : "Verification run failed."
      );
    } finally {
      setVerifyRunning(false);
    }
  }

  if (loading && !live) {
    return (
      <div className="mx-auto max-w-[1280px] space-y-6">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!live || !drafts) {
    return (
      <div className="bg-red-50 p-4 text-red-700 font-body text-sm">
        Shared prompts could not be loaded.
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1280px]">
      <Toast toast={toast} onDismiss={() => setToast(null)} />

      <PageHeader
        title="Shared Prompts"
        description="Edit the hub-specific master context prompts and JSON output contracts used by Home and Beauty category sections. Publishing applies immediately to all future generation — run the verification test after publishing, and restore a previous version if anything looks wrong."
      />

      <div className="border border-amber-200 bg-amber-50 px-4 py-3 mb-6 flex items-start gap-2">
        <span aria-hidden className="material-symbols-outlined text-amber-700 text-[20px]">
          warning
        </span>
        <p className="text-sm font-body text-amber-800">
          These texts are shared across <strong>all category sections in their hub</strong>.
          A mistake here affects every future refresh. Every publish is kept in history below,
          so you can restore the previous version in one click.
        </p>
      </div>

      <div className="space-y-6">
        {FIELDS.map((field) => (
          <FieldEditor
            key={field.key}
            field={field}
            liveValue={live[field.key]}
            draftValue={drafts[field.key]}
            onChange={(value) =>
              setDrafts((previous) => (previous ? { ...previous, [field.key]: value } : previous))
            }
          />
        ))}

        {/* Publish */}
        <section className="border border-gray-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-xl text-primary">Publish</h3>
              <p className="mt-1 text-sm font-body text-gray-600">
                {changedFields.length === 0
                  ? "Edit one of the texts above to enable publishing."
                  : `Changed: ${changedFields.map((field) => field.title).join(", ")}.`}
              </p>
            </div>
            <Button
              variant="primary"
              icon="publish"
              disabled={changedFields.length === 0}
              onClick={() => setPublishModalOpen(true)}
            >
              Publish Shared Prompts
            </Button>
          </div>
        </section>

        {/* Verification */}
        <section
          className={`border bg-white p-5 ${
            justPublished ? "border-primary ring-2 ring-primary/20" : "border-gray-200"
          }`}
          data-testid="verification-panel"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-xl text-primary">Verification Test</h3>
              <p className="mt-1 text-sm font-body text-gray-600 max-w-2xl">
                Runs one section through the real production dry-run using the live shared
                prompts — nothing is saved or published by the test. Use it right after
                publishing to confirm generation still works.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={verifySectionKey}
                onChange={(event) => setVerifySectionKey(event.target.value)}
                aria-label="Section to verify"
                className="px-3 py-2 border border-gray-300 text-sm font-body bg-white focus:border-primary focus:outline-none"
              >
                {sections.map((section) => (
                  <option
                    key={`${section.hub}:${section.sectionId}`}
                    value={`${section.hub}:${section.sectionId}`}
                  >
                    {section.hub === "home" ? "Home" : "Beauty"} · {section.title}
                  </option>
                ))}
              </select>
              <Button
                variant="primary"
                icon="science"
                loading={verifyRunning}
                disabled={verifyRunning || sections.length === 0}
                onClick={runVerification}
              >
                {verifyRunning ? "Running..." : "Run Verification"}
              </Button>
            </div>
          </div>
          <div className="mt-4">
            {verifyRunning ? (
              <RunResultSkeleton title="Verification run" />
            ) : verifyRun ? (
              <RunResultCard title="Verification run" run={verifyRun} testId="verify-result" />
            ) : (
              <p className="text-sm font-body text-gray-400">No verification run yet.</p>
            )}
          </div>
        </section>

        {/* History */}
        <section className="border border-gray-200 bg-white p-5">
          <h3 className="font-display text-xl text-primary">History</h3>
          {history.length === 0 ? (
            <p className="mt-3 text-sm font-body text-gray-500">
              History starts with your first publish.
            </p>
          ) : (
            <ol className="mt-4 space-y-4">
              {history.map((entry) => (
                <li
                  key={entry.id}
                  data-testid={`shared-history-${entry.version}`}
                  className="border border-gray-100 bg-cream-light/40 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        tone={
                          entry.changeType === "publish"
                            ? "success"
                            : entry.changeType === "restore"
                              ? "info"
                              : "neutral"
                        }
                        size="xs"
                      >
                        {entry.version}
                      </Badge>
                      <span className="text-sm font-body font-semibold text-gray-800 capitalize">
                        {entry.changeType}
                      </span>
                      <span className="text-xs font-body text-gray-400">
                        {formatDate(entry.changedAtUtc)}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      icon="restore"
                      data-testid={`shared-restore-${entry.version}`}
                      onClick={() => setRestoreTarget(entry)}
                    >
                      Restore
                    </Button>
                  </div>
                  <p className="mt-1 text-sm font-body text-gray-600">
                    {entry.note || "No note recorded."}
                  </p>
                  <div className="mt-2 space-y-2">
                    {FIELDS.map((field) => {
                      const snapshotText = entry[field.key];
                      const isCurrent = snapshotText === live[field.key];
                      return (
                        <Expander
                          key={field.key}
                          label={`${field.title} ${isCurrent ? "(same as live)" : "(differs from live)"}`}
                          icon="description"
                        >
                          <div className="pt-2 space-y-3">
                            <textarea
                              readOnly
                              value={snapshotText}
                              className="min-h-[140px] w-full resize-y border border-gray-200 bg-gray-50 px-3 py-2 font-mono text-xs leading-5 text-gray-700"
                            />
                            {!isCurrent && (
                              <PromptDiff oldText={live[field.key]} newText={snapshotText} />
                            )}
                          </div>
                        </Expander>
                      );
                    })}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      {publishModalOpen && (
        <PublishSharedModal
          live={live}
          drafts={drafts}
          changedFields={changedFields}
          onClose={() => setPublishModalOpen(false)}
          onPublish={publish}
        />
      )}

      {restoreTarget && (
        <RestoreSharedModal
          entry={restoreTarget}
          onClose={() => setRestoreTarget(null)}
          onRestore={restore}
        />
      )}
    </div>
  );
}

function PublishSharedModal({
  live,
  drafts,
  changedFields,
  onClose,
  onPublish,
}: {
  live: SharedPrompts;
  drafts: SharedPrompts;
  changedFields: Array<(typeof FIELDS)[number]>;
  onClose: () => void;
  onPublish: (note: string) => Promise<boolean>;
}) {
  const [note, setNote] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [checked, setChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [validationError, setValidationError] = useState("");

  const confirmed = checked && confirmText.trim().toUpperCase() === "PUBLISH";

  const diffSummaries = useMemo(
    () =>
      changedFields.map((field) => {
        const diff = diffLines(live[field.key], drafts[field.key]);
        return {
          title: field.title,
          added: diff.tooLarge ? null : diff.addedCount,
          removed: diff.tooLarge ? null : diff.removedCount,
        };
      }),
    [live, drafts, changedFields]
  );

  return (
    <Modal
      open
      onClose={onClose}
      title="Publish Shared Prompts"
      icon="publish"
      testId="shared-publish-modal"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            onClick={async () => {
              if (!confirmed) {
                setValidationError("Confirm the change before publishing.");
                return;
              }
              setSubmitting(true);
              const ok = await onPublish(note);
              setSubmitting(false);
              if (ok) onClose();
            }}
          >
            Publish
          </Button>
        </>
      }
    >
      <p className="text-sm font-body text-gray-600">
        This immediately changes the shared prompts used by <strong>Home and Beauty
        category sections</strong> for every future generation and refresh.
      </p>
      <ul className="mt-3 space-y-1 text-sm font-body text-gray-700">
        {diffSummaries.map((summary) => (
          <li key={summary.title}>
            • {summary.title}:{" "}
            {summary.added === null ? (
              "changed"
            ) : (
              <>
                <span className="font-semibold text-emerald-700">+{summary.added}</span> /{" "}
                <span className="font-semibold text-red-700">−{summary.removed}</span> lines
              </>
            )}
          </li>
        ))}
      </ul>
      <label className="mt-4 block">
        <span className="mb-2 block text-xs font-body font-semibold uppercase text-gray-500">
          Change Note
        </span>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Why is this changing? Shown in history."
          className="min-h-[80px] w-full border border-gray-300 px-3 py-2 text-sm font-body focus:border-primary focus:outline-none"
        />
      </label>
      <label className="mt-4 flex items-start gap-2 text-sm font-body text-gray-700">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => setChecked(event.target.checked)}
          className="mt-1"
        />
        I understand this changes shared production prompts for all sections and writes a
        history entry.
      </label>
      <label className="mt-4 block">
        <span className="mb-2 block text-xs font-body font-semibold uppercase text-gray-500">
          Type PUBLISH
        </span>
        <input
          value={confirmText}
          onChange={(event) => setConfirmText(event.target.value)}
          className="w-full border border-gray-300 px-3 py-2 font-mono text-sm focus:border-primary focus:outline-none"
        />
      </label>
      {validationError && !confirmed && (
        <p className="mt-3 text-sm font-body text-red-700">{validationError}</p>
      )}
    </Modal>
  );
}

function RestoreSharedModal({
  entry,
  onClose,
  onRestore,
}: {
  entry: SharedPromptHistoryEntry;
  onClose: () => void;
  onRestore: (entry: SharedPromptHistoryEntry, note: string) => Promise<boolean>;
}) {
  const [note, setNote] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [validationError, setValidationError] = useState("");

  const confirmed = confirmText.trim().toUpperCase() === "RESTORE";

  return (
    <Modal
      open
      onClose={onClose}
      title="Restore Shared Prompts"
      icon="restore"
      testId="shared-restore-modal"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            onClick={async () => {
              if (!confirmed) {
                setValidationError("Type RESTORE to confirm rollback.");
                return;
              }
              setSubmitting(true);
              const ok = await onRestore(entry, note);
              setSubmitting(false);
              if (ok) onClose();
            }}
          >
            Restore
          </Button>
        </>
      }
    >
      <p className="text-sm font-body text-gray-600">
        Restore shared prompts {entry.version} ({formatDate(entry.changedAtUtc)}). All four
        texts revert to this snapshot and a new history entry is written.
      </p>
      <label className="mt-4 block">
        <span className="mb-2 block text-xs font-body font-semibold uppercase text-gray-500">
          Restore Note
        </span>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Why are you rolling back? Shown in history."
          className="min-h-[80px] w-full border border-gray-300 px-3 py-2 text-sm font-body focus:border-primary focus:outline-none"
        />
      </label>
      <label className="mt-4 block">
        <span className="mb-2 block text-xs font-body font-semibold uppercase text-gray-500">
          Type RESTORE
        </span>
        <input
          value={confirmText}
          onChange={(event) => setConfirmText(event.target.value)}
          className="w-full border border-gray-300 px-3 py-2 font-mono text-sm focus:border-primary focus:outline-none"
        />
      </label>
      {validationError && !confirmed && (
        <p className="mt-3 text-sm font-body text-red-700">{validationError}</p>
      )}
    </Modal>
  );
}
