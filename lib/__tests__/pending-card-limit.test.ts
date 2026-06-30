import { describe, expect, it } from "vitest";

import {
  buildPendingLimitSkipPayload,
  DEFAULT_MAX_QUEUED_CARDS_PER_SECTION,
  DEFAULT_MAX_PENDING_CARDS_PER_SECTION,
  getQueuedCards,
  getPendingCards,
  getMaxPendingCardsPerSection,
  getMaxQueuedCardsPerSection,
  prunePendingCards,
  routeGeneratedCardsByRefreshTrigger,
  selectLatestPendingCards,
  surfaceQueuedCards,
  shouldSkipForPendingLimit,
} from "@/lib/pending-card-limit";
import type { CardPool, ManagedCard } from "@/types/home";

function makeCard(
  title: string,
  status: ManagedCard["status"],
  addedAt: string
): ManagedCard {
  return {
    cardId: `${title}-${status}-${addedAt}`,
    status,
    addedAt,
    refreshBatchId: "batch-1",
    refreshType: "incremental",
    title,
    description: `${title} description`,
    source: "Dwell",
    imageUrl: "https://example.com/image.jpg",
    imageAlt: title,
    slug: title.toLowerCase().replace(/\s+/g, "-"),
  };
}

function makePool(cards: ManagedCard[]): CardPool {
  return {
    sectionMeta: {
      id: "interior-lifestyle",
      title: "Interior Lifestyle",
      subtitle: "Home category",
      variant: "default",
    },
    cards,
  };
}

describe("pending card limit helpers", () => {
  it("defaults pending to three review cards and queued to thirty hidden cards", () => {
    expect(DEFAULT_MAX_PENDING_CARDS_PER_SECTION).toBe(3);
    expect(DEFAULT_MAX_QUEUED_CARDS_PER_SECTION).toBe(30);
    expect(getMaxPendingCardsPerSection()).toBe(3);
    expect(getMaxQueuedCardsPerSection()).toBe(30);
  });

  it("keeps queued limit independent from the visible pending limit env override", () => {
    const originalPending = process.env.MAX_PENDING_CARDS_PER_SECTION;
    const originalQueued = process.env.MAX_QUEUED_CARDS_PER_SECTION;

    try {
      process.env.MAX_PENDING_CARDS_PER_SECTION = "4";
      delete process.env.MAX_QUEUED_CARDS_PER_SECTION;

      expect(getMaxPendingCardsPerSection()).toBe(4);
      expect(getMaxQueuedCardsPerSection()).toBe(30);

      process.env.MAX_QUEUED_CARDS_PER_SECTION = "12";

      expect(getMaxQueuedCardsPerSection()).toBe(12);
    } finally {
      if (originalPending === undefined) {
        delete process.env.MAX_PENDING_CARDS_PER_SECTION;
      } else {
        process.env.MAX_PENDING_CARDS_PER_SECTION = originalPending;
      }
      if (originalQueued === undefined) {
        delete process.env.MAX_QUEUED_CARDS_PER_SECTION;
      } else {
        process.env.MAX_QUEUED_CARDS_PER_SECTION = originalQueued;
      }
    }
  });

  it("selects latest pending cards deterministically", () => {
    const pending = [
      makeCard("Older", "pending", "2026-05-01T00:00:00.000Z"),
      makeCard("Newest", "pending", "2026-05-03T00:00:00.000Z"),
      makeCard("Middle", "pending", "2026-05-02T00:00:00.000Z"),
      makeCard("Also Newest", "pending", "2026-05-03T00:00:00.000Z"),
    ];

    expect(selectLatestPendingCards(pending, 3).map((card) => card.title)).toEqual([
      "Newest",
      "Also Newest",
      "Middle",
    ]);
  });

  it("deletes older pending cards while preserving promoted and hidden cards", () => {
    const pool = makePool([
      makeCard("Promoted", "promoted", "2026-05-01T00:00:00.000Z"),
      makeCard("Old Pending", "pending", "2026-05-01T00:00:00.000Z"),
      makeCard("New Pending", "pending", "2026-05-03T00:00:00.000Z"),
      makeCard("Hidden", "hidden", "2026-05-04T00:00:00.000Z"),
    ]);

    const result = prunePendingCards(pool, { limit: 1, strategy: "delete" });

    expect(result.prunedCards.map((card) => card.title)).toEqual([
      "Old Pending",
    ]);
    expect(result.pool.cards.map((card) => `${card.status}:${card.title}`)).toEqual([
      "promoted:Promoted",
      "pending:New Pending",
      "hidden:Hidden",
    ]);
  });

  it("can hide older pending cards instead of deleting them", () => {
    const pool = makePool([
      makeCard("Old Pending", "pending", "2026-05-01T00:00:00.000Z"),
      makeCard("New Pending", "pending", "2026-05-03T00:00:00.000Z"),
    ]);

    const result = prunePendingCards(pool, { limit: 1, strategy: "hide" });

    expect(result.prunedCards.map((card) => card.title)).toEqual([
      "Old Pending",
    ]);
    expect(result.pool.cards.map((card) => `${card.status}:${card.title}`)).toEqual([
      "hidden:Old Pending",
      "pending:New Pending",
    ]);
  });

  it("does not skip automated incremental refreshes below the pending limit", () => {
    const pool = makePool([
      makeCard("One", "pending", "2026-05-01T00:00:00.000Z"),
      makeCard("Two", "pending", "2026-05-02T00:00:00.000Z"),
    ]);

    expect(
      shouldSkipForPendingLimit({
        mode: "incremental",
        pool,
        payload: { refreshTrigger: "scheduled" },
        limit: 3,
      }).skipped
    ).toBe(false);
  });

  it("does not skip full regeneration even when pending cards are at the limit", () => {
    const pool = makePool([
      makeCard("One", "pending", "2026-05-01T00:00:00.000Z"),
      makeCard("Two", "pending", "2026-05-02T00:00:00.000Z"),
      makeCard("Three", "pending", "2026-05-03T00:00:00.000Z"),
    ]);

    expect(
      shouldSkipForPendingLimit({
        mode: "full",
        pool,
        payload: { refreshTrigger: "scheduled" },
        limit: 3,
      }).skipped
    ).toBe(false);
  });

  it("does not skip automated incremental refreshes at the pending limit when queue has capacity", () => {
    const pool = makePool([
      makeCard("One", "pending", "2026-05-01T00:00:00.000Z"),
      makeCard("Two", "pending", "2026-05-02T00:00:00.000Z"),
      makeCard("Three", "pending", "2026-05-03T00:00:00.000Z"),
    ]);

    const result = shouldSkipForPendingLimit({
      mode: "incremental",
      pool,
      payload: { refreshTrigger: "scheduled" },
      limit: 3,
      queuedLimit: 3,
    });

    expect(result.skipped).toBe(false);
    expect(result).toMatchObject({
      pendingCount: 3,
      pendingLimit: 3,
      queuedCount: 0,
      queuedLimit: 3,
    });
  });

  it("does not skip automated incremental refreshes when pending and queued cards are both full", () => {
    const pool = makePool([
      makeCard("One", "pending", "2026-05-01T00:00:00.000Z"),
      makeCard("Two", "pending", "2026-05-02T00:00:00.000Z"),
      makeCard("Three", "pending", "2026-05-03T00:00:00.000Z"),
      makeCard("Queued One", "queued", "2026-05-04T00:00:00.000Z"),
      makeCard("Queued Two", "queued", "2026-05-05T00:00:00.000Z"),
      makeCard("Queued Three", "queued", "2026-05-06T00:00:00.000Z"),
    ]);

    const result = shouldSkipForPendingLimit({
      mode: "incremental",
      pool,
      payload: { refreshTrigger: "scheduled" },
      limit: 3,
      queuedLimit: 3,
    });

    expect(result.skipped).toBe(false);
    expect(buildPendingLimitSkipPayload("interior-lifestyle", result)).toMatchObject({
      skipped: true,
      skipReason: "pending_limit",
      newCards: [],
      pendingCount: 3,
      pendingLimit: 3,
      queuedCount: 3,
      queuedLimit: 3,
    });
  });

  it("does not skip manual incremental refreshes at the pending limit", () => {
    const pool = makePool([
      makeCard("One", "pending", "2026-05-01T00:00:00.000Z"),
      makeCard("Two", "pending", "2026-05-02T00:00:00.000Z"),
      makeCard("Three", "pending", "2026-05-03T00:00:00.000Z"),
    ]);

    expect(
      shouldSkipForPendingLimit({
        mode: "incremental",
        pool,
        payload: { refreshTrigger: "manual" },
        limit: 3,
        queuedLimit: 0,
      }).skipped
    ).toBe(false);
  });

  it("surfaces queued cards as pending for manual refreshes", () => {
    const pool = makePool([
      makeCard("Old Queued", "queued", "2026-05-01T00:00:00.000Z"),
      makeCard("New Queued", "queued", "2026-05-03T00:00:00.000Z"),
    ]);

    const result = surfaceQueuedCards(pool, {
      limit: 1,
      nowIso: "2026-05-06T00:00:00.000Z",
    });

    expect(result.keptCards.map((card) => card.title)).toEqual(["New Queued"]);
    expect(getQueuedCards(result.pool).map((card) => card.title)).toEqual([
      "Old Queued",
    ]);
    expect(result.pool.cards.map((card) => `${card.status}:${card.title}`)).toEqual([
      "queued:Old Queued",
      "pending:New Queued",
    ]);
  });

  it("surfaces only the visible pending cap from a thirty-card queue by default", () => {
    const queued = Array.from({ length: 30 }, (_, index) =>
      makeCard(
        `Queued ${index + 1}`,
        "queued",
        new Date(Date.UTC(2026, 4, index + 1)).toISOString()
      )
    );
    const pool = makePool(queued);

    const result = surfaceQueuedCards(pool, {
      nowIso: "2026-06-01T00:00:00.000Z",
    });

    expect(result.prunedCards.map((card) => card.title)).toEqual([
      "Queued 30",
      "Queued 29",
      "Queued 28",
    ]);
    expect(getPendingCards(result.pool).map((card) => card.title)).toEqual([
      "Queued 28",
      "Queued 29",
      "Queued 30",
    ]);
    expect(getQueuedCards(result.pool)).toHaveLength(27);
  });

  it("routes scheduled generated cards into pending slots first, then queued slots", () => {
    const pool = makePool([
      makeCard("Existing Pending A", "pending", "2026-05-01T00:00:00.000Z"),
      makeCard("Existing Pending B", "pending", "2026-05-02T00:00:00.000Z"),
    ]);
    const generated = [
      makeCard("Generated One", "pending", "2026-05-03T00:00:00.000Z"),
      makeCard("Generated Two", "pending", "2026-05-04T00:00:00.000Z"),
      makeCard("Generated Three", "pending", "2026-05-05T00:00:00.000Z"),
    ];

    const result = routeGeneratedCardsByRefreshTrigger({
      pool,
      cards: generated,
      payload: { refreshTrigger: "scheduled" },
      pendingLimit: 3,
      queuedLimit: 1,
    });

    expect(result.pendingCards.map((card) => card.title)).toEqual([
      "Generated One",
    ]);
    expect(result.queuedCards.map((card) => card.title)).toEqual([
      "Generated Three",
    ]);
    expect(result.droppedCards.map((card) => card.title)).toEqual([
      "Generated Two",
    ]);
    expect(result.replacedQueuedCards).toHaveLength(0);
  });

  it("rotates newest scheduled generated cards into a full queue without touching pending, promoted, or hidden cards", () => {
    const pool = makePool([
      makeCard("Promoted", "promoted", "2026-04-30T00:00:00.000Z"),
      makeCard("Existing Pending A", "pending", "2026-05-01T00:00:00.000Z"),
      makeCard("Existing Pending B", "pending", "2026-05-02T00:00:00.000Z"),
      makeCard("Existing Pending C", "pending", "2026-05-03T00:00:00.000Z"),
      makeCard("Old Queued", "queued", "2026-05-04T00:00:00.000Z"),
      makeCard("Middle Queued", "queued", "2026-05-05T00:00:00.000Z"),
      makeCard("New Queued", "queued", "2026-05-06T00:00:00.000Z"),
      makeCard("Hidden", "hidden", "2026-05-07T00:00:00.000Z"),
    ]);
    const generated = [
      makeCard("Generated One", "pending", "2026-05-08T00:00:00.000Z"),
      makeCard("Generated Two", "pending", "2026-05-09T00:00:00.000Z"),
    ];

    const result = routeGeneratedCardsByRefreshTrigger({
      pool,
      cards: generated,
      payload: { refreshTrigger: "scheduled" },
      pendingLimit: 3,
      queuedLimit: 3,
    });

    expect(result.pendingCards).toHaveLength(0);
    expect(result.queuedCards.map((card) => card.title)).toEqual([
      "Generated One",
      "Generated Two",
    ]);
    expect(result.replacedQueuedCards.map((card) => card.title)).toEqual([
      "Old Queued",
      "Middle Queued",
    ]);
    expect(result.droppedCards).toHaveLength(0);
    expect(result.pool.cards.map((card) => `${card.status}:${card.title}`)).toEqual([
      "promoted:Promoted",
      "pending:Existing Pending A",
      "pending:Existing Pending B",
      "pending:Existing Pending C",
      "queued:New Queued",
      "hidden:Hidden",
      "queued:Generated One",
      "queued:Generated Two",
    ]);
  });

  it("keeps thirty queued cards and evicts the oldest queued cards first during scheduled refreshes", () => {
    const existingQueued = Array.from({ length: 30 }, (_, index) =>
      makeCard(
        `Queued ${index + 1}`,
        "queued",
        new Date(Date.UTC(2026, 4, index + 1)).toISOString()
      )
    );
    const pool = makePool([
      makeCard("Promoted", "promoted", "2026-04-30T00:00:00.000Z"),
      makeCard("Existing Pending A", "pending", "2026-05-31T00:00:00.000Z"),
      makeCard("Existing Pending B", "pending", "2026-06-01T00:00:00.000Z"),
      makeCard("Existing Pending C", "pending", "2026-06-02T00:00:00.000Z"),
      ...existingQueued,
      makeCard("Hidden", "hidden", "2026-06-03T00:00:00.000Z"),
    ]);
    const generated = [
      makeCard("Generated One", "pending", "2026-06-04T00:00:00.000Z"),
      makeCard("Generated Two", "pending", "2026-06-05T00:00:00.000Z"),
      makeCard("Generated Three", "pending", "2026-06-06T00:00:00.000Z"),
    ];

    const result = routeGeneratedCardsByRefreshTrigger({
      pool,
      cards: generated,
      payload: { refreshTrigger: "scheduled" },
      pendingLimit: 3,
      queuedLimit: 30,
    });

    expect(result.pendingCards).toHaveLength(0);
    expect(result.queuedCards.map((card) => card.title)).toEqual([
      "Generated One",
      "Generated Two",
      "Generated Three",
    ]);
    expect(result.replacedQueuedCards.map((card) => card.title)).toEqual([
      "Queued 1",
      "Queued 2",
      "Queued 3",
    ]);
    expect(result.droppedCards).toHaveLength(0);
    expect(getQueuedCards(result.pool)).toHaveLength(30);
    expect(result.pool.cards.map((card) => `${card.status}:${card.title}`)).toContain(
      "promoted:Promoted"
    );
    expect(result.pool.cards.map((card) => `${card.status}:${card.title}`)).toContain(
      "hidden:Hidden"
    );
  });

  it("fills partial queues up to thirty before evicting the oldest queued cards", () => {
    const existingQueued = Array.from({ length: 29 }, (_, index) =>
      makeCard(
        `Queued ${index + 1}`,
        "queued",
        new Date(Date.UTC(2026, 4, index + 1)).toISOString()
      )
    );
    const pool = makePool([
      makeCard("Existing Pending A", "pending", "2026-05-31T00:00:00.000Z"),
      makeCard("Existing Pending B", "pending", "2026-06-01T00:00:00.000Z"),
      makeCard("Existing Pending C", "pending", "2026-06-02T00:00:00.000Z"),
      ...existingQueued,
    ]);
    const generated = [
      makeCard("Generated One", "pending", "2026-06-04T00:00:00.000Z"),
      makeCard("Generated Two", "pending", "2026-06-05T00:00:00.000Z"),
      makeCard("Generated Three", "pending", "2026-06-06T00:00:00.000Z"),
    ];

    const result = routeGeneratedCardsByRefreshTrigger({
      pool,
      cards: generated,
      payload: { refreshTrigger: "scheduled" },
      pendingLimit: 3,
      queuedLimit: 30,
    });

    expect(result.queuedCards.map((card) => card.title)).toEqual([
      "Generated One",
      "Generated Two",
      "Generated Three",
    ]);
    expect(result.replacedQueuedCards.map((card) => card.title)).toEqual([
      "Queued 1",
      "Queued 2",
    ]);
    expect(getQueuedCards(result.pool)).toHaveLength(30);
  });

  it("routes manual generated cards directly to pending even over the visible cap", () => {
    const pool = makePool([
      makeCard("Existing Pending A", "pending", "2026-05-01T00:00:00.000Z"),
      makeCard("Existing Pending B", "pending", "2026-05-02T00:00:00.000Z"),
      makeCard("Existing Pending C", "pending", "2026-05-03T00:00:00.000Z"),
    ]);
    const generated = [
      makeCard("Generated Manual", "pending", "2026-05-04T00:00:00.000Z"),
    ];

    const result = routeGeneratedCardsByRefreshTrigger({
      pool,
      cards: generated,
      payload: { refreshTrigger: "manual" },
      pendingLimit: 3,
      queuedLimit: 0,
    });

    expect(result.pendingCards.map((card) => card.title)).toEqual([
      "Generated Manual",
    ]);
    expect(result.queuedCards).toHaveLength(0);
    expect(result.pool.cards.filter((card) => card.status === "pending")).toHaveLength(4);
  });
});
