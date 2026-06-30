import { getHubStateDb } from "@/lib/hub-state/db";
import type { CardPool, ManagedCard } from "@/types/home";
import type { HubOverlayCategory } from "@/lib/hub-state/overlays";
import {
  canRemix,
  nextRemixOffset,
  orderRemixCandidates,
  selectIncomingWindow,
} from "@/lib/card-remix";

export interface IncomingWindow {
  /** The cards currently surfaced in the incoming/new-trends area (max 3). */
  incoming: ManagedCard[];
  /** Total size of the rotatable candidate reserve for this user. */
  candidateCount: number;
  /** Whether a remix would surface a different set of cards. */
  canRemix: boolean;
}

interface RemixRow {
  rotation_offset: number;
}

function getRemixOffset(
  userId: string,
  hub: HubOverlayCategory,
  sectionId: string
): number {
  const row = getHubStateDb()
    .prepare(
      `SELECT rotation_offset FROM user_section_remix
       WHERE user_id = ? AND hub = ? AND section_id = ?`
    )
    .get(userId, hub, sectionId) as RemixRow | undefined;
  return row?.rotation_offset ?? 0;
}

function setRemixOffset(
  userId: string,
  hub: HubOverlayCategory,
  sectionId: string,
  offset: number
): void {
  const now = new Date().toISOString();
  getHubStateDb()
    .prepare(
      `INSERT INTO user_section_remix
         (user_id, hub, section_id, rotation_offset, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, hub, section_id)
       DO UPDATE SET rotation_offset = excluded.rotation_offset,
                     updated_at = excluded.updated_at`
    )
    .run(userId, hub, sectionId, offset, now);
}

/**
 * Compute the incoming window a given user currently sees, from their stored
 * rotation offset. `pool` should already have the user's personal overlays
 * applied (so accepted/dismissed cards are excluded). For anonymous users pass
 * `userId = null` to get the default (offset 0) window.
 */
export function getIncomingWindow(
  userId: string | null,
  hub: HubOverlayCategory,
  sectionId: string,
  pool: CardPool
): IncomingWindow {
  const candidates = orderRemixCandidates(pool.cards);
  const offset = userId ? getRemixOffset(userId, hub, sectionId) : 0;
  return {
    incoming: selectIncomingWindow(candidates, offset),
    candidateCount: candidates.length,
    canRemix: canRemix(candidates.length),
  };
}

/**
 * Advance the user's rotation by one window and persist the new offset. Returns
 * the freshly surfaced incoming window. Never mutates the shared card pool.
 */
export function advanceIncomingWindow(
  userId: string,
  hub: HubOverlayCategory,
  sectionId: string,
  pool: CardPool
): IncomingWindow {
  const candidates = orderRemixCandidates(pool.cards);
  const current = getRemixOffset(userId, hub, sectionId);
  const next = nextRemixOffset(current, candidates.length);
  if (next !== current) {
    setRemixOffset(userId, hub, sectionId, next);
  }
  return {
    incoming: selectIncomingWindow(candidates, next),
    candidateCount: candidates.length,
    canRemix: canRemix(candidates.length),
  };
}
