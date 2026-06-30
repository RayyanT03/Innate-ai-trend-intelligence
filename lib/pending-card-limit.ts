import type { CardPool, ManagedCard } from "@/types/home";

export const DEFAULT_MAX_PENDING_CARDS_PER_SECTION = 3;
export const DEFAULT_MAX_QUEUED_CARDS_PER_SECTION = 30;

export type PendingCardPruneStrategy = "delete" | "hide";
export type RefreshTrigger = "manual" | "scheduled" | "api";

export interface PendingCardPruneResult {
  pool: CardPool;
  keptCards: ManagedCard[];
  prunedCards: ManagedCard[];
}

export interface PendingLimitSkipResult {
  skipped: boolean;
  pendingCount: number;
  pendingLimit: number;
  queuedCount: number;
  queuedLimit: number;
  message?: string;
}

function parseLimit(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }
  return Math.floor(parsed);
}

export function getMaxPendingCardsPerSection(): number {
  return parseLimit(
    process.env.MAX_PENDING_CARDS_PER_SECTION,
    DEFAULT_MAX_PENDING_CARDS_PER_SECTION
  );
}

export function getMaxQueuedCardsPerSection(): number {
  return parseLimit(
    process.env.MAX_QUEUED_CARDS_PER_SECTION,
    DEFAULT_MAX_QUEUED_CARDS_PER_SECTION
  );
}

export function getPendingCards(pool: CardPool | null | undefined): ManagedCard[] {
  return (pool?.cards || []).filter((card) => card.status === "pending");
}

export function getQueuedCards(pool: CardPool | null | undefined): ManagedCard[] {
  return (pool?.cards || []).filter((card) => card.status === "queued");
}

function pendingSortKey(card: ManagedCard): number {
  const parsed = Date.parse(card.addedAt || "");
  return Number.isFinite(parsed) ? parsed : 0;
}

export function sortPendingCardsNewestFirst(cards: ManagedCard[]): ManagedCard[] {
  return [...cards].sort((a, b) => {
    const byDate = pendingSortKey(b) - pendingSortKey(a);
    if (byDate !== 0) {
      return byDate;
    }
    return String(b.cardId || b.slug || b.title).localeCompare(
      String(a.cardId || a.slug || a.title)
    );
  });
}

export function selectLatestPendingCards(
  cards: ManagedCard[],
  limit = getMaxPendingCardsPerSection()
): ManagedCard[] {
  if (limit <= 0) {
    return [];
  }
  return sortPendingCardsNewestFirst(cards).slice(0, limit);
}

export function selectLatestQueuedCards(
  cards: ManagedCard[],
  limit = getMaxQueuedCardsPerSection()
): ManagedCard[] {
  if (limit <= 0) {
    return [];
  }
  return sortPendingCardsNewestFirst(cards).slice(0, limit);
}

export function prunePendingCards(
  pool: CardPool,
  options: {
    limit?: number;
    strategy?: PendingCardPruneStrategy;
    nowIso?: string;
  } = {}
): PendingCardPruneResult {
  const limit = options.limit ?? getMaxPendingCardsPerSection();
  const strategy = options.strategy || "delete";
  const keepIds = new Set(
    selectLatestPendingCards(getPendingCards(pool), limit).map((card) => card.cardId)
  );
  const prunedCards = getPendingCards(pool).filter(
    (card) => !keepIds.has(card.cardId)
  );

  if (prunedCards.length === 0) {
    return {
      pool,
      keptCards: getPendingCards(pool),
      prunedCards: [],
    };
  }

  const prunedIds = new Set(prunedCards.map((card) => card.cardId));
  const nextCards =
    strategy === "hide"
      ? pool.cards.map((card) =>
          prunedIds.has(card.cardId)
            ? {
                ...card,
                status: "hidden" as const,
              }
            : card
        )
      : pool.cards.filter((card) => !prunedIds.has(card.cardId));

  const nextPool: CardPool = {
    ...pool,
    cards: nextCards,
  };

  return {
    pool: nextPool,
    keptCards: getPendingCards(nextPool),
    prunedCards,
  };
}

export function isManualRefreshTrigger(payload: Record<string, unknown>): boolean {
  return payload.refreshTrigger === "manual";
}

export function surfaceQueuedCards(
  pool: CardPool,
  options: {
    limit?: number;
    nowIso?: string;
  } = {}
): PendingCardPruneResult {
  const limit = options.limit ?? getMaxPendingCardsPerSection();
  const nowIso = options.nowIso ?? new Date().toISOString();
  const surfaced = selectLatestQueuedCards(getQueuedCards(pool), limit);
  if (surfaced.length === 0) {
    return {
      pool,
      keptCards: [],
      prunedCards: [],
    };
  }

  const surfacedIds = new Set(surfaced.map((card) => card.cardId));
  const nextPool: CardPool = {
    ...pool,
    cards: pool.cards.map((card) =>
      surfacedIds.has(card.cardId)
        ? {
            ...card,
            status: "pending" as const,
            addedAt: nowIso,
          }
        : card
    ),
  };

  return {
    pool: nextPool,
    keptCards: getPendingCards(nextPool).filter((card) =>
      surfacedIds.has(card.cardId)
    ),
    prunedCards: surfaced,
  };
}

export interface RoutedGeneratedCardsResult {
  pool: CardPool;
  pendingCards: ManagedCard[];
  queuedCards: ManagedCard[];
  droppedCards: ManagedCard[];
  replacedQueuedCards: ManagedCard[];
  pendingCountBefore: number;
  queuedCountBefore: number;
  pendingLimit: number;
  queuedLimit: number;
}

export function routeGeneratedCardsByRefreshTrigger({
  pool,
  cards,
  payload,
  pendingLimit = getMaxPendingCardsPerSection(),
  queuedLimit = getMaxQueuedCardsPerSection(),
}: {
  pool: CardPool;
  cards: ManagedCard[];
  payload: Record<string, unknown>;
  pendingLimit?: number;
  queuedLimit?: number;
}): RoutedGeneratedCardsResult {
  const pendingCountBefore = getPendingCards(pool).length;
  const queuedCountBefore = getQueuedCards(pool).length;
  const manual = isManualRefreshTrigger(payload);
  const pendingCards: ManagedCard[] = [];
  const queuedCards: ManagedCard[] = [];
  const droppedCards: ManagedCard[] = [];
  const replacedQueuedCards: ManagedCard[] = [];
  const pendingSlots = manual
    ? Number.POSITIVE_INFINITY
    : Math.max(0, pendingLimit - pendingCountBefore);
  const queuedCandidates: ManagedCard[] = [];

  for (const card of cards) {
    if (pendingCards.length < pendingSlots) {
      pendingCards.push({ ...card, status: "pending" });
      continue;
    }
    queuedCandidates.push({ ...card, status: "queued" });
  }

  const existingQueuedCards = getQueuedCards(pool);
  const nextQueuedCards = manual
    ? existingQueuedCards
    : selectLatestQueuedCards(
        [...existingQueuedCards, ...queuedCandidates],
        queuedLimit
      );
  const nextQueuedIds = new Set(nextQueuedCards.map((card) => card.cardId));

  if (manual) {
    droppedCards.push(...queuedCandidates);
  } else {
    queuedCards.push(
      ...queuedCandidates.filter((card) => nextQueuedIds.has(card.cardId))
    );
    droppedCards.push(
      ...queuedCandidates.filter((card) => !nextQueuedIds.has(card.cardId))
    );
    replacedQueuedCards.push(
      ...existingQueuedCards.filter((card) => !nextQueuedIds.has(card.cardId))
    );
  }
  const replacedQueuedIds = new Set(
    replacedQueuedCards.map((card) => card.cardId)
  );

  return {
    pool: {
      ...pool,
      cards: [
        ...pool.cards.filter((card) => !replacedQueuedIds.has(card.cardId)),
        ...pendingCards,
        ...queuedCards,
      ],
    },
    pendingCards,
    queuedCards,
    droppedCards,
    replacedQueuedCards,
    pendingCountBefore,
    queuedCountBefore,
    pendingLimit,
    queuedLimit,
  };
}

export function shouldSkipForPendingLimit({
  mode,
  pool,
  payload,
  limit = getMaxPendingCardsPerSection(),
  queuedLimit,
}: {
  mode: "full" | "incremental";
  pool: CardPool | null | undefined;
  payload: Record<string, unknown>;
  limit?: number;
  queuedLimit?: number;
}): PendingLimitSkipResult {
  const pendingCount = getPendingCards(pool).length;
  const queuedCount = getQueuedCards(pool).length;
  const pendingLimit = limit;
  const effectiveQueuedLimit = queuedLimit ?? getMaxQueuedCardsPerSection();
  const skipped = false;

  return {
    skipped,
    pendingCount,
    pendingLimit,
    queuedCount,
    queuedLimit: effectiveQueuedLimit,
    message: skipped
      ? `Automated refresh skipped because this section already has ${pendingCount} pending card${pendingCount === 1 ? "" : "s"} and ${queuedCount} queued card${queuedCount === 1 ? "" : "s"} (limits ${pendingLimit}/${effectiveQueuedLimit}).`
      : undefined,
  };
}

export function buildPendingLimitSkipPayload(
  sectionId: string,
  result: PendingLimitSkipResult
): Record<string, unknown> {
  return {
    success: true,
    skipped: true,
    skipReason: "pending_limit",
    sectionId,
    mode: "incremental",
    newCards: [],
    pendingCount: result.pendingCount,
    pendingLimit: result.pendingLimit,
    queuedCount: result.queuedCount,
    queuedLimit: result.queuedLimit,
    message: result.message,
  };
}
