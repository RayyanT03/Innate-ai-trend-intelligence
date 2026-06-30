import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeHubStateDb } from "@/lib/hub-state/db";
import { createHubUser } from "@/lib/hub-state/auth";
import {
  applyUserOverlaysToSections,
  applyUserOverlaysToPool,
  savePersonalCardAction,
  savePersonalSectionEdits,
} from "@/lib/hub-state/overlays";
import type { CardPool, HomeTrendSection, ManagedCard } from "@/types/home";

let tempDir = "";

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), "hub-state-overlays-"));
  process.env.HUB_STATE_DB_PATH = path.join(tempDir, "hub-state.sqlite");
});

afterEach(async () => {
  closeHubStateDb();
  delete process.env.HUB_STATE_DB_PATH;
  await rm(tempDir, { recursive: true, force: true });
});

describe("hub personalization overlays", () => {
  it("keeps main-card photo edits isolated by user and sparse", async () => {
    const userA = await createHubUser({
      email: "a@example.com",
      password: "secret",
    });
    const userB = await createHubUser({
      email: "b@example.com",
      password: "secret",
    });
    const pool = makePool([
      makeCard("card-1", {
        imageUrl: "https://main.example/image.jpg",
        title: "Main title",
      }),
    ]);

    const personalizedSection: HomeTrendSection = {
      ...sectionFromPool(pool),
      trends: [
        {
          ...pool.cards[0],
          imageUrl: "https://uploads.example/user-a.jpg",
          imagePinned: true,
        },
      ],
    };

    savePersonalSectionEdits({
      userId: userA.id,
      hub: "home",
      section: personalizedSection,
      basePool: pool,
    });

    expect(applyUserOverlaysToPool(userA.id, "home", "colour-aesthetics", pool).cards[0])
      .toMatchObject({
        imageUrl: "https://uploads.example/user-a.jpg",
        mainImageUrl: "https://main.example/image.jpg",
        personalizedFields: expect.arrayContaining(["imageUrl", "imagePinned"]),
      });
    expect(applyUserOverlaysToPool(userB.id, "home", "colour-aesthetics", pool).cards[0])
      .toMatchObject({
        imageUrl: "https://main.example/image.jpg",
        title: "Main title",
      });

    const refreshedPool = makePool([
      makeCard("card-1", {
        imageUrl: "https://main.example/refresh.jpg",
        title: "Refreshed main title",
      }),
    ]);
    expect(
      applyUserOverlaysToPool(userA.id, "home", "colour-aesthetics", refreshedPool)
        .cards[0]
    ).toMatchObject({
      imageUrl: "https://uploads.example/user-a.jpg",
      title: "Refreshed main title",
      mainImageUrl: "https://main.example/refresh.jpg",
    });
  });

  it("lets a user accept a pending card without promoting it for everyone", async () => {
    const userA = await createHubUser({
      email: "a@example.com",
      password: "secret",
    });
    const userB = await createHubUser({
      email: "b@example.com",
      password: "secret",
    });
    const pending = makeCard("card-2", { status: "pending", title: "Pending" });
    const pool = makePool([pending]);

    savePersonalCardAction({
      userId: userA.id,
      hub: "beauty",
      sectionId: "fragrance",
      card: pending,
      action: "promote",
    });

    expect(applyUserOverlaysToPool(userA.id, "beauty", "fragrance", pool).cards[0].status)
      .toBe("promoted");
    expect(applyUserOverlaysToPool(userB.id, "beauty", "fragrance", pool).cards[0].status)
      .toBe("pending");
  });

  it("keeps member hide and delete actions scoped to that user", async () => {
    const userA = await createHubUser({
      email: "a@example.com",
      password: "secret",
    });
    const userB = await createHubUser({
      email: "b@example.com",
      password: "secret",
    });
    const userC = await createHubUser({
      email: "c@example.com",
      password: "secret",
    });
    const pool = makePool([
      makeCard("card-1", { title: "Shared Card One" }),
      makeCard("card-2", { title: "Shared Card Two" }),
    ]);
    const baseSection = sectionFromPool(pool);

    savePersonalCardAction({
      userId: userA.id,
      hub: "home",
      sectionId: "colour-aesthetics",
      card: pool.cards[0],
      action: "hide",
    });
    savePersonalCardAction({
      userId: userB.id,
      hub: "home",
      sectionId: "colour-aesthetics",
      card: pool.cards[1],
      action: "delete",
    });

    const userASection = applyUserOverlaysToSections(userA.id, "home", [
      baseSection,
    ])[0];
    expect(userASection.trends.find((trend) => trend.cardId === "card-1"))
      .toBeUndefined();
    expect(userASection.trends.find((trend) => trend.cardId === "card-2"))
      .toMatchObject({ title: "Shared Card Two" });

    const userBSection = applyUserOverlaysToSections(userB.id, "home", [
      baseSection,
    ])[0];
    expect(userBSection.trends.find((trend) => trend.cardId === "card-1"))
      .toMatchObject({ title: "Shared Card One" });
    expect(userBSection.trends.find((trend) => trend.cardId === "card-2"))
      .toBeUndefined();

    const userCSection = applyUserOverlaysToSections(userC.id, "home", [
      baseSection,
    ])[0];
    expect(userCSection.trends.map((trend) => trend.cardId)).toEqual([
      "card-1",
      "card-2",
    ]);
    expect(pool.cards.map((card) => card.status)).toEqual([
      "promoted",
      "promoted",
    ]);
  });

  it("persists card removals done in edit mode as personal deletions", async () => {
    const userA = await createHubUser({
      email: "a@example.com",
      password: "secret",
    });
    const userB = await createHubUser({
      email: "b@example.com",
      password: "secret",
    });
    const pool = makePool([
      makeCard("card-1", { title: "Shared Card One" }),
      makeCard("card-2", { title: "Shared Card Two" }),
      makeCard("card-3", { title: "Shared Card Three" }),
    ]);
    const baseSection = sectionFromPool(pool);

    // User A opens edit mode and removes card-2, then saves the remaining two.
    savePersonalSectionEdits({
      userId: userA.id,
      hub: "home",
      section: {
        ...baseSection,
        trends: [pool.cards[0], pool.cards[2]],
      },
      basePool: pool,
    });

    const userASection = applyUserOverlaysToSections(userA.id, "home", [
      baseSection,
    ])[0];
    expect(userASection.trends.map((trend) => trend.cardId)).toEqual([
      "card-1",
      "card-3",
    ]);
    // Pool view used on reload must also drop the removed card.
    expect(
      applyUserOverlaysToPool(userA.id, "home", "colour-aesthetics", pool).cards
        .filter((card) => card.status === "promoted")
        .map((card) => card.cardId)
    ).toEqual(["card-1", "card-3"]);

    // The removal is personal — other users still see all three cards, and the
    // shared pool is untouched.
    expect(
      applyUserOverlaysToSections(userB.id, "home", [baseSection])[0].trends.map(
        (trend) => trend.cardId
      )
    ).toEqual(["card-1", "card-2", "card-3"]);
    expect(pool.cards.map((card) => card.status)).toEqual([
      "promoted",
      "promoted",
      "promoted",
    ]);
  });

  it("removes a member's own manually added card when it is deleted in edit mode", async () => {
    const userA = await createHubUser({
      email: "a@example.com",
      password: "secret",
    });
    const pool = makePool([makeCard("card-1", { title: "Shared Card One" })]);
    const baseSection = sectionFromPool(pool);
    const manualCard = makeCard("manual-colour-aesthetics-remove", {
      title: "Personal manual card",
      refreshBatchId: "personal-manual",
    });

    savePersonalSectionEdits({
      userId: userA.id,
      hub: "home",
      section: {
        ...baseSection,
        trends: [...baseSection.trends, manualCard],
      },
      basePool: pool,
    });
    expect(
      applyUserOverlaysToSections(userA.id, "home", [baseSection])[0].trends.map(
        (trend) => trend.cardId
      )
    ).toEqual(["card-1", "manual-colour-aesthetics-remove"]);

    // Now remove the manual card in a follow-up edit save.
    savePersonalSectionEdits({
      userId: userA.id,
      hub: "home",
      section: { ...baseSection, trends: [...baseSection.trends] },
      basePool: pool,
    });
    expect(
      applyUserOverlaysToSections(userA.id, "home", [baseSection])[0].trends.map(
        (trend) => trend.cardId
      )
    ).toEqual(["card-1"]);
  });

  it("persists manually added personal cards without adding them for other users", async () => {
    const userA = await createHubUser({
      email: "a@example.com",
      password: "secret",
    });
    const userB = await createHubUser({
      email: "b@example.com",
      password: "secret",
    });
    const pool = makePool([makeCard("card-1")]);
    const baseSection = sectionFromPool(pool);
    const manualCard = makeCard("manual-colour-aesthetics-test", {
      title: "Personal manual card",
      imageUrl: "/uploads/user-a/manual-card.png",
      refreshBatchId: "personal-manual",
    });

    savePersonalSectionEdits({
      userId: userA.id,
      hub: "home",
      section: {
        ...baseSection,
        trends: [...baseSection.trends, manualCard],
      },
      basePool: pool,
    });

    expect(
      applyUserOverlaysToSections(userA.id, "home", [baseSection])[0].trends
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          cardId: manualCard.cardId,
          title: "Personal manual card",
          imageUrl: "/uploads/user-a/manual-card.png",
        }),
      ])
    );
    expect(applyUserOverlaysToSections(userB.id, "home", [baseSection])[0].trends)
      .toHaveLength(1);

    savePersonalSectionEdits({
      userId: userA.id,
      hub: "home",
      section: {
        ...baseSection,
        trends: [
          ...baseSection.trends,
          { ...manualCard, title: "Edited personal manual card" },
        ],
      },
      basePool: pool,
    });

    expect(
      applyUserOverlaysToSections(userA.id, "home", [baseSection])[0].trends
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          cardId: manualCard.cardId,
          title: "Edited personal manual card",
        }),
      ])
    );
  });

  it("keeps member trend-card reorder personal and appends new main cards after the saved order", async () => {
    const userA = await createHubUser({
      email: "a@example.com",
      password: "secret",
    });
    const userB = await createHubUser({
      email: "b@example.com",
      password: "secret",
    });
    const pool = makePool([
      makeCard("card-1", { title: "Card One" }),
      makeCard("card-2", { title: "Card Two" }),
      makeCard("card-3", { title: "Card Three" }),
    ]);
    const baseSection = sectionFromPool(pool);

    savePersonalSectionEdits({
      userId: userA.id,
      hub: "home",
      section: {
        ...baseSection,
        trends: [pool.cards[2], pool.cards[0], pool.cards[1]],
      },
      basePool: pool,
    });

    expect(
      applyUserOverlaysToSections(userA.id, "home", [baseSection])[0].trends.map(
        (trend) => trend.cardId
      )
    ).toEqual(["card-3", "card-1", "card-2"]);
    expect(
      applyUserOverlaysToPool(userA.id, "home", "colour-aesthetics", pool).cards.map(
        (card) => card.cardId
      )
    ).toEqual(["card-3", "card-1", "card-2"]);
    expect(
      applyUserOverlaysToSections(userB.id, "home", [baseSection])[0].trends.map(
        (trend) => trend.cardId
      )
    ).toEqual(["card-1", "card-2", "card-3"]);

    const refreshedPool = makePool([
      makeCard("card-1", { title: "Refreshed Card One" }),
      makeCard("card-2", { title: "Refreshed Card Two" }),
      makeCard("card-3", { title: "Refreshed Card Three" }),
      makeCard("card-4", { title: "New Main Card Four" }),
    ]);
    const refreshedSection = sectionFromPool(refreshedPool);

    expect(
      applyUserOverlaysToSections(userA.id, "home", [refreshedSection])[0].trends.map(
        (trend) => trend.cardId
      )
    ).toEqual(["card-3", "card-1", "card-2", "card-4"]);
    expect(
      applyUserOverlaysToSections(userB.id, "home", [refreshedSection])[0].trends.map(
        (trend) => trend.cardId
      )
    ).toEqual(["card-1", "card-2", "card-3", "card-4"]);
  });

  it("preserves multiple users' personal hub states across a refresh-all baseline change", async () => {
    const userA = await createHubUser({
      email: "a@example.com",
      password: "secret",
    });
    const userB = await createHubUser({
      email: "b@example.com",
      password: "secret",
    });
    const userC = await createHubUser({
      email: "c@example.com",
      password: "secret",
    });
    const basePool = makePool([
      makeCard("card-1", {
        title: "Main Card One",
        description: "Original description",
        imageUrl: "https://main.example/card-1.jpg",
      }),
      makeCard("card-2", {
        title: "Main Card Two",
      }),
      makeCard("card-3", {
        title: "Pending Card Three",
        status: "pending",
      }),
    ]);
    const baseSection = sectionFromPool(basePool);
    const manualCard = makeCard("manual-user-a", {
      title: "User A Manual Card",
      imageUrl: "/uploads/a/manual.png",
      refreshBatchId: "personal-manual",
    });

    savePersonalSectionEdits({
      userId: userA.id,
      hub: "home",
      section: {
        ...baseSection,
        trends: [
          {
            ...basePool.cards[0],
            title: "User A Card One",
            imageUrl: "/uploads/a/card-1.png",
            imagePinned: true,
          },
          basePool.cards[1],
          basePool.cards[2],
          manualCard,
        ],
      },
      basePool,
    });

    savePersonalCardAction({
      userId: userB.id,
      hub: "home",
      sectionId: "colour-aesthetics",
      card: basePool.cards[1],
      action: "hide",
    });
    savePersonalCardAction({
      userId: userB.id,
      hub: "home",
      sectionId: "colour-aesthetics",
      card: basePool.cards[2],
      action: "promote",
    });

    const refreshedPool = makePool([
      makeCard("card-2", {
        title: "Refreshed Card Two",
      }),
      makeCard("card-3", {
        title: "Refreshed Pending Card Three",
        status: "pending",
      }),
      makeCard("card-4", {
        title: "New Main Card Four",
      }),
    ]);
    const refreshedSection = sectionFromPool(refreshedPool);

    const userASection = applyUserOverlaysToSections(userA.id, "home", [
      refreshedSection,
    ])[0];
    expect(userASection.trends).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          cardId: "card-1",
          title: "User A Card One",
          imageUrl: "/uploads/a/card-1.png",
          mainImageUrl: "https://main.example/card-1.jpg",
        }),
        expect.objectContaining({
          cardId: "manual-user-a",
          title: "User A Manual Card",
          imageUrl: "/uploads/a/manual.png",
        }),
      ])
    );
    expect(userASection.trends).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          cardId: "card-4",
          title: "New Main Card Four",
        }),
      ])
    );

    const userBSection = applyUserOverlaysToSections(userB.id, "home", [
      refreshedSection,
    ])[0];
    expect(userBSection.trends.find((trend) => trend.cardId === "card-2"))
      .toBeUndefined();
    expect(userBSection.trends.find((trend) => trend.cardId === "card-3"))
      .toMatchObject({
        title: "Refreshed Pending Card Three",
        status: "promoted",
      });
    expect(userBSection.trends.find((trend) => trend.cardId === "card-4"))
      .toBeTruthy();

    const userCSection = applyUserOverlaysToSections(userC.id, "home", [
      refreshedSection,
    ])[0];
    expect(userCSection.trends.find((trend) => trend.cardId === "card-2"))
      .toMatchObject({
        title: "Refreshed Card Two",
      });
    expect(userCSection.trends.find((trend) => trend.cardId === "card-3"))
      .toMatchObject({
        status: "pending",
      });
    expect(userCSection.trends.find((trend) => trend.cardId === "manual-user-a"))
      .toBeUndefined();
  });
});

function makeCard(
  cardId: string,
  overrides: Partial<ManagedCard> = {}
): ManagedCard {
  return {
    cardId,
    title: "Trend",
    description: "Description",
    source: "Source",
    imageUrl: "https://example.com/image.jpg",
    imageAlt: "Image",
    slug: cardId,
    status: "promoted",
    addedAt: "2026-01-01T00:00:00.000Z",
    refreshBatchId: "batch",
    refreshType: "seed",
    ...overrides,
  };
}

function makePool(cards: ManagedCard[]): CardPool {
  return {
    sectionMeta: {
      id: "colour-aesthetics",
      title: "Colour",
      subtitle: "Aesthetics",
      variant: "default",
    },
    cards,
  };
}

function sectionFromPool(pool: CardPool): HomeTrendSection {
  return {
    id: pool.sectionMeta.id,
    title: pool.sectionMeta.title,
    subtitle: pool.sectionMeta.subtitle,
    variant: pool.sectionMeta.variant,
    trends: pool.cards,
  };
}
