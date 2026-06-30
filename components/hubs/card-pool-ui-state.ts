import type { HomeTrendSection, ManagedCard } from "@/types/home";
import { selectLatestPendingCards } from "@/lib/pending-card-limit";

export function pendingCardsFromPool(cards: ManagedCard[]): ManagedCard[] {
  return selectLatestPendingCards(
    cards.filter((card) => card.status === "pending")
  );
}

export function promotedTrendsFromPool(
  cards: ManagedCard[]
): HomeTrendSection["trends"] {
  const seen = new Set<string>();
  return cards
    .filter((card) => card.status === "promoted")
    .filter((card) => {
      const key = card.slug || card.cardId || card.title;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
}
