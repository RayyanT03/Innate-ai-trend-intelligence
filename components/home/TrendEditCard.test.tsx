import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import TrendEditCard from "./TrendEditCard";
import type { HomeTrend } from "@/types/home";

vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => <img {...props} />,
}));

vi.mock("@/components/shared/SafeImage", () => ({
  default: ({ fallbackText, ...props }: Record<string, unknown>) => (
    <img data-testid="safe-image" alt={props.alt as string} src={props.src as string} />
  ),
}));

const baseTrend: HomeTrend = {
  title: "Test Trend",
  description: "A test description for the trend card.",
  source: "WGSN",
  imageUrl: "https://example.com/image.jpg",
  imageAlt: "Test image",
  slug: "test-trend",
  sourceUrl: "https://example.com/source",
};

const mindsetTrend: HomeTrend = {
  ...baseTrend,
  title: "Mindset Trend",
  badge: "Bio-Optimization",
};

const retailerTrend: HomeTrend = {
  ...baseTrend,
  title: "Retailer Trend",
  quote: "A notable retail quote.",
  status: "Market Dominant",
};

describe("TrendEditCard", () => {
  it("renders all base fields (title, source, description, sourceUrl)", () => {
    const onChange = vi.fn();
    render(<TrendEditCard trend={baseTrend} variant="default" onChange={onChange} />);

    // Title input
    const titleInput = screen.getByDisplayValue("Test Trend");
    expect(titleInput).toBeInTheDocument();
    expect(titleInput.tagName).toBe("INPUT");

    // Source input
    const sourceInput = screen.getByDisplayValue("WGSN");
    expect(sourceInput).toBeInTheDocument();
    expect(sourceInput.tagName).toBe("INPUT");

    // Description textarea
    const descriptionTextarea = screen.getByDisplayValue(
      "A test description for the trend card."
    );
    expect(descriptionTextarea).toBeInTheDocument();
    expect(descriptionTextarea.tagName).toBe("TEXTAREA");

    // Source URL input
    const sourceUrlInput = screen.getByDisplayValue("https://example.com/source");
    expect(sourceUrlInput).toBeInTheDocument();
    expect(sourceUrlInput.tagName).toBe("INPUT");

    // Labels
    expect(screen.getByText("Title")).toBeInTheDocument();
    expect(screen.getByText("Source")).toBeInTheDocument();
    expect(screen.getByText("Description")).toBeInTheDocument();
    expect(screen.getByText("Source URL")).toBeInTheDocument();
  });

  it("renders badge field only for mindset variant", () => {
    const onChange = vi.fn();
    const { unmount } = render(
      <TrendEditCard trend={mindsetTrend} variant="mindset" onChange={onChange} />
    );

    expect(screen.getByText("Badge")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Bio-Optimization")).toBeInTheDocument();

    // Quote and Status should NOT be present
    expect(screen.queryByText("Quote")).not.toBeInTheDocument();
    expect(screen.queryByText("Status")).not.toBeInTheDocument();

    unmount();

    // Badge should NOT appear for default variant
    render(
      <TrendEditCard trend={mindsetTrend} variant="default" onChange={onChange} />
    );
    expect(screen.queryByText("Badge")).not.toBeInTheDocument();
  });

  it("renders quote and status fields only for retailer variant", () => {
    const onChange = vi.fn();
    const { unmount } = render(
      <TrendEditCard trend={retailerTrend} variant="retailer" onChange={onChange} />
    );

    expect(screen.getByText("Quote")).toBeInTheDocument();
    expect(screen.getByDisplayValue("A notable retail quote.")).toBeInTheDocument();
    expect(screen.getByText("Status")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Market Dominant")).toBeInTheDocument();

    // Badge should NOT be present
    expect(screen.queryByText("Badge")).not.toBeInTheDocument();

    unmount();

    // Quote and Status should NOT appear for default variant
    render(
      <TrendEditCard trend={retailerTrend} variant="default" onChange={onChange} />
    );
    expect(screen.queryByText("Quote")).not.toBeInTheDocument();
    expect(screen.queryByText("Status")).not.toBeInTheDocument();
  });

  it("onChange fires with correct updated trend data when title input changes", () => {
    const onChange = vi.fn();
    render(<TrendEditCard trend={baseTrend} variant="default" onChange={onChange} />);

    const titleInput = screen.getByDisplayValue("Test Trend");
    fireEvent.change(titleInput, { target: { value: "Updated Title" } });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({
      ...baseTrend,
      title: "Updated Title",
    });
  });

  it("onChange fires with undefined for empty optional field (sourceUrl)", () => {
    const onChange = vi.fn();
    render(<TrendEditCard trend={baseTrend} variant="default" onChange={onChange} />);

    const sourceUrlInput = screen.getByDisplayValue("https://example.com/source");
    fireEvent.change(sourceUrlInput, { target: { value: "" } });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({
      ...baseTrend,
      sourceUrl: undefined,
    });
  });

  it("renders unsaved indicator", () => {
    const onChange = vi.fn();
    render(<TrendEditCard trend={baseTrend} variant="default" onChange={onChange} />);

    const indicator = screen.getByTitle("Unsaved changes");
    expect(indicator).toBeInTheDocument();
    expect(indicator.className).toContain("bg-clay");
  });

  it("uses a curated fallback in edit mode when the card has no image options", () => {
    const onChange = vi.fn();
    render(
      <TrendEditCard
        trend={{
          ...baseTrend,
          imageUrl: "",
          alternativeImages: [],
          cardId: "card-without-image",
        }}
        variant="default"
        hub="beauty"
        onChange={onChange}
      />
    );

    expect(screen.getByTestId("safe-image")).toHaveAttribute(
      "src",
      expect.stringMatching(/^\/images\/defaults\/innate-beauty-fallback-0\d\.jpg$/)
    );
    expect(
      screen.getByText(/Upload a photo to set this card/i)
    ).toBeInTheDocument();
  });

  it("labels card uploads and explains shared main-hub image scope", () => {
    const onChange = vi.fn();
    render(
      <TrendEditCard
        trend={baseTrend}
        variant="default"
        hub="home"
        editScope="main"
        onChange={onChange}
      />
    );

    expect(
      screen.getByRole("button", { name: /upload card photo/i })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Card images saved here update the main hub and are visible to every user."
      )
    ).toBeInTheDocument();
  });

  it("explains personal image scope for member card edits", () => {
    const onChange = vi.fn();
    render(
      <TrendEditCard
        trend={baseTrend}
        variant="default"
        hub="home"
        editScope="personal"
        onChange={onChange}
      />
    );

    expect(
      screen.getByText(
        "Card images saved here stay in your personal hub and are not shown to other users."
      )
    ).toBeInTheDocument();
  });
});
