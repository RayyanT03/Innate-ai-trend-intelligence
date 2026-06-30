import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import IntelligentThemesSection from "./IntelligentThemesSection";
import type { HomeTrendSection, ManagedCard } from "@/types/home";
import type { SectionRegenerationOptions } from "@/types/regeneration";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

function makeThemeSection(
  id: "sustained-themes" | "emerging-themes",
  title: string,
  slug: string
): HomeTrendSection {
  return {
    id,
    title,
    subtitle: "Theme subtitle",
    variant: "default",
    trends: [
      {
        slug,
        title: `${title} Existing`,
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
    cardId: "theme-card-1",
    slug: "new-theme-trend",
    title: "New Accepted Theme",
    description: "Pending theme description",
    source: "Source Two",
    sourceUrl: "https://example.com/theme-primary",
    citationUrls: ["https://example.com/theme-support"],
    citationMetadata: [
      {
        url: "https://example.com/theme-primary",
        publishedAt: "2026-03-08T00:00:00.000Z",
        fetchedAt: "2026-05-18T00:00:00.000Z",
        fetchStatus: "resolved",
      },
      {
        url: "https://example.com/theme-support",
        publishedAt: "2026-04-09T00:00:00.000Z",
        fetchedAt: "2026-05-18T00:00:00.000Z",
        fetchStatus: "resolved",
      },
    ],
    imageUrl: "https://example.com/pending-theme.jpg",
    imageAlt: "Pending theme alt",
    status: "pending",
    addedAt: "2026-04-14T00:00:00.000Z",
    refreshBatchId: "batch-1",
    refreshType: "incremental",
  };
  return { ...card, ...overrides };
}

function makePromotedThemeCard(): ManagedCard {
  return {
    cardId: "sustained-promoted-card",
    slug: "sustained-existing",
    title: "Sustained Existing",
    description: "Existing description",
    source: "Source One",
    imageUrl: "https://example.com/existing.jpg",
    imageAlt: "Existing alt",
    status: "promoted",
    addedAt: "2026-04-01T00:00:00.000Z",
    refreshBatchId: "seed",
    refreshType: "seed",
  };
}

function RegeneratePanelStub(_: {
  sectionId: string;
  sectionDescription: string;
  onGenerate: (options: SectionRegenerationOptions) => void;
  onCancel: () => void;
}) {
  return <div>Regenerate Panel</div>;
}

function HistoryPanelStub(_: {
  sectionId: string;
  isOpen: boolean;
  onVersionSwitch: (version: string) => void;
}) {
  return <div>History Panel</div>;
}

describe("IntelligentThemesSection", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps an accepted pending theme visible without requiring a page refresh", async () => {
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
        new Response(
          JSON.stringify({ pool: { cards: [] } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    render(
      <IntelligentThemesSection
        sustainedSection={makeThemeSection("sustained-themes", "Sustained", "sustained-existing")}
        emergingSection={makeThemeSection("emerging-themes", "Emerging", "emerging-existing")}
        apiBasePath="/api/beauty"
        deepDiveCategory="beauty"
        RegeneratePanelComponent={RegeneratePanelStub}
        HistoryPanelComponent={HistoryPanelStub}
      />
    );

    await screen.findByText("New Accepted Theme");
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/beauty/card-action",
        expect.objectContaining({ method: "POST" })
      );
    });

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
      expect(screen.getByText("New Accepted Theme")).toBeInTheDocument();
    });
  });

  it("refreshes an existing promoted theme image from the card-pool response", async () => {
    const updatedImage = "https://example.com/sustained-uploaded.jpg";
    vi.spyOn(global, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/home/card-pool?sectionId=sustained-themes")) {
        return new Response(
          JSON.stringify({
            pool: {
              cards: [
                {
                  ...makePromotedThemeCard(),
                  imageUrl: updatedImage,
                  alternativeImages: [
                    { imageUrl: updatedImage, provider: "manual-upload" },
                  ],
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/home/card-pool?sectionId=emerging-themes")) {
        return new Response(JSON.stringify({ pool: { cards: [] } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    render(
      <IntelligentThemesSection
        sustainedSection={makeThemeSection("sustained-themes", "Sustained", "sustained-existing")}
        emergingSection={makeThemeSection("emerging-themes", "Emerging", "emerging-existing")}
        apiBasePath="/api/home"
        deepDiveCategory="home"
        RegeneratePanelComponent={RegeneratePanelStub}
        HistoryPanelComponent={HistoryPanelStub}
      />
    );

    await waitFor(() => {
      expect(screen.getByAltText("Existing alt")).toHaveAttribute(
        "src",
        expect.stringContaining("sustained-uploaded.jpg")
      );
    });
  });

  it("sends card-history actions to the selected theme subsection", async () => {
    const promotedCard = makePromotedThemeCard();
    let actionBody: Record<string, unknown> | null = null;
    let sustainedPoolCalls = 0;
    vi.spyOn(global, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/api/home/card-pool?sectionId=sustained-themes")) {
        sustainedPoolCalls += 1;
        return new Response(
          JSON.stringify({
            pool: { cards: sustainedPoolCalls > 1 ? [promotedCard] : [] },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/home/card-pool?sectionId=emerging-themes")) {
        return new Response(JSON.stringify({ pool: { cards: [] } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/home/card-action")) {
        actionBody = JSON.parse(String(init?.body || "{}"));
        return new Response(
          JSON.stringify({
            success: true,
            pool: { cards: [{ ...promotedCard, status: "hidden" }] },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      throw new Error(`Unexpected fetch: ${url} ${JSON.stringify(init)}`);
    });

    render(
      <IntelligentThemesSection
        sustainedSection={makeThemeSection("sustained-themes", "Sustained", "sustained-existing")}
        emergingSection={makeThemeSection("emerging-themes", "Emerging", "emerging-existing")}
        apiBasePath="/api/home"
        deepDiveCategory="home"
        RegeneratePanelComponent={RegeneratePanelStub}
        HistoryPanelComponent={HistoryPanelStub}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /view hidden cards/i }));
    fireEvent.click(screen.getByRole("button", { name: "Sustained Themes" }));
    await screen.findByText("Card History");
    fireEvent.click(screen.getByTitle("Hide"));

    await waitFor(() => {
      expect(actionBody).toMatchObject({
        sectionId: "sustained-themes",
        cardId: "sustained-promoted-card",
        action: "hide",
      });
    });
  });

  it("shows pending theme citations only for the subsection in edit mode", async () => {
    const pendingCard = makePendingCard();
    vi.spyOn(global, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/home/card-pool?sectionId=sustained-themes")) {
        return new Response(JSON.stringify({ pool: { cards: [pendingCard] } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/home/card-pool?sectionId=emerging-themes")) {
        return new Response(JSON.stringify({ pool: { cards: [] } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    render(
      <IntelligentThemesSection
        sustainedSection={makeThemeSection("sustained-themes", "Sustained", "sustained-existing")}
        emergingSection={makeThemeSection("emerging-themes", "Emerging", "emerging-existing")}
        apiBasePath="/api/home"
        deepDiveCategory="home"
        RegeneratePanelComponent={RegeneratePanelStub}
        HistoryPanelComponent={HistoryPanelStub}
      />
    );

    await screen.findByText("New Accepted Theme");
    expect(screen.queryByText("Citations (2)")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /edit cards/i }));
    fireEvent.click(screen.getByRole("button", { name: "Sustained Themes" }));

    expect(await screen.findByText("Citations (2)")).toBeInTheDocument();
    expect(screen.getByText("Published Mar 2026")).toBeInTheDocument();
    expect(screen.getByText("Published Apr 2026")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Accept" }).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Hide" })).toBeInTheDocument();
  });

  it("keeps theme admin and pending-card review controls hidden in read-only mode", async () => {
    const fetchMock = vi.spyOn(global, "fetch").mockImplementation(async () =>
      new Response(JSON.stringify({ pool: { cards: [makePendingCard()] } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(
      <IntelligentThemesSection
        sustainedSection={makeThemeSection("sustained-themes", "Sustained", "sustained-existing")}
        emergingSection={makeThemeSection("emerging-themes", "Emerging", "emerging-existing")}
        apiBasePath="/api/home"
        deepDiveCategory="home"
        RegeneratePanelComponent={RegeneratePanelStub}
        HistoryPanelComponent={HistoryPanelStub}
        readOnly
      />
    );

    expect(screen.getByText("Intelligent Themes")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /refresh/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /edit cards/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /view hidden cards/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Review & Accept/i)).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("gives members a Remix (rotate) control instead of generation, and keeps prompt/generate admin-only", async () => {
    const fetchMock = vi.spyOn(global, "fetch").mockImplementation(async () =>
      new Response(
        JSON.stringify({
          pool: { cards: [makePendingCard()] },
          incoming: [makePendingCard()],
          canRemix: true,
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      )
    );

    render(
      <IntelligentThemesSection
        sustainedSection={makeThemeSection("sustained-themes", "Sustained", "sustained-existing")}
        emergingSection={makeThemeSection("emerging-themes", "Emerging", "emerging-existing")}
        apiBasePath="/api/home"
        deepDiveCategory="home"
        RegeneratePanelComponent={RegeneratePanelStub}
        HistoryPanelComponent={HistoryPanelStub}
        canUseGlobalControls={false}
        canManageCardPoolControls
      />
    );

    // Members get Remix + Edit Cards + Hidden Cards, but not the admin-only
    // Generate or Edit Prompt controls.
    expect(await screen.findByRole("button", { name: /remix/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /edit cards/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /view hidden cards/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /edit prompt/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /generate/i })).not.toBeInTheDocument();
    expect((await screen.findAllByText(/Review & Accept/i)).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "Accept" }).length).toBeGreaterThan(0);

    // Remix rotates via the card-action endpoint — no LLM generation modal.
    fireEvent.click(screen.getByRole("button", { name: /remix/i }));
    fireEvent.click(screen.getByRole("button", { name: "Sustained Themes" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/home/card-action",
        expect.objectContaining({
          method: "POST",
          body: expect.stringContaining('"action":"remix"'),
        })
      );
    });
    expect(screen.queryByText("Refresh Intelligence")).not.toBeInTheDocument();

    // No generate-themes (LLM) request is ever made by the user-facing control.
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/home/generate-themes",
      expect.anything()
    );

    fireEvent.click(screen.getByRole("button", { name: /view hidden cards/i }));
    fireEvent.click(screen.getByRole("button", { name: "Sustained Themes" }));
    expect(await screen.findByText("Card History")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/home/card-pool?sectionId=sustained-themes"
    );
  });
});
