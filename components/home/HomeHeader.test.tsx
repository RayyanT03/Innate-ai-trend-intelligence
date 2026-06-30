import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import HomeHeader from "./HomeHeader";

describe("HomeHeader", () => {
  it("renders the title", () => {
    render(<HomeHeader />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("Home & Fragrance Trends Hub");
  });

  it("renders the metadata items", () => {
    render(<HomeHeader />);
    expect(screen.getByText("Internal Insight Hub")).toBeInTheDocument();
    expect(screen.getAllByText("Expanded Dataset").length).toBeGreaterThan(0);
  });

  it("renders separator dot", () => {
    const { container } = render(<HomeHeader />);
    const dots = container.querySelectorAll(".rounded-full");
    expect(dots).toHaveLength(1);
  });
});
