import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import CardPreviewModal from "./CardPreviewModal";
import PendingReviewCard from "./PendingReviewCard";
import type { ManagedCard } from "@/types/home";

vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    const { fill, priority, sizes, unoptimized, ...rest } = props;
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    return <img {...rest} />;
  },
}));

const CARD: ManagedCard = {
  cardId: "card-1",
  status: "pending",
  addedAt: "2026-01-01T00:00:00.000Z",
  refreshBatchId: "batch-1",
  refreshType: "incremental",
  title: "Warm Minimalism",
  description: "A pared-back palette with tactile warmth.",
  source: "Studio Field Notes",
  imageUrl: "https://example.com/warm.jpg",
  imageAlt: "Warm minimal interior",
  slug: "warm-minimalism",
  badge: "Emerging",
  sourceUrl: "https://example.com/source",
  citationUrls: ["https://example.com/source", "https://example.com/more"],
};

function setup(overrides: Partial<React.ComponentProps<typeof CardPreviewModal>> = {}) {
  const onAccept = vi.fn();
  const onHide = vi.fn();
  const onDelete = vi.fn();
  const onClose = vi.fn();
  render(
    <CardPreviewModal
      card={CARD}
      isOpen
      onAccept={onAccept}
      onHide={onHide}
      onDelete={onDelete}
      onClose={onClose}
      {...overrides}
    />
  );
  return { onAccept, onHide, onDelete, onClose };
}

describe("CardPreviewModal", () => {
  it("renders nothing when closed", () => {
    const { container } = render(
      <CardPreviewModal
        card={CARD}
        isOpen={false}
        onAccept={vi.fn()}
        onHide={vi.fn()}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the card title, description, badge and citations", () => {
    setup();
    expect(screen.getByText("Warm Minimalism")).toBeInTheDocument();
    expect(
      screen.getByText("A pared-back palette with tactile warmth.")
    ).toBeInTheDocument();
    expect(screen.getByText("Emerging")).toBeInTheDocument();
    // CitationLinks renders a count when URLs are present.
    expect(screen.getByText(/Citations \(2\)/)).toBeInTheDocument();
  });

  it("accepts the card and closes", () => {
    const { onAccept, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: /accept card/i }));
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("dismisses (hides) the card and closes", () => {
    const { onHide, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: /dismiss/i }));
    expect(onHide).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("requires a second click to confirm delete", () => {
    const { onDelete, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: /delete card/i }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /confirm delete/i }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape", () => {
    const { onClose } = setup();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("disables actions while an action is in flight", () => {
    setup({ disabled: true });
    expect(screen.getByRole("button", { name: /accept card/i })).toBeDisabled();
  });
});

describe("PendingReviewCard preview wiring", () => {
  it("opens the preview modal from the overlay Preview button", () => {
    render(
      <PendingReviewCard
        card={CARD}
        onAccept={vi.fn()}
        onHide={vi.fn()}
        onDelete={vi.fn()}
      >
        <div>card body</div>
      </PendingReviewCard>
    );
    // Modal not open initially — title only appears once opened.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /preview/i }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText("Warm Minimalism")).toBeInTheDocument();
  });
});
