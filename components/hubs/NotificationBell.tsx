"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import MaterialIcon from "@/components/shared/MaterialIcon";

const LOCAL_LAST_SEEN_KEY = "innate-notifications-last-seen";

interface ReadStateSummary {
  tracked?: boolean;
  unreadCount?: number;
  latestUpdateAtUtc?: string | null;
}

/**
 * Hub-nav notification bell. Links to the What's New feed and surfaces an
 * unread badge. Per-user counts come from the server when a session exists;
 * anonymous visitors fall back to a localStorage "last seen" marker and show a
 * simple unread dot. Degrades silently (no badge) on any error.
 */
export default function NotificationBell() {
  const [unread, setUnread] = useState(0);
  const [hasUnread, setHasUnread] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadSummary() {
      try {
        const res = await fetch("/api/notifications/read-state", {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as ReadStateSummary;
        if (cancelled) return;

        if (data.tracked) {
          const count = Math.max(0, data.unreadCount ?? 0);
          setUnread(count);
          setHasUnread(count > 0);
          return;
        }

        // Anonymous: compare the latest update against our local marker.
        const latest = data.latestUpdateAtUtc ?? null;
        if (!latest) return;
        const seen =
          typeof window !== "undefined"
            ? window.localStorage.getItem(LOCAL_LAST_SEEN_KEY)
            : null;
        if (!seen || latest > seen) {
          setHasUnread(true);
        }
      } catch {
        // Best-effort: leave the bell badge-less on failure.
      }
    }

    void loadSummary();
    return () => {
      cancelled = true;
    };
  }, []);

  const showBadge = hasUnread;
  const badgeLabel = unread > 0 ? (unread > 9 ? "9+" : String(unread)) : "";

  return (
    <Link
      href="/notifications"
      aria-label={
        showBadge
          ? `What's new${unread > 0 ? ` — ${unread} new update${unread === 1 ? "" : "s"}` : ""}`
          : "What's new"
      }
      data-testid="hub-notification-bell"
      className="group/bell relative shrink-0 text-primary/55 transition-colors hover:text-primary focus-visible:underline focus-visible:underline-offset-4"
    >
      <MaterialIcon name="notifications" className="text-[20px]" />
      {showBadge &&
        (badgeLabel ? (
          <span
            className="absolute -right-1.5 -top-1.5 flex min-w-[16px] items-center justify-center rounded-full bg-clay px-1 text-[9px] font-bold leading-none text-white ring-2 ring-cream"
            style={{ height: 16 }}
          >
            {badgeLabel}
          </span>
        ) : (
          <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-clay ring-2 ring-cream" />
        ))}
    </Link>
  );
}
