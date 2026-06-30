import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import SectionHeader from "./SectionHeader";

describe("SectionHeader", () => {
  it("renders title", () => {
    render(<SectionHeader title="Sustained Trends" />);
    expect(screen.getByText("Sustained Trends")).toBeInTheDocument();
  });

  it("renders subtitle when provided", () => {
    render(
      <SectionHeader
        title="Test"
        subtitle="Core market drivers (3-5 years)"
      />
    );
    expect(
      screen.getByText("Core market drivers (3-5 years)")
    ).toBeInTheDocument();
  });

  it("renders edit cards button when onEditCards provided", () => {
    const onEditCards = vi.fn();
    render(<SectionHeader title="Test" onEditCards={onEditCards} />);
    const editBtn = screen.getByText("Edit Cards");
    fireEvent.click(editBtn);
    expect(onEditCards).toHaveBeenCalledOnce();
  });

  it("renders edit prompt button when onEditPrompt provided", () => {
    const onEditPrompt = vi.fn();
    render(<SectionHeader title="Test" onEditPrompt={onEditPrompt} />);
    const editBtn = screen.getByText("Edit Prompt");
    fireEvent.click(editBtn);
    expect(onEditPrompt).toHaveBeenCalledOnce();
  });

  it("renders historical button when onHistorical provided", () => {
    const onHistorical = vi.fn();
    render(<SectionHeader title="Test" onHistorical={onHistorical} />);
    const histBtn = screen.getByText(/Historical/);
    fireEvent.click(histBtn);
    expect(onHistorical).toHaveBeenCalledOnce();
  });

  it("renders a custom historical button label when provided", () => {
    const onHistorical = vi.fn();
    render(
      <SectionHeader
        title="Test"
        onHistorical={onHistorical}
        historicalLabel="View Hidden Cards"
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /view hidden cards/i }));
    expect(onHistorical).toHaveBeenCalledOnce();
  });

  it("renders timestamp when provided", () => {
    render(<SectionHeader title="Test" timestamp="Updated: Oct 2024" />);
    expect(screen.getByText("Updated: Oct 2024")).toBeInTheDocument();
  });
});
