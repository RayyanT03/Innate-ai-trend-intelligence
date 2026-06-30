import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CardPool, ManagedCard } from "@/types/home";

const mockGetCardPool = vi.fn();

vi.mock("@/lib/data", () => ({
  getCardPool: (...args: unknown[]) => mockGetCardPool(...args),
}));

import { getAutomatedPendingLimitSkipPayload } from "@/lib/pending-refresh-guard";

function card(index: number): ManagedCard {
  return {
    cardId: `pending-${index}`,
    status: "pending",
    addedAt: new Date(Date.UTC(2026, 4, index)).toISOString(),
    refreshBatchId: "batch",
    refreshType: "incremental",
    title: `Pending ${index}`,
    description: `Pending ${index}`,
    source: "Source",
    imageUrl: "https://example.com/image.jpg",
    imageAlt: `Pending ${index}`,
    slug: `pending-${index}`,
  };
}

function pool(count: number, queuedCount = 0): CardPool {
  return {
    sectionMeta: {
      id: "interior-lifestyle",
      title: "Interior Lifestyle",
      subtitle: "Home",
      variant: "default",
    },
    cards: [
      ...Array.from({ length: count }, (_, index) => card(index + 1)),
      ...Array.from({ length: queuedCount }, (_, index) => ({
        ...card(index + 1 + count),
        cardId: `queued-${index + 1}`,
        status: "queued" as const,
      })),
    ],
  };
}

describe("automated pending refresh guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not skip automated incremental refreshes when pending and queued are full", async () => {
    mockGetCardPool.mockResolvedValue(pool(3, 30));

    await expect(
      getAutomatedPendingLimitSkipPayload({
        sectionId: "interior-lifestyle",
        dashboardCategory: "home-overview",
        mode: "incremental",
        payload: { refreshTrigger: "scheduled" },
      })
    ).resolves.toBeNull();
    expect(mockGetCardPool).toHaveBeenCalledWith(
      "interior-lifestyle",
      "home-overview"
    );
  });

  it("does not skip automated incremental refreshes at the pending limit when queue has capacity", async () => {
    mockGetCardPool.mockResolvedValue(pool(3, 0));

    await expect(
      getAutomatedPendingLimitSkipPayload({
        sectionId: "interior-lifestyle",
        dashboardCategory: "home-overview",
        mode: "incremental",
        payload: { refreshTrigger: "scheduled" },
      })
    ).resolves.toBeNull();
  });

  it("does not skip manual incremental refreshes at the limit", async () => {
    mockGetCardPool.mockResolvedValue(pool(3));

    await expect(
      getAutomatedPendingLimitSkipPayload({
        sectionId: "fragrance",
        dashboardCategory: "beauty-overview",
        mode: "incremental",
        payload: { refreshTrigger: "manual" },
      })
    ).resolves.toBeNull();
  });

  it("does not skip full regeneration", async () => {
    mockGetCardPool.mockResolvedValue(pool(3));

    await expect(
      getAutomatedPendingLimitSkipPayload({
        sectionId: "sustained-themes",
        dashboardCategory: "home-overview",
        mode: "full",
        payload: { refreshTrigger: "scheduled" },
      })
    ).resolves.toBeNull();
    expect(mockGetCardPool).not.toHaveBeenCalled();
  });
});
