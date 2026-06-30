"use client";

import { useState } from "react";
import Link from "next/link";
import type { HubUser } from "@/lib/hub-state/auth";
import ChangePasswordDialog from "./ChangePasswordDialog";

interface HubAccountBarProps {
  user: HubUser | null;
  currentPath?: string;
}

export default function HubAccountBar({ user, currentPath = "/home" }: HubAccountBarProps) {
  const [showChangePassword, setShowChangePassword] = useState(false);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.reload();
  }

  const scopeLabel = user
    ? user.role === "admin"
      ? "Main hub · Admin"
      : "Personal hub · Member"
    : "Main hub · Read-only";

  return (
    <div className="border-b border-primary/10 bg-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-6 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.22em] text-primary/45">
            {scopeLabel}
          </div>
          <div className="mt-0.5 text-sm text-primary/70">
            {user ? (
              <>
                {user.name}
                <span className="text-primary/35"> · {user.email}</span>
              </>
            ) : (
              "Viewing the main hub read-only · sign in to edit"
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {user?.role === "admin" && (
            <Link
              href="/team/users"
              className="border border-primary/15 px-3 py-2 text-[10px] font-bold uppercase tracking-[0.18em] text-primary/65 transition-colors hover:border-primary/40 hover:text-primary"
            >
              Manage Team
            </Link>
          )}
          {user && (
            <button
              type="button"
              onClick={() => setShowChangePassword(true)}
              className="border border-primary/15 px-3 py-2 text-[10px] font-bold uppercase tracking-[0.18em] text-primary/65 transition-colors hover:border-primary/40 hover:text-primary"
            >
              Change Password
            </button>
          )}
          {user ? (
            <button
              type="button"
              onClick={logout}
              className="border border-primary/15 px-3 py-2 text-[10px] font-bold uppercase tracking-[0.18em] text-primary/65 transition-colors hover:border-primary/40 hover:text-primary"
            >
              Sign Out
            </button>
          ) : (
            <Link
              href={`/login?next=${encodeURIComponent(currentPath)}`}
              className="bg-primary px-3 py-2 text-[10px] font-bold uppercase tracking-[0.18em] text-white transition-colors hover:bg-primary/85"
            >
              Sign In To Edit
            </Link>
          )}
        </div>
      </div>
      {showChangePassword && (
        <ChangePasswordDialog onClose={() => setShowChangePassword(false)} />
      )}
    </div>
  );
}
