import { describe, it, expect, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";
import type { CardPool, HomeTrendSection } from "@/types/home";

const getHubUserFromRequest = vi.fn();
const getCardPool = vi.fn();
const migrateVersionToCardPool = vi.fn();
const setSectionData = vi.fn();
const setCardPool = vi.fn();
const getSectionActiveVersion = vi.fn();
const savePersonalSectionEdits = vi.fn();
const invalidateHubSectionsCache = vi.fn();

vi.mock("@/lib/hub-state/auth", () => ({
  getHubUserFromRequest: (req: unknown) => getHubUserFromRequest(req),
}));

vi.mock("@/lib/data", () => ({
  getCardPool: (...args: unknown[]) => getCardPool(...args),
  migrateVersionToCardPool: (...args: unknown[]) => migrateVersionToCardPool(...args),
  setSectionData: (...args: unknown[]) => setSectionData(...args),
  setCardPool: (...args: unknown[]) => setCardPool(...args),
  getSectionActiveVersion: (...args: unknown[]) => getSectionActiveVersion(...args),
  hashPrompt: () => "hash",
}));

vi.mock("@/lib/hub-data", () => ({
  invalidateHubSectionsCache: (...args: unknown[]) => invalidateHubSectionsCache(...args),
}));

vi.mock("@/lib/hub-state/overlays", () => ({
  savePersonalSectionEdits: (...args: unknown[]) => savePersonalSectionEdits(...args),
}));

import { handleSectionUpdate } from "@/lib/section-update-route";

const SECTION_ID = "sustained-themes";

function makeSection(): HomeTrendSection {
  return {
    id: SECTION_ID,
    title: "Sustained Themes",
    subtitle: "macro drivers",
    variant: "default",
    trends: [
      {
        title: "Edited title",
        description: "Edited description",
        source: "Source",
        imageUrl: "https://example.com/a.jpg",
        imageAlt: "alt",
        slug: "trend-a",
        cardId: "card-a",
      },
    ],
  };
}

function makePool(): CardPool {
  return {
    sectionMeta: {
      id: SECTION_ID,
      title: "Sustained Themes",
      subtitle: "macro drivers",
      variant: "default",
    },
    cards: [
      {
        title: "Original",
        description: "Original description",
        source: "Source",
        imageUrl: "https://example.com/a.jpg",
        imageAlt: "alt",
        slug: "trend-a",
        cardId: "card-a",
        status: "promoted",
        addedAt: "2026-01-01T00:00:00.000Z",
        refreshBatchId: "seed",
        refreshType: "seed",
      },
    ],
  };
}

function makeRequest(section: HomeTrendSection): NextRequest {
  return {
    json: async () => ({ sectionId: SECTION_ID, section }),
  } as unknown as NextRequest;
}

const OPTIONS = {
  cacheScope: "home" as const,
  validSectionIds: [SECTION_ID],
  expectedTrendCount: { min: 1, max: 18 },
};

describe("handleSectionUpdate — member personal edits", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getHubUserFromRequest.mockReturnValue({ id: "member-1", role: "member" });
  });

  it("auto-creates a card pool when none exists instead of returning 404", async () => {
    const pool = makePool();
    getCardPool.mockResolvedValue(null);
    migrateVersionToCardPool.mockResolvedValue(pool);

    const response = await handleSectionUpdate(makeRequest(makeSection()), OPTIONS);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ success: true, scope: "personal", sectionId: SECTION_ID });
    expect(migrateVersionToCardPool).toHaveBeenCalledWith(SECTION_ID, undefined);
    expect(savePersonalSectionEdits).toHaveBeenCalledTimes(1);
    expect(savePersonalSectionEdits.mock.calls[0][0]).toMatchObject({
      userId: "member-1",
      hub: "home",
      basePool: pool,
    });
  });

  it("reuses an existing pool without migrating", async () => {
    const pool = makePool();
    getCardPool.mockResolvedValue(pool);

    const response = await handleSectionUpdate(makeRequest(makeSection()), OPTIONS);
    expect(response.status).toBe(200);
    expect(migrateVersionToCardPool).not.toHaveBeenCalled();
    expect(savePersonalSectionEdits).toHaveBeenCalledTimes(1);
    expect(savePersonalSectionEdits.mock.calls[0][0].basePool).toBe(pool);
  });

  it("returns 404 only when the section has no saved content to migrate", async () => {
    getCardPool.mockResolvedValue(null);
    migrateVersionToCardPool.mockResolvedValue(null);

    const response = await handleSectionUpdate(makeRequest(makeSection()), OPTIONS);
    const body = await response.json();

    expect(response.status).toBe(404);
    expect(body.error).toBe("This section has no saved content to edit yet.");
    expect(savePersonalSectionEdits).not.toHaveBeenCalled();
  });
});

describe("handleSectionUpdate — admin shared reorder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getHubUserFromRequest.mockReturnValue({ id: "admin-1", role: "admin" });
    setSectionData.mockResolvedValue("v-reordered");
  });

  it("persists the edited trend order back into the shared card pool", async () => {
    const pool = makePool();
    pool.cards.push({
      ...pool.cards[0],
      title: "Original B",
      slug: "trend-b",
      cardId: "card-b",
      addedAt: "2026-01-02T00:00:00.000Z",
    });
    getCardPool.mockResolvedValue(pool);
    const section: HomeTrendSection = {
      ...makeSection(),
      trends: [
        {
          title: "Edited B",
          description: "Edited description B",
          source: "Source",
          imageUrl: "https://example.com/b.jpg",
          imageAlt: "alt",
          slug: "trend-b",
          cardId: "card-b",
        },
        makeSection().trends[0],
      ],
    };

    const response = await handleSectionUpdate(makeRequest(section), OPTIONS);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ success: true, scope: "main", version: "v-reordered" });
    const savedPool = setCardPool.mock.calls[0][1] as CardPool;
    expect(savedPool.cards.map((card) => card.cardId)).toEqual([
      "card-b",
      "card-a",
    ]);
    expect(savedPool.cards[0]).toMatchObject({
      cardId: "card-b",
      title: "Edited B",
      status: "promoted",
    });
  });

  it("removes a promoted card from the shared pool when an admin deletes it in edit mode", async () => {
    const pool = makePool();
    pool.cards.push({
      ...pool.cards[0],
      title: "Original B",
      slug: "trend-b",
      cardId: "card-b",
      addedAt: "2026-01-02T00:00:00.000Z",
    });
    // A pending (not-yet-promoted) card that the editor never surfaces and
    // must survive the save untouched.
    pool.cards.push({
      ...pool.cards[0],
      title: "Pending C",
      slug: "trend-c",
      cardId: "card-c",
      status: "pending",
      addedAt: "2026-01-03T00:00:00.000Z",
    });
    getCardPool.mockResolvedValue(pool);

    // Admin keeps only card-a (card-b removed in edit mode).
    const section: HomeTrendSection = {
      ...makeSection(),
      trends: [makeSection().trends[0]],
    };

    const response = await handleSectionUpdate(makeRequest(section), OPTIONS);
    expect(response.status).toBe(200);

    const savedPool = setCardPool.mock.calls[0][1] as CardPool;
    expect(savedPool.cards.map((card) => card.cardId)).toEqual([
      "card-a",
      "card-c",
    ]);
    expect(savedPool.cards.find((card) => card.cardId === "card-b")).toBeUndefined();
    expect(savedPool.cards.find((card) => card.cardId === "card-c")).toMatchObject({
      status: "pending",
    });
  });
});
