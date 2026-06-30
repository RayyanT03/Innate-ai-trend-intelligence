import type { CardStatus, ManagedCard } from "@/types/home";

/**
 * Per-user "Remix" rotation of the incoming/new-trends window.
 *
 * Remix never mutates the shared card pool and never touches accepted
 * (`promoted`) cards. It is purely a per-user *view* over the stored reserve of
 * candidate cards: a rotation offset selects which slice of the reserve is
 * currently surfaced as the incoming window. Accepting a card (personal
 * `promoted` overlay) or dismissing it (personal `hidden` overlay) removes it
 * from the candidate pool; everything else simply cycles.
 *
 * Candidate reserve = cards still awaiting curation: `pending` (freshly
 * generated) and `queued` (back-pocket). `promoted` (accepted) and `hidden`
 * (dismissed / managed separately in the hidden-cards UI) are excluded.
 */

export const REMIX_WINDOW_SIZE = 3;

const RESERVE_STATUSES: ReadonlySet<CardStatus> = new Set<CardStatus>([
  "pending",
  "queued",
]);

export function isRemixCandidate(card: ManagedCard): boolean {
  return RESERVE_STATUSES.has(card.status);
}

function addedAtTime(card: ManagedCard): number {
  const parsed = Date.parse(card.addedAt || "");
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Deterministic ordering of the candidate reserve: newest first, with a stable
 * cardId tie-break so the rotation order is reproducible across requests.
 */
export function orderRemixCandidates(cards: ManagedCard[]): ManagedCard[] {
  return cards
    .filter(isRemixCandidate)
    .slice()
    .sort((a, b) => {
      const byTime = addedAtTime(b) - addedAtTime(a);
      if (byTime !== 0) return byTime;
      return (a.cardId || "").localeCompare(b.cardId || "");
    });
}

/**
 * The surfaced incoming window: up to `size` candidates starting at `offset`,
 * wrapping around the ordered reserve. When the reserve fits in a single window
 * the offset is irrelevant and the whole reserve is returned.
 */
export function selectIncomingWindow(
  candidates: ManagedCard[],
  offset: number,
  size = REMIX_WINDOW_SIZE
): ManagedCard[] {
  const n = candidates.length;
  if (n === 0) return [];
  if (n <= size) return candidates.slice();
  const start = ((offset % n) + n) % n;
  const window: ManagedCard[] = [];
  for (let i = 0; i < size; i += 1) {
    window.push(candidates[(start + i) % n]);
  }
  return window;
}

/**
 * Advance the rotation by one window. No-op when there is nothing new to show
 * (the reserve fits in a single window).
 */
export function nextRemixOffset(
  currentOffset: number,
  candidateCount: number,
  size = REMIX_WINDOW_SIZE
): number {
  if (candidateCount <= size) return currentOffset; // nothing new to rotate to
  const n = candidateCount;
  return (((currentOffset + size) % n) + n) % n;
}

/** Whether a remix would surface a different set of cards. */
export function canRemix(candidateCount: number, size = REMIX_WINDOW_SIZE): boolean {
  return candidateCount > size;
}
