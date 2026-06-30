import type { CardPool, CardStatus, ManagedCard } from "@/types/home";

export type CardPoolAction = "promote" | "hide" | "unhide" | "delete";

// Non-delete actions map directly to a target status. "unhide" returns a card
// to the rotatable reserve (queued) without promoting it into the visible set.
const ACTION_STATUS: Record<"promote" | "hide" | "unhide", CardStatus> = {
  promote: "promoted",
  hide: "hidden",
  unhide: "queued",
};

export interface CardPoolCounts {
  promotedCount: number;
  pendingCount: number;
  queuedCount: number;
  hiddenCount: number;
}

export interface CardPoolActionResult {
  pool: CardPool;
  card: ManagedCard;
  counts: CardPoolCounts;
}

export function getCardPoolCounts(pool: CardPool): CardPoolCounts {
  return {
    promotedCount: pool.cards.filter((card) => card.status === "promoted")
      .length,
    pendingCount: pool.cards.filter((card) => card.status === "pending").length,
    queuedCount: pool.cards.filter((card) => card.status === "queued").length,
    hiddenCount: pool.cards.filter((card) => card.status === "hidden").length,
  };
}

export function applyCardPoolAction(
  pool: CardPool,
  cardId: string,
  action: CardPoolAction
): CardPoolActionResult | null {
  const card = pool.cards.find((candidate) => candidate.cardId === cardId);
  if (!card) {
    return null;
  }

  const nextPool: CardPool =
    action === "delete"
      ? {
          ...pool,
          cards: pool.cards.filter((candidate) => candidate.cardId !== cardId),
        }
      : {
          ...pool,
          cards: pool.cards.map((candidate) =>
            candidate.cardId === cardId
              ? { ...candidate, status: ACTION_STATUS[action] }
              : candidate
          ),
        };

  return {
    pool: nextPool,
    card:
      action === "delete"
        ? card
        : { ...card, status: ACTION_STATUS[action] },
    counts: getCardPoolCounts(nextPool),
  };
}
