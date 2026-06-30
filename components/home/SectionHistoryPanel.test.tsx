import { render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent } from "@testing-library/react";
import SectionHistoryPanel from "./SectionHistoryPanel";
import type { VersionInfo } from "@/lib/data";

vi.mock("@/components/shared/MaterialIcon", () => ({
  default: (props: { name: string }) => (
    <span data-testid={`icon-${props.name}`}>{props.name}</span>
  ),
}));

const mockVersions: VersionInfo[] = [
  {
    version: "v1",
    generatedAt: "2025-06-15T10:30:00Z",
    model: "gpt-4o",
    promptHash: "abc123",
  },
  {
    version: "v2",
    generatedAt: "2025-06-16T14:00:00Z",
    model: "claude-sonnet",
    promptHash: "def456",
  },
];

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("SectionHistoryPanel", () => {
  it("returns null when isOpen is false", () => {
    const { container } = render(
      <SectionHistoryPanel
        sectionId="section-1"
        isOpen={false}
        onVersionSwitch={vi.fn()}
      />
    );

    expect(container.innerHTML).toBe("");
  });

  it("shows loading state while fetching", () => {
    // Fetch that never resolves
    global.fetch = vi.fn(
      () => new Promise<Response>(() => {})
    );

    render(
      <SectionHistoryPanel
        sectionId="section-1"
        isOpen={true}
        onVersionSwitch={vi.fn()}
      />
    );

    expect(screen.getByText("Loading versions...")).toBeInTheDocument();
  });

  it('shows "No previous versions" when versions list is empty', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ versions: [], active: "seed" }),
    });

    render(
      <SectionHistoryPanel
        sectionId="section-1"
        isOpen={true}
        onVersionSwitch={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(
        screen.getByText(
          /No previous versions\. Regenerate this section to create version history\./
        )
      ).toBeInTheDocument();
    });
  });

  it("renders version list with timestamps and model info", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ versions: mockVersions, active: "seed" }),
    });

    render(
      <SectionHistoryPanel
        sectionId="section-1"
        isOpen={true}
        onVersionSwitch={vi.fn()}
      />
    );

    await waitFor(() => {
      // Version labels (uppercased in the component)
      expect(screen.getByText("V1")).toBeInTheDocument();
      expect(screen.getByText("V2")).toBeInTheDocument();
    });

    // Model names
    expect(screen.getByText("gpt-4o")).toBeInTheDocument();
    expect(screen.getByText("claude-sonnet")).toBeInTheDocument();

    // Timestamps rendered via toLocaleString
    expect(
      screen.getByText(new Date("2025-06-15T10:30:00Z").toLocaleString())
    ).toBeInTheDocument();
    expect(
      screen.getByText(new Date("2025-06-16T14:00:00Z").toLocaleString())
    ).toBeInTheDocument();
  });

  it("active version has checked radio icon", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ versions: mockVersions, active: "v2" }),
    });

    render(
      <SectionHistoryPanel
        sectionId="section-1"
        isOpen={true}
        onVersionSwitch={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("V2")).toBeInTheDocument();
    });

    // The active version (v2) should have a checked radio icon
    const checkedIcons = screen.getAllByTestId("icon-radio_button_checked");
    expect(checkedIcons).toHaveLength(1);

    // Seed and v1 should have unchecked radio icons
    const uncheckedIcons = screen.getAllByTestId("icon-radio_button_unchecked");
    expect(uncheckedIcons).toHaveLength(2);
  });

  it("clicking a version calls onVersionSwitch", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ versions: mockVersions, active: "seed" }),
    });

    const onVersionSwitch = vi.fn();

    render(
      <SectionHistoryPanel
        sectionId="section-1"
        isOpen={true}
        onVersionSwitch={onVersionSwitch}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("V1")).toBeInTheDocument();
    });

    // Click the v1 version button
    const v1Button = screen.getByText("V1").closest("button")!;
    fireEvent.click(v1Button);

    expect(onVersionSwitch).toHaveBeenCalledWith("v1");
  });

  it("shows error message on fetch failure", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("Network error"));

    render(
      <SectionHistoryPanel
        sectionId="section-1"
        isOpen={true}
        onVersionSwitch={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(
        screen.getByText(
          "Failed to load version history. Please try again."
        )
      ).toBeInTheDocument();
    });
  });
});
