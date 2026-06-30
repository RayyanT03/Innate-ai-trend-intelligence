import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import Footer from "./Footer";

afterEach(cleanup);

describe("Footer", () => {
  it("renders home variant with Innate AI Trend Intelligence", () => {
    render(<Footer variant="home" />);
    expect(screen.getByText("INNATE AI TREND INTELLIGENCE")).toBeInTheDocument();
    expect(screen.queryByText(/INSIGHTS DEPT/i)).toBeNull();
  });

  it("does not render unused home footer actions", () => {
    render(<Footer variant="home" />);
    expect(screen.queryByText("Request Deep Dive")).toBeNull();
    expect(screen.queryByText("Full Archives")).toBeNull();
    expect(screen.queryByText("Methodology")).toBeNull();
  });

  it("renders deep-dive variant with Internal Insight Hub", () => {
    render(<Footer variant="deep-dive" />);
    expect(screen.getByText("Internal Insight Hub")).toBeInTheDocument();
  });

  it("renders beauty variant with Trend Archive link", () => {
    render(<Footer variant="beauty" />);
    expect(screen.getByText("Trend Archive")).toBeInTheDocument();
    expect(screen.getByText("Client Portal")).toBeInTheDocument();
  });

  it("defaults to home variant", () => {
    render(<Footer />);
    expect(screen.getByText("INNATE AI TREND INTELLIGENCE")).toBeInTheDocument();
  });
});
