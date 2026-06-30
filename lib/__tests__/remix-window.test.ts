import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeHubStateDb } from "@/lib/hub-state/db";
import { createHubUser } from "@/lib/hub-state/auth";
import {
  advanceIncomingWindow,
  getIncomingWindow,
} from "@/lib/hub-state/remix";
import {
  applyUserOverlaysToPool,
  savePersonalCardAction,
  unhidePersonalCard,
} from "@/lib/hub-state/overlays";
import type { CardPool, CardStatus, ManagedCard } from "@/types/home";

let tempDir = "";

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), "remix-window-"));
  process.env.HUB_STATE_DB_PATH = path.join(tempDir, "hub-state.sqlite");
});

afterEach(async () => {
  closeHubStateDb();
  delete process.env.HUB_STATE_DB_PATH;
  await rm(tempDir, { recursive: true, force: true });
});

function makeCard(id: string, status: CardStatus, day: number): ManagedCard {
  return {
    cardId: id,
    title: id,
    description: `desc ${id}`,
    source: "src",
    imageUrl: `https://example.com/${id}.jpg`,
    imageAlt: id,
    slug: id,
    status,
    addedAt: `2026-01-${String(day).padStart(2, "0")}T00:00:00.000Z`,
    refreshBatchId: "batch",
    refreshType: "incremental",
  };
}

function makePool(cards: ManagedCard[]): CardPool {
  return {
    sectionMeta: { id: "sustained", title: "S", subtitle: "x", variant: "default" },
    cards,
  };
}

const SECTION = "sustained";

describe("remix incoming window orchestration", () => {
  it("rotates a user's window through the reserve and never surfaces promoted/hidden", async () => {
    const user = await createHubUser({ email: "a@example.com", password: "secret" });
    const pool = makePool([
      makeCard("p1", "promoted", 9),
      makeCard("h1", "hidden", 8),
      makeCard("c1", "pending", 7),
      makeCard("c2", "pending", 6),
      makeCard("c3", "queued", 5),
      makeCard("c4", "queued", 4),
      makeCard("c5", "queued", 3),
    ]);

    const first = getIncomingWindow(user.id, "home", SECTION, pool);
    expect(first.candidateCount).toBe(5);
    expect(first.canRemix).toBe(true);
    expect(first.incoming.map((c) => c.cardId)).toEqual(["c1", "c2", "c3"]);

    const surfaced = new Set<string>(first.incoming.map((c) => c.cardId));
    for (let i = 0; i < 6; i += 1) {
      const w = advanceIncomingWindow(user.id, "home", SECTION, pool);
      for (const c of w.incoming) {
        surfaced.add(c.cardId);
        expect(c.status === "pending" || c.status === "queued").toBe(true);
      }
    }
    expect([...surfaced].sort()).toEqual(["c1", "c2", "c3", "c4", "c5"]);
  });

  it("persists the rotation offset across calls and isolates it per user", async () => {
    const userA = await createHubUser({ email: "a@example.com", password: "secret" });
    const userB = await createHubUser({ email: "b@example.com", password: "secret" });
    const pool = makePool([
      makeCard("c1", "pending", 9),
      makeCard("c2", "pending", 8),
      makeCard("c3", "queued", 7),
      makeCard("c4", "queued", 6),
      makeCard("c5", "queued", 5),
    ]);

    // User A advances once.
    const aAfter = advanceIncomingWindow(userA.id, "home", SECTION, pool);
    expect(aAfter.incoming.map((c) => c.cardId)).toEqual(["c4", "c5", "c1"]);

    // A fresh read for A reflects the persisted offset (no advance).
    expect(
      getIncomingWindow(userA.id, "home", SECTION, pool).incoming.map((c) => c.cardId)
    ).toEqual(["c4", "c5", "c1"]);

    // User B is unaffected — still at the default window.
    expect(
      getIncomingWindow(userB.id, "home", SECTION, pool).incoming.map((c) => c.cardId)
    ).toEqual(["c1", "c2", "c3"]);
  });

  it("member unhide returns a personally-hidden card to the rotatable reserve", async () => {
    const user = await createHubUser({ email: "a@example.com", password: "secret" });
    const pool = makePool([
      makeCard("c1", "queued", 9),
      makeCard("c2", "queued", 8),
    ]);

    // Member hides c1 -> it leaves their candidate reserve.
    savePersonalCardAction({
      userId: user.id,
      hub: "home",
      sectionId: SECTION,
      card: pool.cards[0],
      action: "hide",
    });
    let personalized = applyUserOverlaysToPool(user.id, "home", SECTION, pool);
    expect(
      getIncomingWindow(user.id, "home", SECTION, personalized).incoming.map((c) => c.cardId)
    ).toEqual(["c2"]);

    // Unhide c1 -> it returns to the reserve and is a candidate again.
    unhidePersonalCard({ userId: user.id, hub: "home", sectionId: SECTION, cardId: "c1" });
    personalized = applyUserOverlaysToPool(user.id, "home", SECTION, pool);
    expect(
      getIncomingWindow(user.id, "home", SECTION, personalized).incoming.map((c) => c.cardId).sort()
    ).toEqual(["c1", "c2"]);

    // The shared pool was never mutated by the member's hide/unhide.
    expect(pool.cards.map((c) => c.status)).toEqual(["queued", "queued"]);
  });

  it("disables remix and is a no-op when the reserve fits one window", async () => {
    const user = await createHubUser({ email: "a@example.com", password: "secret" });
    const pool = makePool([
      makeCard("c1", "pending", 3),
      makeCard("c2", "queued", 2),
    ]);
    const before = getIncomingWindow(user.id, "home", SECTION, pool);
    expect(before.canRemix).toBe(false);
    expect(before.incoming.map((c) => c.cardId)).toEqual(["c1", "c2"]);

    const after = advanceIncomingWindow(user.id, "home", SECTION, pool);
    expect(after.incoming.map((c) => c.cardId)).toEqual(["c1", "c2"]);
  });
});
