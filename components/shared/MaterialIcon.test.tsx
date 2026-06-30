import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import MaterialIcon from "./MaterialIcon";

describe("MaterialIcon", () => {
  it("renders icon name as text content", () => {
    render(<MaterialIcon name="edit" />);
    expect(screen.getByText("edit")).toBeInTheDocument();
  });

  it("applies material-symbols-outlined class", () => {
    render(<MaterialIcon name="home" />);
    const el = screen.getByText("home");
    expect(el.className).toContain("material-symbols-outlined");
  });

  it("applies additional className", () => {
    render(<MaterialIcon name="star" className="text-lg text-red-500" />);
    const el = screen.getByText("star");
    expect(el.className).toContain("text-lg");
    expect(el.className).toContain("text-red-500");
  });
});
