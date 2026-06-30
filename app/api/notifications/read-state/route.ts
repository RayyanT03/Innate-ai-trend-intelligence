import { NextResponse } from "next/server";

import { loadDeepDiveRefreshNotificationLedger } from "@/lib/deep-dive-refresh-notifications";
import { getHubUserFromRequest } from "@/lib/hub-state/auth";
import {
  computeUnreadCount,
  getLatestUpdateAtUtc,
  getNotificationReadState,
  setNotificationReadState,
} from "@/lib/hub-state/notification-read-state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET → unread summary for the current user.
 *
 * When there is no signed-in user we still return the latest update time so the
 * client can fall back to its own localStorage marker to compute a badge count.
 * `tracked` tells the client whether the server is authoritative for read-state.
 */
export async function GET(request: Request) {
  try {
    const ledger = await loadDeepDiveRefreshNotificationLedger();
    const latestUpdateAtUtc = getLatestUpdateAtUtc(ledger);

    const user = getHubUserFromRequest(request);
    if (!user) {
      return NextResponse.json({
        tracked: false,
        unreadCount: 0,
        latestUpdateAtUtc,
      });
    }

    const readState = getNotificationReadState(user.id);
    const unreadCount = computeUnreadCount(
      ledger,
      readState?.lastSeenAtUtc ?? null
    );

    return NextResponse.json({
      tracked: true,
      unreadCount,
      latestUpdateAtUtc,
      lastSeenAtUtc: readState?.lastSeenAtUtc ?? null,
    });
  } catch (error) {
    console.error("notification read-state GET error:", error);
    // Best-effort surface: never break the nav bell on a read-state hiccup.
    return NextResponse.json(
      { tracked: false, unreadCount: 0, latestUpdateAtUtc: null },
      { status: 200 }
    );
  }
}

/**
 * POST → mark the feed as read for the current user (up to the latest update).
 * No-op for anonymous visitors; they persist a local marker instead.
 */
export async function POST(request: Request) {
  try {
    const user = getHubUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ tracked: false, lastSeenAtUtc: null });
    }

    const ledger = await loadDeepDiveRefreshNotificationLedger();
    const lastSeenAtUtc = getLatestUpdateAtUtc(ledger) ?? new Date().toISOString();
    setNotificationReadState(user.id, lastSeenAtUtc);

    return NextResponse.json({ tracked: true, lastSeenAtUtc });
  } catch (error) {
    console.error("notification read-state POST error:", error);
    return NextResponse.json(
      { error: "Could not update notification read state" },
      { status: 500 }
    );
  }
}
