"use client";

import { useMemo, useState } from "react";
import { Button, Modal } from "@/components/admin/ui";
import { diffLines } from "@/lib/text-diff";
import type { PromptLabRun, PromptLabSection } from "./types";

interface PublishModalProps {
  open: boolean;
  section: PromptLabSection;
  editedRun: PromptLabRun;
  onClose: () => void;
  onPublish: (note: string) => Promise<boolean>;
}

export default function PublishModal({
  open,
  section,
  editedRun,
  onClose,
  onPublish,
}: PublishModalProps) {
  const [note, setNote] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [checked, setChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [validationError, setValidationError] = useState("");

  // Summarize what will actually go live: the TESTED run's prompt vs live.
  const diffSummary = useMemo(() => {
    const diff = diffLines(section.currentPrompt, editedRun.prompt);
    return diff.tooLarge ? null : { added: diff.addedCount, removed: diff.removedCount };
  }, [section.currentPrompt, editedRun.prompt]);

  const confirmed = checked && confirmText.trim().toUpperCase() === "PUBLISH";

  async function handlePublish() {
    if (!confirmed) {
      setValidationError("Confirm the production prompt change before publishing.");
      return;
    }
    setSubmitting(true);
    const ok = await onPublish(note);
    setSubmitting(false);
    if (ok) onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Publish Production Prompt"
      icon="publish"
      testId="publish-modal"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={submitting} onClick={handlePublish}>
            Publish
          </Button>
        </>
      }
    >
      <p className="text-sm font-body text-gray-600">
        This publishes the prompt exactly as it was tested in run{" "}
        <span className="font-mono text-primary">{editedRun.promptHash}</span> for{" "}
        {section.title}.
        {diffSummary && (
          <>
            {" "}
            Compared to the live prompt:{" "}
            <span className="font-semibold text-emerald-700">+{diffSummary.added}</span> /{" "}
            <span className="font-semibold text-red-700">−{diffSummary.removed}</span> lines.
          </>
        )}
      </p>
      <label className="mt-4 block">
        <span className="mb-2 block text-xs font-body font-semibold uppercase text-gray-500">
          Change Note
        </span>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Why is this prompt changing? Shown in history."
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
        I understand this changes the production prompt and writes a history entry.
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
