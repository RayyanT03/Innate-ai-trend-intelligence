import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import BeautyTrendSection from "./BeautyTrendSection";
import type { HomeTrendSection, ManagedCard } from "@/types/home";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

function makeSection(): HomeTrendSection {
  return {
    id: "fragrance",
    title: "Fragrance",
    subtitle: "Beauty fragrance signals",
    variant: "default",
    trends: [
      {
        slug: "existing-beauty-trend",
        title: "Existing Beauty Trend",
        description: "Existing beauty description",
        source: "Source One",
        imageUrl: "https://example.com/existing-beauty.jpg",
        imageAlt: "Existing beauty alt",
      },
    ],
  };
}

function makePendingCard(overrides: Partial<ManagedCard> = {}): ManagedCard {
  const card: ManagedCard = {
    cardId: "beauty-card-1",
    slug: "new-beauty-trend",
    title: "New Beauty Pending Trend",
    description: "Pending beauty description",
    source: "Source Two",
    sourceUrl: "https://example.com/beauty-primary",
    citationUrls: ["https://example.com/beauty-support"],
    citationMetadata: [
      {
        url: "https://example.com/beauty-primary",
        publishedAt: "2026-05-01T00:00:00.000Z",
        fetchedAt: "2026-05-18T00:00:00.000Z",
        fetchStatus: "resolved",
      },
      {
        url: "https://example.com/beauty-support",
        publishedAt: "2026-05-12T00:00:00.000Z",
        fetchedAt: "2026-05-18T00:00:00.000Z",
        fetchStatus: "resolved",
      },
    ],
    imageUrl: "https://example.com/pending-beauty.jpg",
    imageAlt: "Pending beauty alt",
    status: "pending",
    addedAt: "2026-05-18T00:00:00.000Z",
    refreshBatchId: "batch-1",
    refreshType: "incremental",
  };
  return { ...card, ...overrides };
}

function makePromotedCard(): ManagedCard {
  const trend = makeSection().trends[0];
  return {
    ...trend,
    cardId: "beauty-promoted-1",
    status: "promoted",
    addedAt: "2026-04-01T00:00:00.000Z",
    refreshBatchId: "seed",
    refreshType: "seed",
  };
}

describe("BeautyTrendSection", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("refreshes an existing promoted beauty card image from the card-pool response", async () => {
    const updatedImage = "https://example.com/existing-beauty-uploaded.jpg";
    vi.spyOn(global, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          pool: {
            cards: [
              {
                ...makePromotedCard(),
                imageUrl: updatedImage,
                alternativeImages: [
                  { imageUrl: updatedImage, provider: "manual-upload" },
                ],
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(<BeautyTrendSection section={makeSection()} />);

    await waitFor(() => {
      expect(screen.getByAltText("Existing beauty alt")).toHaveAttribute(
        "src",
        expect.stringContaining("existing-beauty-uploaded.jpg")
      );
    });
  });

  it("shows pending card citations and source dates in edit mode", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ pool: { cards: [makePendingCard()] } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(
      <BeautyTrendSection
        section={makeSection()}
        isEditing
        onEdit={() => undefined}
        onSave={async () => undefined}
      />
    );

    await screen.findByText("New Beauty Pending Trend");
    expect(screen.getByText("Citations (2)")).toBeInTheDocument();
    expect(screen.getAllByText("Published May 2026")).toHaveLength(2);
    expect(
      screen.getByRole("link", { name: /beauty-primary/i })
    ).toHaveAttribute("href", "https://example.com/beauty-primary");
    expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
  });

  it("shows only the incoming refresh window from the card-pool response", async () => {
    const windowCard = makePendingCard({
      cardId: "beauty-window-card",
      slug: "beauty-window-trend",
      title: "Beauty Incoming Window Trend",
      addedAt: "2026-05-01T00:00:00.000Z",
    });
    const backlogCards = [1, 2, 3, 4].map((index) =>
      makePendingCard({
        cardId: `beauty-backlog-card-${index}`,
        slug: `beauty-backlog-trend-${index}`,
        title: `Beauty Backlog Trend ${index}`,
        addedAt: `2026-05-1${index}T00:00:00.000Z`,
      })
    );
    vi.spyOn(global, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          pool: { cards: [windowCard, ...backlogCards] },
          incoming: [windowCard],
          canRemix: true,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(<BeautyTrendSection section={makeSection()} />);

    expect(await screen.findByText("Beauty Incoming Window Trend")).toBeInTheDocument();
    for (const card of backlogCards) {
      expect(screen.queryByText(card.title)).not.toBeInTheDocument();
    }
  });

  it("shows refresh and hidden-card controls for members while keeping prompt controls admin-only", async () => {
    const fetchMock = vi.spyOn(global, "fetch").mockImplementation(async () =>
      new Response(JSON.stringify({ pool: { cards: [makePendingCard()] } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(
      <BeautyTrendSection
        section={makeSection()}
        canUseGlobalControls={false}
        canManageCardPoolControls
        onEdit={() => undefined}
        onSave={async () => undefined}
        onHistorical={() => undefined}
        onRegenerate={() => undefined}
      />
    );

    await screen.findByText("Existing Beauty Trend");
    expect(screen.getByTitle("Regenerate this section")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /edit cards/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /view hidden cards/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /edit prompt/i })).not.toBeInTheDocument();
    expect(await screen.findByText("New Cards — Review & Accept")).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("Regenerate this section"));
    expect(screen.getByText("Refresh Intelligence")).toBeInTheDocument();
    expect(screen.getByText("Incremental")).toBeInTheDocument();
    expect(screen.queryByText("Full (all 6)")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    fireEvent.click(screen.getByRole("button", { name: /view hidden cards/i }));
    expect(await screen.findByText("Card History")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/beauty/card-pool?sectionId=fragrance"
    );
  });
});
