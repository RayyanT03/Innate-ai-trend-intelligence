import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import TrendCard from "./TrendCard";
import type { HomeTrend } from "@/types/home";

const baseTrend: HomeTrend = {
  title: "Test Trend",
  description: "A test description for the trend card.",
  source: "WGSN",
  imageUrl: "https://example.com/image.jpg",
  imageAlt: "Test image",
  slug: "test-trend",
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

describe("TrendCard", () => {
  it("renders default variant with italic h3", () => {
    render(<TrendCard trend={baseTrend} variant="default" />);
    const heading = screen.getByRole("heading", { level: 3, name: "Test Trend" });
    expect(heading).toBeInTheDocument();
    expect(heading.className).toContain("italic");
  });

  it("renders tinted variant with the shared italic h3 treatment", () => {
    render(<TrendCard trend={baseTrend} variant="tinted" />);
    const heading = screen.getByRole("heading", { level: 3, name: "Test Trend" });
    expect(heading).toBeInTheDocument();
    expect(heading.className).toContain("italic");
  });

  it("renders mindset variant with badge", () => {
    render(<TrendCard trend={mindsetTrend} variant="mindset" />);
    const heading = screen.getByRole("heading", { level: 3, name: "Mindset Trend" });
    expect(heading).toBeInTheDocument();
    expect(screen.getByText("Bio-Optimization")).toBeInTheDocument();
  });

  it("renders retailer variant with quote and status", () => {
    render(<TrendCard trend={retailerTrend} variant="retailer" />);
    const heading = screen.getByRole("heading", { level: 3, name: "Retailer Trend" });
    expect(heading).toBeInTheDocument();
    expect(screen.getByText(/A notable retail quote/)).toBeInTheDocument();
    expect(screen.getByText(/Market Dominant/)).toBeInTheDocument();
  });

  it("does not render the legacy source badge on shared hub cards", () => {
    render(<TrendCard trend={baseTrend} variant="default" />);
    expect(screen.queryByText("WGSN")).not.toBeInTheDocument();
  });

  it("renders description for all variants", () => {
    render(<TrendCard trend={baseTrend} variant="default" />);
    expect(screen.getByText("A test description for the trend card.")).toBeInTheDocument();
  });
});
