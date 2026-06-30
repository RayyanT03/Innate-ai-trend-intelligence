import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import PendingReviewCard from "./PendingReviewCard";
import type { ManagedCard } from "@/types/home";

function makeCard(): ManagedCard {
  return {
    cardId: "pending-card-1",
    slug: "pending-citation-signal",
    title: "Pending Citation Signal",
    description: "Pending card with citation metadata.",
    source: "Dezeen",
    sourceUrl: "https://example.com/primary-source",
    citationUrls: ["https://example.com/supporting-source"],
    citationMetadata: [
      {
        url: "https://example.com/primary-source",
        publishedAt: "2026-01-15T00:00:00.000Z",
        fetchedAt: "2026-05-18T00:00:00.000Z",
        fetchStatus: "resolved",
      },
      {
        url: "https://example.com/supporting-source",
        publishedAt: "2026-02-20T00:00:00.000Z",
        fetchedAt: "2026-05-18T00:00:00.000Z",
        fetchStatus: "resolved",
      },
    ],
    sourceVerifiedAt: "2026-05-18T00:00:00.000Z",
    imageUrl: "https://example.com/image.jpg",
    imageAlt: "Pending card image",
    status: "pending",
    addedAt: "2026-05-18T00:00:00.000Z",
    refreshBatchId: "batch-1",
    refreshType: "incremental",
  };
}

describe("PendingReviewCard", () => {
  it("shows pending card citations and source dates when enabled", () => {
    render(
      <PendingReviewCard
        card={makeCard()}
        showCitations
        onAccept={() => undefined}
        onHide={() => undefined}
        onDelete={() => undefined}
      >
        <div>Pending Citation Signal</div>
      </PendingReviewCard>
    );

    expect(screen.getByText("Citations (2)")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /primary-source/i })
    ).toHaveAttribute("href", "https://example.com/primary-source");
    expect(screen.getByText("Published Jan 2026")).toBeInTheDocument();
    expect(screen.getByText("Published Feb 2026")).toBeInTheDocument();
  });

  it("keeps review actions usable while citations are visible", () => {
    const onAccept = vi.fn();
    const onHide = vi.fn();
    const onDelete = vi.fn();

    render(
      <PendingReviewCard
        card={makeCard()}
        showCitations
        onAccept={onAccept}
        onHide={onHide}
        onDelete={onDelete}
      >
        <div>Pending Citation Signal</div>
      </PendingReviewCard>
    );

    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onHide).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("keeps citations hidden outside edit review mode", () => {
    render(
      <PendingReviewCard
        card={makeCard()}
        onAccept={() => undefined}
        onHide={() => undefined}
        onDelete={() => undefined}
      >
        <div>Pending Citation Signal</div>
      </PendingReviewCard>
    );

    expect(screen.queryByText(/Citations/)).not.toBeInTheDocument();
  });
});
