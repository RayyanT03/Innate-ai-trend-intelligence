"use client";

import { useState } from "react";

const MIN_PASSWORD_LENGTH = 8;

interface ChangePasswordDialogProps {
  onClose: () => void;
}

export default function ChangePasswordDialog({
  onClose,
}: ChangePasswordDialogProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(`New password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    if (newPassword === currentPassword) {
      setError("New password must be different from your current password.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || "Could not change password");
      }
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change password");
    } finally {
      setSubmitting(false);
    }
  }

  const inputClass =
    "w-full border border-primary/15 bg-white px-3 py-2 text-sm text-primary focus:border-primary/40 focus:outline-none";
  const labelClass =
    "block text-[10px] font-bold uppercase tracking-[0.18em] text-primary/55";

  return (
    <div
      data-testid="change-password-dialog"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md border border-primary/15 bg-white p-6 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-xl text-primary">Change Password</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="text-primary/40 transition-colors hover:text-primary"
          >
            <span aria-hidden className="text-lg">
              &times;
            </span>
          </button>
        </div>

        {success ? (
          <div>
            <p className="text-sm text-green-700">
              Your password has been updated. You can keep using your account —
              you&apos;re still signed in.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-5 w-full bg-primary px-4 py-2 text-[11px] font-bold uppercase tracking-[0.18em] text-white transition-colors hover:bg-primary/85"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1">
              <label className={labelClass} htmlFor="current-password">
                Current password
              </label>
              <input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                className={inputClass}
                required
              />
            </div>
            <div className="space-y-1">
              <label className={labelClass} htmlFor="new-password">
                New password
              </label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                className={inputClass}
                required
                minLength={MIN_PASSWORD_LENGTH}
              />
            </div>
            <div className="space-y-1">
              <label className={labelClass} htmlFor="confirm-password">
                Confirm new password
              </label>
              <input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                className={inputClass}
                required
                minLength={MIN_PASSWORD_LENGTH}
              />
            </div>

            <p className="text-[11px] text-primary/45">
              Must be at least {MIN_PASSWORD_LENGTH} characters.
            </p>

            {error && <p className="text-[12px] text-red-600">{error}</p>}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 bg-primary px-4 py-2 text-[11px] font-bold uppercase tracking-[0.18em] text-white transition-colors hover:bg-primary/85 disabled:opacity-50"
              >
                {submitting ? "Updating…" : "Update Password"}
              </button>
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="border border-primary/15 px-4 py-2 text-[11px] font-bold uppercase tracking-[0.18em] text-primary/65 transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
