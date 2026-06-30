import { getHubStateDb } from "@/lib/hub-state/db";
import type { DeepDiveRefreshNotificationLedger } from "@/lib/deep-dive-refresh-notifications";

export interface NotificationReadState {
  lastSeenAtUtc: string;
  updatedAtUtc: string;
}

interface NotificationReadStateRow {
  last_seen_at_utc: string;
  updated_at_utc: string;
}

/**
 * Read the per-user "last seen" marker for the What's New feed.
 * Returns null when the user has never opened the feed.
 */
export function getNotificationReadState(
  userId: string
): NotificationReadState | null {
  if (!userId) return null;
  const db = getHubStateDb();
  const row = db
    .prepare(
      `SELECT last_seen_at_utc, updated_at_utc
         FROM notification_read_state
        WHERE user_id = ?`
    )
    .get(userId) as NotificationReadStateRow | undefined;
  if (!row) return null;
  return {
    lastSeenAtUtc: row.last_seen_at_utc,
    updatedAtUtc: row.updated_at_utc,
  };
}

/**
 * Persist the per-user "last seen" marker. Idempotent upsert keyed on user.
 */
export function setNotificationReadState(
  userId: string,
  lastSeenAtUtc: string
): void {
  if (!userId) return;
  const nowUtc = new Date().toISOString();
  const db = getHubStateDb();
  db.prepare(
    `INSERT INTO notification_read_state (user_id, last_seen_at_utc, updated_at_utc)
     VALUES (@userId, @lastSeenAtUtc, @nowUtc)
     ON CONFLICT(user_id) DO UPDATE SET
       last_seen_at_utc = excluded.last_seen_at_utc,
       updated_at_utc = excluded.updated_at_utc`
  ).run({ userId, lastSeenAtUtc, nowUtc });
}

/**
 * The timestamp of the most recent update in the feed, or null when empty.
 * Runs are ordered newest-first by the ledger, but we scan defensively.
 */
export function getLatestUpdateAtUtc(
  ledger: DeepDiveRefreshNotificationLedger
): string | null {
  let latest: string | null = null;
  for (const run of ledger.runs) {
    const ts = run.completedAtUtc;
    if (!ts) continue;
    if (latest === null || ts > latest) latest = ts;
  }
  return latest;
}

/**
 * How many updates the client hasn't seen yet, given their last-seen marker.
 * A null marker means everything is unread. Updates with no additions still
 * count as unread only when the whole feed shows them, so we count every run
 * newer than the marker (the feed renders one block per run).
 */
export function computeUnreadCount(
  ledger: DeepDiveRefreshNotificationLedger,
  lastSeenAtUtc: string | null
): number {
  if (!lastSeenAtUtc) return ledger.runs.length;
  let count = 0;
  for (const run of ledger.runs) {
    if (run.completedAtUtc && run.completedAtUtc > lastSeenAtUtc) count += 1;
  }
  return count;
}
