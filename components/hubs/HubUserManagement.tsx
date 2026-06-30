"use client";

import { useMemo, useState } from "react";
import type { HubUserAdminSummary, HubUserRole } from "@/lib/hub-state/auth";
import { safeJsonFetch } from "@/lib/safe-json-fetch";

interface HubUserManagementProps {
  initialUsers: HubUserAdminSummary[];
  currentUserId: string;
}

interface PasswordPanel {
  email: string;
  temporaryPassword: string;
  mode: "created" | "reset";
}

interface PendingAction {
  type: "disable" | "purge";
  user: HubUserAdminSummary;
}

function isQaUser(user: HubUserAdminSummary): boolean {
  const value = `${user.email} ${user.name}`.toLowerCase();
  return (
    user.email.endsWith("@example.com") ||
    value.includes("e2e") ||
    value.includes("qa") ||
    value.includes("test") ||
    value.includes("multi-user")
  );
}

function formatUsageDate(value?: string): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function HubUserManagement({
  initialUsers,
  currentUserId,
}: HubUserManagementProps) {
  const [users, setUsers] = useState(initialUsers);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<HubUserRole>("member");
  const [passwordPanel, setPasswordPanel] = useState<PasswordPanel | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showCreatePanel, setShowCreatePanel] = useState(false);

  const activeAdminCount = useMemo(
    () => users.filter((user) => user.role === "admin" && !user.disabled).length,
    [users]
  );
  const clientUsers = useMemo(
    () => users.filter((user) => !isQaUser(user)),
    [users]
  );
  const qaUsers = useMemo(() => users.filter(isQaUser), [users]);

  async function requestJson<T>(url: string, init: RequestInit): Promise<T> {
    return safeJsonFetch<T>(url, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init.headers || {}),
      },
    });
  }

  async function createUser(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("create");
    setError(null);
    setCopied(false);
    try {
      const data = await requestJson<{
        user: HubUserAdminSummary;
        temporaryPassword: string;
        users: HubUserAdminSummary[];
      }>("/api/hub/users", {
        method: "POST",
        body: JSON.stringify({ email, name, role }),
      });
      setUsers(data.users);
      setEmail("");
      setName("");
      setRole("member");
      setShowCreatePanel(false);
      setPasswordPanel({
        email: data.user.email,
        temporaryPassword: data.temporaryPassword,
        mode: "created",
      });
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Create failed");
    } finally {
      setBusy(null);
    }
  }

  async function resetPassword(user: HubUserAdminSummary) {
    setBusy(`reset-${user.id}`);
    setError(null);
    setCopied(false);
    try {
      const data = await requestJson<{
        temporaryPassword: string;
        users: HubUserAdminSummary[];
      }>(`/api/hub/users/${user.id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setUsers(data.users);
      setPasswordPanel({
        email: user.email,
        temporaryPassword: data.temporaryPassword,
        mode: "reset",
      });
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : "Reset failed");
    } finally {
      setBusy(null);
    }
  }

  async function confirmPendingAction() {
    if (!pendingAction) return;
    setBusy(`${pendingAction.type}-${pendingAction.user.id}`);
    setError(null);
    try {
      if (pendingAction.type === "disable") {
        const data = await requestJson<{ users: HubUserAdminSummary[] }>(
          `/api/hub/users/${pendingAction.user.id}/disable`,
          {
            method: "POST",
            body: JSON.stringify({ confirmEmail: confirmation }),
          }
        );
        setUsers(data.users);
      } else {
        const data = await requestJson<{ users: HubUserAdminSummary[] }>(
          `/api/hub/users/${pendingAction.user.id}`,
          {
            method: "DELETE",
            body: JSON.stringify({ confirmation }),
          }
        );
        setUsers(data.users);
      }
      setPendingAction(null);
      setConfirmation("");
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Action failed");
    } finally {
      setBusy(null);
    }
  }

  async function copyTemporaryPassword() {
    if (!passwordPanel) return;
    try {
      await navigator.clipboard.writeText(passwordPanel.temporaryPassword);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-6" data-hub-user-management>
      <section className="overflow-hidden rounded-md border border-primary/12 bg-white shadow-sm">
        <div className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-primary/45">
              Accounts
            </p>
            <h2 className="mt-1 font-display text-2xl text-primary">
              Manage hub access
            </h2>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <p className="max-w-md text-xs leading-5 text-primary/50">
              New users branch from the current main hub. Temporary passwords
              are shown once after creation or reset.
            </p>
            <button
              type="button"
              onClick={() => {
                setShowCreatePanel((open) => !open);
                setError(null);
              }}
              className="inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-2.5 text-[10px] font-bold uppercase tracking-[0.2em] text-white shadow-sm transition hover:bg-primary/90"
              aria-expanded={showCreatePanel}
            >
              <span className="material-symbols-outlined text-sm" aria-hidden="true">
                person_add
              </span>
              {showCreatePanel ? "Close" : "Add User"}
            </button>
          </div>
        </div>

        {showCreatePanel && (
          <div className="border-t border-primary/10 bg-[#fbfaf7] p-5" data-add-user-panel>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-primary/45">
                New Account
              </p>
              <h3 className="mt-1 font-display text-2xl text-primary">
                Add a hub user
              </h3>
            </div>
          <form
            onSubmit={createUser}
            className="mt-4 grid gap-3 lg:grid-cols-[1.2fr_1fr_160px_auto]"
          >
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.2em] text-primary/45">
                Email
              </span>
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="w-full rounded-md border border-primary/15 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-primary/45 focus:ring-2 focus:ring-primary/10"
                required
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.2em] text-primary/45">
                Name
              </span>
              <input
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="w-full rounded-md border border-primary/15 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-primary/45 focus:ring-2 focus:ring-primary/10"
                placeholder="Optional"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.2em] text-primary/45">
                Role
              </span>
              <select
                value={role}
                onChange={(event) => setRole(event.target.value as HubUserRole)}
                className="w-full rounded-md border border-primary/15 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-primary/45 focus:ring-2 focus:ring-primary/10"
              >
                <option value="member">Member</option>
                <option value="admin">Admin</option>
              </select>
            </label>
            <button
              type="submit"
              disabled={busy === "create"}
              className="inline-flex items-center justify-center gap-2 self-end rounded-md bg-primary px-5 py-2.5 text-[10px] font-bold uppercase tracking-[0.2em] text-white shadow-sm transition hover:bg-primary/90 disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-sm" aria-hidden="true">
                person_add
              </span>
              {busy === "create" ? "Creating..." : "Create"}
            </button>
          </form>
          </div>
        )}
      </section>

      {passwordPanel && (
        <section
          className="overflow-hidden rounded-md border border-primary bg-primary text-white shadow-sm"
          data-temp-password-panel
        >
          <div className="grid gap-0 md:grid-cols-[1fr_auto]">
            <div className="p-5">
              <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-white/60">
                {passwordPanel.mode === "created" ? "User Created" : "Password Reset"}
              </p>
              <h2 className="mt-1 font-display text-2xl">
                Copy this password now
              </h2>
              <p className="mt-2 max-w-2xl text-sm text-white/70">
                {passwordPanel.email}
              </p>
              <code className="mt-4 block select-all rounded-md border border-white/20 bg-white/10 px-3 py-3 text-sm text-white">
                {passwordPanel.temporaryPassword}
              </code>
            </div>
            <div className="flex flex-col gap-2 border-t border-white/15 p-5 md:min-w-56 md:border-l md:border-t-0">
              <button
                type="button"
                onClick={copyTemporaryPassword}
                className="inline-flex items-center justify-center gap-2 rounded-md border border-white/40 px-4 py-2 text-[10px] font-bold uppercase tracking-[0.2em] text-white transition hover:bg-white hover:text-primary"
              >
                <span className="material-symbols-outlined text-sm" aria-hidden="true">
                  content_copy
                </span>
                {copied ? "Copied" : "Copy"}
              </button>
              <button
                type="button"
                onClick={() => setPasswordPanel(null)}
                className="rounded-md px-4 py-2 text-[10px] font-bold uppercase tracking-[0.2em] text-white/70 transition hover:bg-white/10 hover:text-white"
              >
                I copied it
              </button>
            </div>
          </div>
        </section>
      )}

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <UserTable
        title="Client / Team Users"
        description="Primary accounts for people using the hub."
        users={clientUsers}
        currentUserId={currentUserId}
        activeAdminCount={activeAdminCount}
        busy={busy}
        onResetPassword={resetPassword}
        onAction={(type, user) => {
          setPendingAction({ type, user });
          setConfirmation("");
          setError(null);
        }}
      />

      <UserTable
        title="QA / Test Users"
        description="Generated test accounts used for Playwright and multi-user QA."
        users={qaUsers}
        currentUserId={currentUserId}
        activeAdminCount={activeAdminCount}
        busy={busy}
        onResetPassword={resetPassword}
        onAction={(type, user) => {
          setPendingAction({ type, user });
          setConfirmation("");
          setError(null);
        }}
      />

      {pendingAction && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-primary/45 px-4"
        >
          <div className="w-full max-w-lg bg-white p-6 shadow-2xl">
            <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-primary/45">
              Confirm {pendingAction.type}
            </p>
            <h2 className="mt-1 font-display text-3xl text-primary">
              {pendingAction.type === "disable"
                ? "Disable this user?"
                : "Permanently purge this disabled user?"}
            </h2>
            <p className="mt-3 text-sm text-primary/60">
              {pendingAction.type === "disable"
                ? `Type ${pendingAction.user.email} to disable login and revoke active sessions. Their personal hub edits remain intact.`
                : `Type PURGE ${pendingAction.user.email} to remove this account and its personal overlay data. Local upload files are retained for storage cleanup.`}
            </p>
            <input
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              className="mt-4 w-full border border-primary/20 px-3 py-2 text-sm outline-none focus:border-primary/50"
              autoFocus
            />
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setPendingAction(null);
                  setConfirmation("");
                }}
                className="px-4 py-2 text-[10px] font-bold uppercase tracking-[0.2em] text-primary/55 hover:text-primary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmPendingAction}
                disabled={Boolean(busy)}
                className="bg-primary px-4 py-2 text-[10px] font-bold uppercase tracking-[0.2em] text-white disabled:opacity-50"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function UserTable({
  title,
  description,
  users,
  currentUserId,
  activeAdminCount,
  busy,
  onResetPassword,
  onAction,
}: {
  title: string;
  description: string;
  users: HubUserAdminSummary[];
  currentUserId: string;
  activeAdminCount: number;
  busy: string | null;
  onResetPassword: (user: HubUserAdminSummary) => void;
  onAction: (type: "disable" | "purge", user: HubUserAdminSummary) => void;
}) {
  return (
    <section className="overflow-hidden rounded-md border border-primary/12 bg-white shadow-sm">
      <div className="flex flex-col gap-3 border-b border-primary/10 bg-white px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-2xl text-primary">{title}</h2>
          <p className="mt-0.5 text-xs text-primary/55">{description}</p>
        </div>
        <span className="inline-flex w-fit items-center rounded-md border border-primary/10 bg-[#fbfaf7] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-primary/45">
          {users.length} {users.length === 1 ? "User" : "Users"}
        </span>
      </div>
      {users.length === 0 ? (
        <div className="px-5 py-10 text-sm text-primary/45">
          No users in this group.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] border-collapse text-left text-sm">
            <thead className="bg-[#fbfaf7] text-[10px] uppercase tracking-[0.18em] text-primary/45">
              <tr>
                <th className="px-4 py-2.5">User</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Branch</th>
                <th className="px-4 py-2.5">Personal edits</th>
                <th className="px-4 py-2.5">Opens</th>
                <th className="px-4 py-2.5">Total sessions</th>
                <th className="px-4 py-2.5">Last seen</th>
                <th className="px-4 py-2.5">Updated</th>
                <th className="px-4 py-2.5">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const isSelf = user.id === currentUserId;
                const isLastActiveAdmin =
                  user.role === "admin" && !user.disabled && activeAdminCount <= 1;
                return (
                  <tr
                    key={user.id}
                    className="border-t border-primary/10 transition-colors hover:bg-[#fbfaf7]"
                    data-hub-user-row={user.email}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/8 text-xs font-bold uppercase text-primary">
                          {(user.name || user.email).slice(0, 1)}
                        </span>
                        <div>
                          <div className="font-bold text-primary">{user.name}</div>
                          <div className="text-xs text-primary/50">{user.email}</div>
                        </div>
                      </div>
                      {isSelf && (
                        <div className="ml-12 mt-1 text-[10px] uppercase tracking-[0.18em] text-primary/40">
                          Current account
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded-md border border-primary/10 bg-white px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-primary/60">
                        {user.role}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={
                          user.disabled
                            ? "inline-flex rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-red-700"
                            : "inline-flex rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-700"
                        }
                      >
                        {user.disabled ? "Disabled" : "Active"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-primary/60">
                      {user.branchSource}
                    </td>
                    <td className="px-4 py-3 font-medium text-primary/70">
                      {user.overlayCount}
                    </td>
                    <td className="px-4 py-3 font-medium text-primary/70">
                      {user.hubOpenCount}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-primary/70">
                        {user.totalSessionCount}
                      </div>
                      <div className="mt-0.5 text-[10px] uppercase tracking-[0.16em] text-primary/35">
                        {user.activeSessionCount} active
                      </div>
                    </td>
                    <td className="px-4 py-3 text-primary/60">
                      {formatUsageDate(user.lastSeenAt)}
                    </td>
                    <td className="px-4 py-3 text-primary/60">
                      {user.updatedAt ? new Date(user.updatedAt).toLocaleDateString() : "-"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => onResetPassword(user)}
                          disabled={busy === `reset-${user.id}`}
                          className="inline-flex items-center gap-1.5 rounded-md border border-primary/15 bg-white px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-primary/70 transition hover:border-primary/40 hover:text-primary disabled:opacity-50"
                        >
                          <span className="material-symbols-outlined text-sm" aria-hidden="true">
                            key
                          </span>
                          Reset Password
                        </button>
                        {!user.disabled ? (
                          <button
                            type="button"
                            disabled={isSelf || isLastActiveAdmin}
                            onClick={() => onAction("disable", user)}
                            className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-red-700 transition hover:border-red-400 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <span className="material-symbols-outlined text-sm" aria-hidden="true">
                              block
                            </span>
                            Disable
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isSelf}
                            onClick={() => onAction("purge", user)}
                            className="inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-red-50 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-red-800 transition hover:border-red-500 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <span className="material-symbols-outlined text-sm" aria-hidden="true">
                              delete
                            </span>
                            Purge
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
