import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import BrandLogo from "./BrandLogo";

describe("BrandLogo", () => {
  it("renders IA text", () => {
    render(<BrandLogo />);
    expect(screen.getByText("IA")).toBeInTheDocument();
  });

  it("renders with default medium size", () => {
    const { container } = render(<BrandLogo />);
    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper.className).toContain("w-10");
    expect(wrapper.className).toContain("h-10");
  });

  it("renders small size", () => {
    const { container } = render(<BrandLogo size="sm" />);
    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper.className).toContain("w-8");
  });

  it("renders large size", () => {
    const { container } = render(<BrandLogo size="lg" />);
    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper.className).toContain("w-16");
  });

  it("renders inverted (white bg, black text)", () => {
    const { container } = render(<BrandLogo inverted />);
    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper.className).toContain("bg-white");
  });

  it("renders normal (black bg, white text) by default", () => {
    const { container } = render(<BrandLogo />);
    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper.className).toContain("bg-black");
  });
});
