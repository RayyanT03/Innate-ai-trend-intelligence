import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import EditableTrendSection from "./EditableTrendSection";
import type { HomeTrendSection, HomeTrend } from "@/types/home";

vi.mock("./TrendEditCard", () => ({
  default: (props: {
    trend: HomeTrend;
    onChange: (updated: HomeTrend) => void;
    onRemove?: () => void;
  }) => (
    <div
      data-testid="trend-edit-card"
      data-card-id={props.trend.cardId || props.trend.slug}
      data-image-url={props.trend.imageUrl}
    >
      {props.trend.title || "Untitled card"}
      {props.onRemove && (
        <button
          type="button"
          data-testid="remove-card"
          onClick={() => props.onRemove?.()}
        >
          Remove
        </button>
      )}
    </div>
  ),
}));

vi.mock("@/components/shared/MaterialIcon", () => ({
  default: (props: { name: string }) => <span>{props.name}</span>,
}));

vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => <img {...props} />,
}));

function makeTrend(index: number): HomeTrend {
  return {
    title: `Trend ${index}`,
    description: `Description for trend ${index}`,
    source: `Source ${index}`,
    imageUrl: `https://example.com/image-${index}.jpg`,
    imageAlt: `Image alt ${index}`,
    slug: `trend-${index}`,
  };
}

function makeSection(trendCount = 6): HomeTrendSection {
  return {
    id: "section-1",
    title: "Sustained Trends",
    subtitle: "Six trends shaping the market",
    variant: "default",
    trends: Array.from({ length: trendCount }, (_, i) => makeTrend(i + 1)),
  };
}

describe("EditableTrendSection", () => {
  it("renders 6 TrendEditCard components in a grid", () => {
    const section = makeSection(6);
    render(
      <EditableTrendSection
        section={section}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    const cards = screen.getAllByTestId("trend-edit-card");
    expect(cards).toHaveLength(6);

    // Verify each trend title is rendered inside its card
    for (let i = 1; i <= 6; i++) {
      expect(screen.getByText(`Trend ${i}`)).toBeInTheDocument();
    }
  });

  it("save button calls onSave with section data", async () => {
    const section = makeSection(6);
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <EditableTrendSection
        section={section}
        onSave={onSave}
        onCancel={vi.fn()}
      />
    );

    const saveButton = screen.getByRole("button", { name: /save changes/i });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });

    const calledWith = onSave.mock.calls[0][0] as HomeTrendSection;
    expect(calledWith.id).toBe(section.id);
    expect(calledWith.title).toBe(section.title);
    expect(calledWith.subtitle).toBe(section.subtitle);
    expect(calledWith.variant).toBe(section.variant);
    expect(calledWith.trends).toHaveLength(6);
  });

  it('shows "Saving..." during async save', async () => {
    const section = makeSection(6);
    let resolveSave: () => void;
    const onSave = vi.fn(
      () => new Promise<void>((resolve) => { resolveSave = resolve; })
    );

    render(
      <EditableTrendSection
        section={section}
        onSave={onSave}
        onCancel={vi.fn()}
      />
    );

    const saveButton = screen.getByRole("button", { name: /save changes/i });
    fireEvent.click(saveButton);

    // While the promise is pending, "Saving..." should be visible
    await waitFor(() => {
      expect(screen.getByText("Saving...")).toBeInTheDocument();
    });

    // Resolve the save and wait for it to finish
    resolveSave!();
    await waitFor(() => {
      expect(screen.getByText("Save Changes")).toBeInTheDocument();
    });
  });

  it("cancel button calls onCancel", () => {
    const section = makeSection(6);
    const onCancel = vi.fn();
    render(
      <EditableTrendSection
        section={section}
        onSave={vi.fn()}
        onCancel={onCancel}
      />
    );

    const cancelButton = screen.getByRole("button", { name: /cancel/i });
    fireEvent.click(cancelButton);

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("adds a blank manual card with a curated fallback image", () => {
    const section = makeSection(6);
    render(
      <EditableTrendSection
        section={section}
        hub="home"
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /add blank card/i }));

    const cards = screen.getAllByTestId("trend-edit-card");
    expect(cards).toHaveLength(7);
    expect(cards[6]).toHaveAttribute("data-card-id", expect.stringMatching(/^manual-section-1-/));
    expect(cards[6]).toHaveAttribute(
      "data-image-url",
      expect.stringMatching(/^\/images\/defaults\/innate-home-fallback-0\d\.jpg$/)
    );
  });

  it("allows current larger sections to save without forcing card removal", async () => {
    const section = makeSection(13);
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <EditableTrendSection
        section={section}
        hub="home"
        onSave={onSave}
        onCancel={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    expect(onSave.mock.calls[0][0].trends).toHaveLength(13);
    expect(screen.getByRole("button", { name: /add blank card/i })).not.toBeDisabled();
  });

  it("allows trend cards to be reordered before saving", async () => {
    const section = makeSection(3);
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <EditableTrendSection
        section={section}
        onSave={onSave}
        onCancel={vi.fn()}
      />
    );

    expect(screen.getAllByTestId("trend-edit-card").map((card) => card.textContent))
      .toEqual(expect.arrayContaining(["Trend 1Remove", "Trend 2Remove", "Trend 3Remove"]));

    fireEvent.click(screen.getByRole("button", { name: /move trend 2 up/i }));
    fireEvent.click(screen.getByRole("button", { name: /move trend 1 down/i }));
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    expect(onSave.mock.calls[0][0].trends.map((trend: HomeTrend) => trend.slug))
      .toEqual(["trend-2", "trend-3", "trend-1"]);
  });

  it("prevents adding more than 18 trend cards", () => {
    const section = makeSection(18);
    render(
      <EditableTrendSection
        section={section}
        hub="home"
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    expect(screen.getByRole("button", { name: /add blank card/i })).toBeDisabled();
  });

  it("error message displays on save failure", async () => {
    const section = makeSection(6);
    const onSave = vi.fn().mockRejectedValue(new Error("Network error"));
    render(
      <EditableTrendSection
        section={section}
        onSave={onSave}
        onCancel={vi.fn()}
      />
    );

    const saveButton = screen.getByRole("button", { name: /save changes/i });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(screen.getByText("Network error")).toBeInTheDocument();
    });
  });

  it("both buttons are disabled while saving", async () => {
    const section = makeSection(6);
    let resolveSave: () => void;
    const onSave = vi.fn(
      () => new Promise<void>((resolve) => { resolveSave = resolve; })
    );

    render(
      <EditableTrendSection
        section={section}
        onSave={onSave}
        onCancel={vi.fn()}
      />
    );

    const saveButton = screen.getByRole("button", { name: /save changes/i });
    const cancelButton = screen.getByRole("button", { name: /cancel/i });

    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(saveButton).toBeDisabled();
      expect(cancelButton).toBeDisabled();
    });

    // Resolve so the test cleans up properly
    resolveSave!();
    await waitFor(() => {
      expect(saveButton).not.toBeDisabled();
      expect(cancelButton).not.toBeDisabled();
    });
  });

  it("exposes a remove control on every card and drops the card from state", async () => {
    const section = makeSection(6);
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <EditableTrendSection
        section={section}
        onSave={onSave}
        onCancel={vi.fn()}
      />
    );

    const removeButtons = screen.getAllByTestId("remove-card");
    expect(removeButtons).toHaveLength(6);

    fireEvent.click(removeButtons[0]);

    expect(screen.getAllByTestId("trend-edit-card")).toHaveLength(5);

    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    expect(onSave.mock.calls[0][0].trends).toHaveLength(5);
  });

  it("removing the invalid blank card escapes the validation trap and allows save", async () => {
    const section = makeSection(6);
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <EditableTrendSection
        section={section}
        hub="home"
        onSave={onSave}
        onCancel={vi.fn()}
      />
    );

    // Add a blank card (empty title + description) -> save is blocked by validation.
    fireEvent.click(screen.getByRole("button", { name: /add blank card/i }));
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(
        screen.getByText("Every trend must have a title and description.")
      ).toBeInTheDocument();
    });
    expect(onSave).not.toHaveBeenCalled();

    // Remove the offending blank card -> error clears and save succeeds.
    const removeButtons = screen.getAllByTestId("remove-card");
    fireEvent.click(removeButtons[removeButtons.length - 1]);

    expect(
      screen.queryByText("Every trend must have a title and description.")
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    expect(onSave.mock.calls[0][0].trends).toHaveLength(6);
  });

  it("validation error when trend has empty title", async () => {
    const section = makeSection(6);
    // Make the first trend have an empty title
    section.trends[0] = { ...section.trends[0], title: "   " };

    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <EditableTrendSection
        section={section}
        onSave={onSave}
        onCancel={vi.fn()}
      />
    );

    const saveButton = screen.getByRole("button", { name: /save changes/i });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(
        screen.getByText("Every trend must have a title and description.")
      ).toBeInTheDocument();
    });

    // onSave should NOT have been called
    expect(onSave).not.toHaveBeenCalled();
  });
});
