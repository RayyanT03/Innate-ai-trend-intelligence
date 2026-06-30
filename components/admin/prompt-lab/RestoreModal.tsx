"use client";

import { useState } from "react";
import { Button, Modal } from "@/components/admin/ui";
import type { PromptHistoryEntry, PromptLabSection } from "./types";

interface RestoreModalProps {
  entry: PromptHistoryEntry;
  section: PromptLabSection;
  onClose: () => void;
  onRestore: (entry: PromptHistoryEntry, note: string) => Promise<boolean>;
}

export default function RestoreModal({
  entry,
  section,
  onClose,
  onRestore,
}: RestoreModalProps) {
  const [note, setNote] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [validationError, setValidationError] = useState("");

  const confirmed = confirmText.trim().toUpperCase() === "RESTORE";

  async function handleRestore() {
    if (!confirmed) {
      setValidationError("Type RESTORE to confirm rollback.");
      return;
    }
    setSubmitting(true);
    const ok = await onRestore(entry, note);
    setSubmitting(false);
    if (ok) onClose();
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Restore Prompt Version"
      icon="restore"
      testId="restore-modal"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={submitting} onClick={handleRestore}>
            Restore
          </Button>
        </>
      }
    >
      <p className="text-sm font-body text-gray-600">
        Restore {entry.version} (<span className="font-mono">{entry.promptHash}</span>) for{" "}
        {section.title}. The restored prompt becomes the live production prompt and a new
        history entry is written.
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
