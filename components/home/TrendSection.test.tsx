import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import TrendSection from "./TrendSection";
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
    id: "colour-aesthetics",
    title: "Colour & Aesthetics",
    subtitle: "Home colour signals",
    variant: "default",
    trends: [
      {
        slug: "existing-trend",
        title: "Existing Trend",
        description: "Existing description",
        source: "Source One",
        imageUrl: "https://example.com/existing.jpg",
        imageAlt: "Existing alt",
      },
    ],
  };
}

function makePendingCard(overrides: Partial<ManagedCard> = {}): ManagedCard {
  const card: ManagedCard = {
    cardId: "card-1",
    slug: "new-trend",
    title: "New Accepted Trend",
    description: "Pending description",
    source: "Source Two",
    sourceUrl: "https://example.com/pending-primary",
    citationUrls: ["https://example.com/pending-support"],
    citationMetadata: [
      {
        url: "https://example.com/pending-primary",
        publishedAt: "2026-01-10T00:00:00.000Z",
        fetchedAt: "2026-05-18T00:00:00.000Z",
        fetchStatus: "resolved",
      },
      {
        url: "https://example.com/pending-support",
        publishedAt: "2026-02-12T00:00:00.000Z",
        fetchedAt: "2026-05-18T00:00:00.000Z",
        fetchStatus: "resolved",
      },
    ],
    imageUrl: "https://example.com/pending.jpg",
    imageAlt: "Pending alt",
    status: "pending",
    addedAt: "2026-04-14T00:00:00.000Z",
    refreshBatchId: "batch-1",
    refreshType: "incremental",
  };
  return { ...card, ...overrides };
}

function makePromotedCard(): ManagedCard {
  const trend = makeSection().trends[0];
  return {
    ...trend,
    cardId: "promoted-1",
    status: "promoted",
    addedAt: "2026-04-01T00:00:00.000Z",
    refreshBatchId: "seed",
    refreshType: "seed",
  };
}

describe("TrendSection", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps an accepted pending card visible without requiring a page refresh", async () => {
    const pendingCard = makePendingCard();
    const fetchMock = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ pool: { cards: [pendingCard] } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    render(<TrendSection section={makeSection()} />);

    await screen.findByText("New Accepted Trend");
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/home/card-action",
        expect.objectContaining({ method: "POST" })
      );
    });

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
      expect(screen.getByText("New Accepted Trend")).toBeInTheDocument();
    });
  });

  it("refreshes an existing promoted card image from the card-pool response", async () => {
    const updatedImage = "https://example.com/existing-uploaded.jpg";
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

    render(<TrendSection section={makeSection()} />);

    await waitFor(() => {
      expect(screen.getByAltText("Existing alt")).toHaveAttribute(
        "src",
        expect.stringContaining("existing-uploaded.jpg")
      );
    });
  });

  it("shows only the incoming refresh window from the card-pool response", async () => {
    const windowCard = makePendingCard({
      cardId: "window-card",
      slug: "window-trend",
      title: "Incoming Window Trend",
      addedAt: "2026-04-01T00:00:00.000Z",
    });
    const backlogCards = [1, 2, 3, 4].map((index) =>
      makePendingCard({
        cardId: `backlog-card-${index}`,
        slug: `backlog-trend-${index}`,
        title: `Backlog Trend ${index}`,
        addedAt: `2026-04-1${index}T00:00:00.000Z`,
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

    render(<TrendSection section={makeSection()} />);

    expect(await screen.findByText("Incoming Window Trend")).toBeInTheDocument();
    for (const card of backlogCards) {
      expect(screen.queryByText(card.title)).not.toBeInTheDocument();
    }
  });

  it("ignores a stale card-pool response that resolves after accepting a card", async () => {
    const pendingCard = makePendingCard();
    let poolCallCount = 0;
    let resolveStalePool:
      | ((response: Response) => void)
      | undefined;
    const fetchMock = vi.spyOn(global, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      if (url.includes("/api/home/card-pool")) {
        poolCallCount += 1;
        if (poolCallCount === 1) {
          return Promise.resolve(
            new Response(JSON.stringify({ pool: { cards: [pendingCard] } }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            })
          );
        }
        return new Promise<Response>((resolve) => {
          resolveStalePool = resolve;
        });
      }
      if (url.includes("/api/home/card-action")) {
        return Promise.resolve(
          new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
        );
      }
      throw new Error(`Unexpected fetch: ${url} ${JSON.stringify(init)}`);
    });

    render(<TrendSection section={makeSection()} />);

    await screen.findByText("New Accepted Trend");
    fireEvent(window, new Event("pageshow"));
    await waitFor(() => expect(poolCallCount).toBe(2));
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/home/card-action",
        expect.objectContaining({ method: "POST" })
      );
      expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    });

    resolveStalePool?.(
      new Response(JSON.stringify({ pool: { cards: [pendingCard] } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
      expect(screen.getByText("New Accepted Trend")).toBeInTheDocument();
    });
  });

  it("removes a promoted card from the visible grid after hiding it from card history", async () => {
    const promotedCard = makePromotedCard();
    const hiddenCard = { ...promotedCard, status: "hidden" as const };
    const fetchMock = vi.spyOn(global, "fetch").mockImplementation((input, init) => {
      const url = String(input);
      if (url.includes("/api/home/card-pool")) {
        return Promise.resolve(
          new Response(JSON.stringify({ pool: { cards: [promotedCard] } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
        );
      }
      if (url.includes("/api/home/card-action")) {
        return Promise.resolve(
          new Response(JSON.stringify({ success: true, pool: { cards: [hiddenCard] } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
        );
      }
      throw new Error(`Unexpected fetch: ${url} ${JSON.stringify(init)}`);
    });

    render(<TrendSection section={makeSection()} />);

    await screen.findByText("Existing Trend");
    fireEvent.click(screen.getByRole("button", { name: /view hidden cards/i }));
    await screen.findByText("Card History");
    fireEvent.click(screen.getByTitle("Hide"));
    fireEvent.click(screen.getByRole("button", { name: "close" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/home/card-action",
        expect.objectContaining({ method: "POST" })
      );
      expect(screen.queryByText("Existing Trend")).not.toBeInTheDocument();
    });
  });

  it("shows pending card citations and source dates in edit mode while keeping review actions", async () => {
    const pendingCard = makePendingCard();
    const fetchMock = vi
      .spyOn(global, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ pool: { cards: [pendingCard] } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );
    const onSave = vi.fn();
    const onEdit = vi.fn();

    render(
      <TrendSection
        section={makeSection()}
        isEditing
        onEdit={onEdit}
        onSave={onSave}
      />
    );

    await screen.findByText("New Accepted Trend");
    expect(screen.getByText("Citations (2)")).toBeInTheDocument();
    expect(screen.getByText("Published Jan 2026")).toBeInTheDocument();
    expect(screen.getByText("Published Feb 2026")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /pending-primary/i })
    ).toHaveAttribute("href", "https://example.com/pending-primary");
    expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/home/card-pool?sectionId=colour-aesthetics"
    );
  });

  it("does not expose refresh, edit, history, or review actions in read-only mode", async () => {
    const fetchMock = vi.spyOn(global, "fetch").mockImplementation(async () =>
      new Response(JSON.stringify({ pool: { cards: [makePendingCard()] } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(<TrendSection section={makeSection()} readOnly />);

    await screen.findByText("Existing Trend");
    expect(screen.queryByTitle("Regenerate this section")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /edit cards/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /view hidden cards/i })).not.toBeInTheDocument();
    expect(screen.queryByText("New Cards — Review & Accept")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows refresh and hidden-card controls for members while keeping prompt controls admin-only", async () => {
    const fetchMock = vi.spyOn(global, "fetch").mockImplementation(async () =>
      new Response(JSON.stringify({ pool: { cards: [makePendingCard()] } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(
      <TrendSection
        section={makeSection()}
        canUseGlobalControls={false}
        canManageCardPoolControls
        onEdit={() => undefined}
        onSave={async () => undefined}
        onHistorical={() => undefined}
        onRegenerate={() => undefined}
      />
    );

    await screen.findByText("Existing Trend");
    expect(screen.getByTitle("Regenerate this section")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /edit cards/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /view hidden cards/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /edit prompt/i })).not.toBeInTheDocument();
    expect(await screen.findByText("New Cards — Review & Accept")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("Regenerate this section"));
    expect(screen.getByText("Refresh Intelligence")).toBeInTheDocument();
    expect(screen.getByText("Incremental")).toBeInTheDocument();
    expect(screen.queryByText("Full (all 6)")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    fireEvent.click(screen.getByRole("button", { name: /view hidden cards/i }));
    expect(await screen.findByText("Card History")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/home/card-pool?sectionId=colour-aesthetics"
    );
  });
});
