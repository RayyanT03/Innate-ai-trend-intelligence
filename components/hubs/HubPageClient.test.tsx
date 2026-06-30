import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HubPageClient, { type HubSectionProps } from "./HubPageClient";
import type { HomeData, HomeTrendSection } from "@/types/home";

function makeSection(id = "sustained", title = "Sustained Trends"): HomeTrendSection {
  return {
    id,
    title,
    subtitle: "Subtitle",
    variant: "default",
    trends: [
      {
        slug: `${id}-trend-1`,
        title: "Trend One",
        description: "Description",
        source: "Vogue Living",
        imageUrl: "https://example.com/image.jpg",
        imageAlt: "Alt",
      },
      {
        slug: `${id}-trend-2`,
        title: "Trend Two",
        description: "Description",
        source: "Elle Decoration",
        imageUrl: "https://example.com/image-2.jpg",
        imageAlt: "Alt",
      },
      {
        slug: `${id}-trend-3`,
        title: "Trend Three",
        description: "Description",
        source: "Living Etc",
        imageUrl: "https://example.com/image-3.jpg",
        imageAlt: "Alt",
      },
      {
        slug: `${id}-trend-4`,
        title: "Trend Four",
        description: "Description",
        source: "House & Garden",
        imageUrl: "https://example.com/image-4.jpg",
        imageAlt: "Alt",
      },
      {
        slug: `${id}-trend-5`,
        title: "Trend Five",
        description: "Description",
        source: "Architectural Digest",
        imageUrl: "https://example.com/image-5.jpg",
        imageAlt: "Alt",
      },
      {
        slug: `${id}-trend-6`,
        title: "Trend Six",
        description: "Description",
        source: "Mintel",
        imageUrl: "https://example.com/image-6.jpg",
        imageAlt: "Alt",
      },
    ],
  };
}

function TestSection({
  section,
  readOnly,
  onRegenerate,
}: HubSectionProps) {
  return (
    <section>
      <h2>{section.title}</h2>
      {readOnly && <p>Read-only section</p>}
      <button
        onClick={() =>
          onRegenerate?.({ promptOverride: "custom-instructions" })
        }
      >
        Regenerate
      </button>
    </section>
  );
}

function SaveTestSection({
  section,
  onSave,
}: HubSectionProps) {
  return (
    <section>
      <h2>{section.title}</h2>
      <button onClick={() => onSave?.(section)}>Save</button>
    </section>
  );
}

function MemberGateTestSection({
  section,
  canUseGlobalControls,
  canManageCardPoolControls,
  onRegenerate,
  onHistorical,
  onSave,
  onVersionSwitch,
}: HubSectionProps) {
  return (
    <section>
      <h2>{section.title}</h2>
      <p>{canUseGlobalControls ? "Global controls enabled" : "Global controls disabled"}</p>
      <p>{canManageCardPoolControls ? "Card pool controls enabled" : "Card pool controls disabled"}</p>
      <button onClick={() => onRegenerate?.({ promptOverride: "member-global" })}>
        Regenerate
      </button>
      <button onClick={() => onHistorical?.()}>History</button>
      <button onClick={() => onVersionSwitch?.("v2")}>Switch Version</button>
      <button onClick={() => onSave?.(section)}>Save Personal Edit</button>
    </section>
  );
}

function SourceGroupTestSection({
  section,
  onRegenerate,
}: HubSectionProps) {
  return (
    <section>
      <h2>{section.title}</h2>
      <button
        onClick={() =>
          onRegenerate?.({
            promptOverride: "source-group-test",
            sourceGroups: ["trade-shows"],
          })
        }
      >
        Regenerate With Source Groups
      </button>
    </section>
  );
}

describe("HubPageClient", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders sections from initial data", () => {
    const data: HomeData = [makeSection("sustained", "Sustained Trends")];
    render(
      <HubPageClient
        initialSections={data}
        apiBasePath="/api/home"
        SectionComponent={TestSection}
      />
    );

    expect(screen.getByText("Sustained Trends")).toBeInTheDocument();
  });

  it("passes readOnly through and withholds write callbacks", () => {
    const fetchMock = vi.spyOn(global, "fetch");
    render(
      <HubPageClient
        initialSections={[makeSection("sustained", "Sustained Trends")]}
        apiBasePath="/api/home"
        SectionComponent={TestSection}
        readOnly
      />
    );

    expect(screen.getByText("Read-only section")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("withholds global callbacks while preserving signed-in personal saves", async () => {
    const fetchMock = vi
      .spyOn(global, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ success: true, version: "personal" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    render(
      <HubPageClient
        initialSections={[makeSection("sustained", "Sustained Trends")]}
        apiBasePath="/api/home"
        SectionComponent={MemberGateTestSection}
        canUseGlobalControls={false}
      />
    );

    expect(screen.getByText("Global controls disabled")).toBeInTheDocument();
    expect(screen.getByText("Card pool controls disabled")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    fireEvent.click(screen.getByRole("button", { name: "Switch Version" }));
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Save Personal Edit" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/home/update-section",
        expect.objectContaining({ method: "POST" })
      )
    );
  });

  it("passes member card-pool permission without enabling global callbacks", async () => {
    const fetchMock = vi.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ success: true, version: "personal" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    render(
      <HubPageClient
        initialSections={[makeSection("sustained", "Sustained Trends")]}
        apiBasePath="/api/home"
        SectionComponent={MemberGateTestSection}
        canUseGlobalControls={false}
        canManageCardPoolControls
      />
    );

    expect(screen.getByText("Global controls disabled")).toBeInTheDocument();
    expect(screen.getByText("Card pool controls enabled")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    fireEvent.click(screen.getByRole("button", { name: "Switch Version" }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("calls the correct regenerate endpoint and updates section state", async () => {
    const initial = makeSection("sustained", "Before");
    const regenerated = makeSection("sustained", "After");

    const fetchMock = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: regenerated }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    render(
      <HubPageClient
        initialSections={[initial]}
        apiBasePath="/api/home"
        SectionComponent={TestSection}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/home/generate-section",
        expect.objectContaining({ method: "POST" })
      )
    );

    const body = JSON.parse(
      (fetchMock.mock.calls[0]?.[1] as RequestInit).body as string
    );
    expect(body).toMatchObject({
      sectionId: "sustained",
      promptOverride: "custom-instructions",
    });

    await waitFor(() => {
      expect(screen.getByText("After")).toBeInTheDocument();
    });
  });

  it("sends expectedVersion during save to enforce concurrency", async () => {
    const section = { ...makeSection("sustained", "Original"), activeVersion: "v3" };

    const fetchMock = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, version: "v4" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    render(
      <HubPageClient
        initialSections={[section]}
        apiBasePath="/api/home"
        SectionComponent={SaveTestSection}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/home/update-section",
        expect.objectContaining({ method: "POST" })
      )
    );

    const body = JSON.parse(
      (fetchMock.mock.calls[0]?.[1] as RequestInit).body as string
    );
    expect(body.expectedVersion).toBe("v3");
  });

  it("passes sourceGroups when section regeneration options include a custom source profile", async () => {
    const initial = makeSection("emerging", "Emerging");
    const regenerated = makeSection("emerging", "Regenerated");

    const fetchMock = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: regenerated }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    render(
      <HubPageClient
        initialSections={[initial]}
        apiBasePath="/api/home"
        SectionComponent={SourceGroupTestSection}
      />
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Regenerate With Source Groups" })
    );

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/home/generate-section",
        expect.objectContaining({ method: "POST" })
      )
    );

    const body = JSON.parse(
      (fetchMock.mock.calls[0]?.[1] as RequestInit).body as string
    );
    expect(body).toMatchObject({
      sectionId: "emerging",
      promptOverride: "source-group-test",
      sourceGroups: ["trade-shows"],
    });
  });

  it("treats background regeneration as pending and reloads when the job finishes", async () => {
    const reload = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        ...window.location,
        reload,
      },
    });

    const fetchMock = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            status: "pending",
            message: "Regeneration is running in the background.",
          }),
          {
            status: 202,
            headers: { "Content-Type": "application/json" },
          }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            generationState: {
              status: "ready",
              updatedAtUtc: "2026-04-14T00:00:00.000Z",
            },
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }
        )
      );

    render(
      <HubPageClient
        initialSections={[makeSection("sustained", "Before")]}
        apiBasePath="/api/home"
        SectionComponent={TestSection}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/home/generate-section",
        expect.objectContaining({ method: "POST" })
      )
    );

    const body = JSON.parse(
      (fetchMock.mock.calls[0]?.[1] as RequestInit).body as string
    );
    expect(body).toMatchObject({
      sectionId: "sustained",
      promptOverride: "custom-instructions",
      background: true,
    });

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/home/section-generation-status?sectionId=sustained",
        expect.objectContaining({ cache: "no-store" })
      )
    );

    await waitFor(() => {
      expect(reload).toHaveBeenCalled();
    });
  });
});
