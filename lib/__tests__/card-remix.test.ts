import { describe, it, expect } from "vitest";
import type { CardStatus, ManagedCard } from "@/types/home";
import {
  REMIX_WINDOW_SIZE,
  canRemix,
  isRemixCandidate,
  nextRemixOffset,
  orderRemixCandidates,
  selectIncomingWindow,
} from "@/lib/card-remix";

function card(id: string, status: CardStatus, addedAt: string): ManagedCard {
  return {
    cardId: id,
    title: id,
    description: `desc ${id}`,
    source: "src",
    imageUrl: `https://example.com/${id}.jpg`,
    imageAlt: id,
    slug: id,
    status,
    addedAt,
    refreshBatchId: "batch",
    refreshType: "incremental",
  };
}

function iso(day: number): string {
  return `2026-01-${String(day).padStart(2, "0")}T00:00:00.000Z`;
}

describe("card-remix pure logic", () => {
  it("treats only pending and queued cards as candidates", () => {
    expect(isRemixCandidate(card("a", "pending", iso(1)))).toBe(true);
    expect(isRemixCandidate(card("b", "queued", iso(1)))).toBe(true);
    expect(isRemixCandidate(card("c", "promoted", iso(1)))).toBe(false);
    expect(isRemixCandidate(card("d", "hidden", iso(1)))).toBe(false);
  });

  it("orders candidates newest-first with a stable cardId tie-break", () => {
    const cards = [
      card("z", "pending", iso(1)),
      card("a", "queued", iso(3)),
      card("m", "pending", iso(3)),
      card("promo", "promoted", iso(9)),
    ];
    const ordered = orderRemixCandidates(cards).map((c) => c.cardId);
    // iso(3) cards first (a before m by id), then iso(1); promoted excluded.
    expect(ordered).toEqual(["a", "m", "z"]);
  });

  it("NEVER surfaces promoted or hidden cards, across every rotation", () => {
    const cards: ManagedCard[] = [
      card("p1", "promoted", iso(9)),
      card("p2", "promoted", iso(8)),
      card("h1", "hidden", iso(7)),
      card("c1", "pending", iso(6)),
      card("c2", "pending", iso(5)),
      card("c3", "queued", iso(4)),
      card("c4", "queued", iso(3)),
      card("c5", "queued", iso(2)),
    ];
    const candidates = orderRemixCandidates(cards);
    expect(candidates).toHaveLength(5);

    let offset = 0;
    const surfacedIds = new Set<string>();
    // Rotate well past one full cycle.
    for (let i = 0; i < 12; i += 1) {
      const window = selectIncomingWindow(candidates, offset);
      for (const c of window) {
        surfacedIds.add(c.cardId);
        expect(c.status === "pending" || c.status === "queued").toBe(true);
      }
      offset = nextRemixOffset(offset, candidates.length);
    }
    // Every candidate eventually surfaces; no accepted/dismissed card ever does.
    expect([...surfacedIds].sort()).toEqual(["c1", "c2", "c3", "c4", "c5"]);
    expect(surfacedIds.has("p1")).toBe(false);
    expect(surfacedIds.has("p2")).toBe(false);
    expect(surfacedIds.has("h1")).toBe(false);
  });

  it("returns the whole reserve and disables remix when it fits one window", () => {
    const cards = [
      card("c1", "pending", iso(3)),
      card("c2", "pending", iso(2)),
      card("c3", "queued", iso(1)),
    ];
    const candidates = orderRemixCandidates(cards);
    expect(selectIncomingWindow(candidates, 0).map((c) => c.cardId)).toEqual([
      "c1",
      "c2",
      "c3",
    ]);
    expect(canRemix(candidates.length)).toBe(false);
    // Advancing is a no-op when nothing new can be shown.
    expect(nextRemixOffset(0, candidates.length)).toBe(0);
  });

  it("rotates through a larger reserve in fresh windows and wraps", () => {
    const cards = Array.from({ length: 5 }, (_, i) =>
      card(`c${i}`, i % 2 === 0 ? "pending" : "queued", iso(10 - i))
    );
    const candidates = orderRemixCandidates(cards); // c0..c4 newest-first
    expect(candidates.map((c) => c.cardId)).toEqual([
      "c0",
      "c1",
      "c2",
      "c3",
      "c4",
    ]);
    expect(canRemix(candidates.length)).toBe(true);

    const w0 = selectIncomingWindow(candidates, 0).map((c) => c.cardId);
    expect(w0).toEqual(["c0", "c1", "c2"]);

    const off1 = nextRemixOffset(0, candidates.length);
    expect(off1).toBe(REMIX_WINDOW_SIZE % 5); // 3
    const w1 = selectIncomingWindow(candidates, off1).map((c) => c.cardId);
    expect(w1).toEqual(["c3", "c4", "c0"]); // wraps around

    const off2 = nextRemixOffset(off1, candidates.length);
    expect(off2).toBe(1); // (3 + 3) % 5
    const w2 = selectIncomingWindow(candidates, off2).map((c) => c.cardId);
    expect(w2).toEqual(["c1", "c2", "c3"]);
  });

  it("handles an empty reserve", () => {
    expect(selectIncomingWindow([], 0)).toEqual([]);
    expect(canRemix(0)).toBe(false);
    expect(nextRemixOffset(0, 0)).toBe(0);
  });
});
