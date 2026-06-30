import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardPool, ManagedCard } from "@/types/home";

const mocks = vi.hoisted(() => ({
  getCardPool: vi.fn(),
  migrateVersionToCardPool: vi.fn(),
  setCardPool: vi.fn(),
  isIncrementalRefreshEnabled: vi.fn(),
  invalidateHubSectionsCache: vi.fn(),
  enqueueDeepDiveGeneration: vi.fn(),
  verifyCardPoolImagesForVisibility: vi.fn(),
  getHubUserFromRequest: vi.fn(),
  applyUserOverlaysToPool: vi.fn(),
  savePersonalCardAction: vi.fn(),
  unhidePersonalCard: vi.fn(),
  advanceIncomingWindow: vi.fn(),
  getIncomingWindow: vi.fn(),
}));

vi.mock("@/lib/data", () => ({
  getCardPool: mocks.getCardPool,
  migrateVersionToCardPool: mocks.migrateVersionToCardPool,
  setCardPool: mocks.setCardPool,
}));

vi.mock("@/lib/incremental-refresh", () => ({
  isIncrementalRefreshEnabled: mocks.isIncrementalRefreshEnabled,
}));

vi.mock("@/lib/hub-data", () => ({
  invalidateHubSectionsCache: mocks.invalidateHubSectionsCache,
}));

vi.mock("@/lib/deep-dive-background", () => ({
  enqueueDeepDiveGeneration: mocks.enqueueDeepDiveGeneration,
}));

vi.mock("@/lib/image-quality-visible-gate", () => ({
  verifyCardPoolImagesForVisibility: mocks.verifyCardPoolImagesForVisibility,
}));

vi.mock("@/lib/hub-state/auth", () => ({
  getHubUserFromRequest: mocks.getHubUserFromRequest,
}));

vi.mock("@/lib/hub-state/overlays", () => ({
  applyUserOverlaysToPool: mocks.applyUserOverlaysToPool,
  savePersonalCardAction: mocks.savePersonalCardAction,
  unhidePersonalCard: mocks.unhidePersonalCard,
}));

vi.mock("@/lib/hub-state/remix", () => ({
  advanceIncomingWindow: mocks.advanceIncomingWindow,
  getIncomingWindow: mocks.getIncomingWindow,
}));

import {
  handleCardActionPost,
  isPromoteImageQualityGateEnabled,
} from "@/lib/card-action-route";

const ORIGINAL_PROMOTE_GATE = process.env.IMAGE_QUALITY_PROMOTE_GATE_ENABLED;

function managedCard(overrides: Partial<ManagedCard> = {}): ManagedCard {
  return {
    title: "Refill System Gains Momentum",
    description: "A concise trend description.",
    source: "Demo Source",
    sourceUrl: "https://example.com/refill-system",
    imageUrl: "https://example.com/refill.jpg",
    imageAlt: "Refill packaging",
    slug: "refill-system-gains-momentum",
    cardId: "pending-card-1",
    status: "pending",
    addedAt: "2026-06-15T23:00:00Z",
    refreshBatchId: "batch-1",
    refreshType: "incremental",
    ...overrides,
  };
}

function cardPool(card: ManagedCard = managedCard()): CardPool {
  return {
    sectionMeta: {
      id: "colour-aesthetics",
      title: "Colour & Aesthetics",
      subtitle: "",
      variant: "default",
    },
    cards: [card],
    imageQualityCache: {},
  };
}

function promoteRequest(cardId = "pending-card-1"): Request {
  return new Request("http://localhost/api/home/card-action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sectionId: "colour-aesthetics",
      cardId,
      action: "promote",
    }),
  });
}

function expectSavedCardStatus(status: ManagedCard["status"]): void {
  const savedPool = mocks.setCardPool.mock.calls[0][1] as CardPool;
  expect(
    savedPool.cards.find((card) => card.cardId === "pending-card-1")?.status
  ).toBe(status);
}

describe("isPromoteImageQualityGateEnabled", () => {
  it("defaults to enabled and recognises explicit disabled values", () => {
    expect(isPromoteImageQualityGateEnabled({})).toBe(true);
    expect(
      isPromoteImageQualityGateEnabled({
        IMAGE_QUALITY_PROMOTE_GATE_ENABLED: "false",
      })
    ).toBe(false);
    expect(
      isPromoteImageQualityGateEnabled({
        IMAGE_QUALITY_PROMOTE_GATE_ENABLED: " OFF ",
      })
    ).toBe(false);
    expect(
      isPromoteImageQualityGateEnabled({
        IMAGE_QUALITY_PROMOTE_GATE_ENABLED: "true",
      })
    ).toBe(true);
  });
});

describe("handleCardActionPost promote image gate", () => {
  beforeEach(() => {
    delete process.env.IMAGE_QUALITY_PROMOTE_GATE_ENABLED;
    vi.clearAllMocks();

    const pool = cardPool();
    mocks.getCardPool.mockResolvedValue(pool);
    mocks.migrateVersionToCardPool.mockResolvedValue(null);
    mocks.setCardPool.mockResolvedValue(undefined);
    mocks.isIncrementalRefreshEnabled.mockReturnValue(true);
    mocks.getHubUserFromRequest.mockReturnValue({
      id: "admin-user",
      email: "admin@innate.test",
      name: "Innate Admin",
      role: "admin",
    });
    mocks.verifyCardPoolImagesForVisibility.mockResolvedValue({
      pool,
      cacheUpdates: {},
      decisions: [],
      changedCount: 0,
    });
    mocks.getIncomingWindow.mockReturnValue({
      incoming: [],
      canRemix: false,
      candidateCount: 0,
    });
  });

  afterEach(() => {
    if (ORIGINAL_PROMOTE_GATE === undefined) {
      delete process.env.IMAGE_QUALITY_PROMOTE_GATE_ENABLED;
    } else {
      process.env.IMAGE_QUALITY_PROMOTE_GATE_ENABLED = ORIGINAL_PROMOTE_GATE;
    }
  });

  it("runs the promote-time image gate by default", async () => {
    const response = await handleCardActionPost(promoteRequest(), {
      hub: "home",
      dashboardCategory: "home-overview",
    });

    expect(response.status).toBe(200);
    expect(mocks.verifyCardPoolImagesForVisibility).toHaveBeenCalledWith(
      expect.any(Object),
      {
        hub: "home",
        sectionId: "colour-aesthetics",
        onlyCardIds: ["pending-card-1"],
      }
    );
    expectSavedCardStatus("promoted");
  });

  it("skips the promote-time image gate when explicitly disabled", async () => {
    process.env.IMAGE_QUALITY_PROMOTE_GATE_ENABLED = "false";

    const response = await handleCardActionPost(promoteRequest(), {
      hub: "home",
      dashboardCategory: "home-overview",
    });

    expect(response.status).toBe(200);
    expect(mocks.verifyCardPoolImagesForVisibility).not.toHaveBeenCalled();
    expectSavedCardStatus("promoted");
    expect(mocks.enqueueDeepDiveGeneration).toHaveBeenCalledWith(
      "home",
      "refill-system-gains-momentum"
    );
  });
});
