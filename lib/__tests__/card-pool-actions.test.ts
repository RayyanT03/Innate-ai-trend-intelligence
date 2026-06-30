import { describe, expect, it } from "vitest";

import {
  applyCardPoolAction,
  getCardPoolCounts,
} from "@/lib/card-pool-actions";
import type { CardPool, ManagedCard } from "@/types/home";

function card(title: string, status: ManagedCard["status"]): ManagedCard {
  return {
    cardId: `${status}-${title}`,
    status,
    addedAt: "2026-05-06T00:00:00.000Z",
    refreshBatchId: "batch",
    refreshType: "incremental",
    title,
    description: `${title} description`,
    source: "Source",
    imageUrl: "https://example.com/image.jpg",
    imageAlt: title,
    slug: title.toLowerCase().replace(/\s+/g, "-"),
  };
}

function pool(cards: ManagedCard[]): CardPool {
  return {
    sectionMeta: {
      id: "sustained-themes",
      title: "Sustained Themes",
      subtitle: "Themes",
      variant: "default",
    },
    cards,
  };
}

describe("card pool actions", () => {
  it("promotes a card and reports queued counts", () => {
    const result = applyCardPoolAction(
      pool([card("Pending", "pending"), card("Queued", "queued")]),
      "pending-Pending",
      "promote"
    );

    expect(result?.card).toMatchObject({
      title: "Pending",
      status: "promoted",
    });
    expect(result?.counts).toMatchObject({
      promotedCount: 1,
      pendingCount: 0,
      queuedCount: 1,
      hiddenCount: 0,
    });
  });

  it("unhides a card back into the queued reserve without promoting it", () => {
    const result = applyCardPoolAction(
      pool([card("Hidden", "hidden"), card("Promoted", "promoted")]),
      "hidden-Hidden",
      "unhide"
    );

    expect(result?.card).toMatchObject({ title: "Hidden", status: "queued" });
    expect(result?.counts).toMatchObject({
      promotedCount: 1,
      queuedCount: 1,
      hiddenCount: 0,
    });
  });

  it("returns the deleted card while removing it from the pool", () => {
    const result = applyCardPoolAction(
      pool([card("Promoted", "promoted"), card("Hidden", "hidden")]),
      "promoted-Promoted",
      "delete"
    );

    expect(result?.card).toMatchObject({
      title: "Promoted",
      status: "promoted",
    });
    expect(result?.pool.cards.map((item) => item.title)).toEqual(["Hidden"]);
  });

  it("counts every current status", () => {
    expect(
      getCardPoolCounts(
        pool([
          card("Promoted", "promoted"),
          card("Pending", "pending"),
          card("Queued", "queued"),
          card("Hidden", "hidden"),
        ])
      )
    ).toEqual({
      promotedCount: 1,
      pendingCount: 1,
      queuedCount: 1,
      hiddenCount: 1,
    });
  });
});
