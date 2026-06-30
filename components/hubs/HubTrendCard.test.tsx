import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import HubTrendCard from "./HubTrendCard";
import type { HomeTrend } from "@/types/home";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    const { fill, priority, sizes, unoptimized, ...rest } = props;
    return <img {...rest} />;
  },
}));

const datedTrend: HomeTrend = {
  cardId: "dated-card",
  slug: "dated-card",
  title: "Dated Card",
  description: "A card with citation metadata and old proof timestamps.",
  source: "Elle Decoration",
  imageUrl: "https://example.com/image.jpg",
  imageAlt: "Dated image",
  sourceUrl: "https://example.com/source",
  addedAt: "2026-04-14T00:00:00.000Z",
  citationMetadata: [
    {
      url: "https://example.com/source",
      publishedAt: "2025-06-24T06:41:03.189Z",
      effectiveDate: "2025-06-24T06:41:03.189Z",
      dateConfidence: "high",
      fetchedAt: "2026-05-18T00:00:00.000Z",
      fetchStatus: "resolved",
    },
  ],
  proofSummary: [
    {
      type: "evidence",
      claim: "Old proof timestamp should not render on the public card.",
      source: "Elle Decoration",
      timestamp: "2024",
    },
  ],
};

describe("HubTrendCard", () => {
  it("does not render citation or added dates on public hub cards", () => {
    render(
      <HubTrendCard
        trend={datedTrend}
        variant="default"
        deepDiveCategory="home"
      />
    );

    expect(screen.getByText("Dated Card")).toBeInTheDocument();
    expect(screen.queryByText(/Source date/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Added:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Jun 2025/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Approx/i)).not.toBeInTheDocument();
  });
});
