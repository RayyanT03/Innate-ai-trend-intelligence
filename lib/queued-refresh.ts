import {
  getCardPool,
  migrateVersionToCardPool,
  setCardPool,
} from "@/lib/data";
import { invalidateHubSectionsCache, type HubCategory } from "@/lib/hub-data";
import {
  getPendingCards,
  getQueuedCards,
  isManualRefreshTrigger,
  surfaceQueuedCards,
} from "@/lib/pending-card-limit";
import { verifyCardPoolImagesForVisibility } from "@/lib/image-quality-visible-gate";
import type { ManagedCard } from "@/types/home";

export const MANUAL_TREND_SEARCH_STARTED_MESSAGE =
  "Trend search has begun: the system is searching hard for new trends and it may take a few minutes.";

export interface ManualQueuedRefreshPayload {
  success: true;
  mode: "incremental";
  surfacedQueued: true;
  newCards: ManagedCard[];
  pendingCount: number;
  queuedCount: number;
  message: string;
}

export async function surfaceQueuedCardsForManualRefresh({
  sectionId,
  dashboardCategory,
  cacheScope,
  mode,
  payload,
}: {
  sectionId: string;
  dashboardCategory: "home-overview" | "beauty-overview";
  cacheScope: HubCategory;
  mode: "full" | "incremental";
  payload: Record<string, unknown>;
}): Promise<ManualQueuedRefreshPayload | null> {
  if (mode !== "incremental" || !isManualRefreshTrigger(payload)) {
    return null;
  }

  let pool = await getCardPool(sectionId, dashboardCategory);
  if (!pool) {
    pool = await migrateVersionToCardPool(sectionId, dashboardCategory);
  }
  if (!pool || getQueuedCards(pool).length === 0) {
    return null;
  }

  const result = surfaceQueuedCards(pool);
  if (result.keptCards.length === 0) {
    return null;
  }
  const keptCardIds = result.keptCards.map((card) => card.cardId);
  const visibilityGate = await verifyCardPoolImagesForVisibility(result.pool, {
    hub: cacheScope,
    sectionId,
    onlyCardIds: keptCardIds,
  });
  const nextPool = visibilityGate.pool;
  const keptCards = nextPool.cards.filter((card) =>
    keptCardIds.includes(card.cardId)
  );

  await setCardPool(sectionId, nextPool, dashboardCategory);
  invalidateHubSectionsCache(cacheScope);

  const count = keptCards.length;
  return {
    success: true,
    mode: "incremental",
    surfacedQueued: true,
    newCards: keptCards,
    pendingCount: getPendingCards(nextPool).length,
    queuedCount: getQueuedCards(nextPool).length,
    message: `${count} queued trend${count === 1 ? "" : "s"} ready to review.`,
  };
}
