import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import type { HomeTrend, HomeTrendSection } from "@/types/home";
import ExportMagazine from "@/components/export/ExportMagazine";

function trend(title: string, overrides: Partial<HomeTrend> = {}): HomeTrend {
  return {
    title,
    description: `${title} description`,
    source: "WGSN",
    imageUrl: `https://example.com/${title}.jpg`,
    imageAlt: `${title} alt`,
    slug: title.toLowerCase().replace(/\s+/g, "-"),
    ...overrides,
  };
}

function section(
  id: string,
  title: string,
  trends: HomeTrend[]
): HomeTrendSection {
  return { id, title, subtitle: `${title} subtitle`, variant: "default", trends };
}

const sections: HomeTrendSection[] = [
  section("sustained-themes", "Sustained Themes", [
    trend("Biophilic Design", {
      whyItMatters: "Core to our home range.",
      confidence: "High",
    }),
    trend("Warm Minimalism"),
  ]),
  section("colour-aesthetics", "Colour & Aesthetics", [
    trend("Terracotta Revival"),
  ]),
];

describe("ExportMagazine", () => {
  it("renders the cover with hub label and edition counts", () => {
    render(<ExportMagazine hub="home" sections={sections} date={new Date("2026-05-26")} />);
    expect(screen.getByText("Home & Fragrance")).toBeInTheDocument();
    expect(screen.getByText(/Trend Intelligence Report/i)).toBeInTheDocument();
    expect(screen.getByText(/2 Sections/i)).toBeInTheDocument();
    expect(screen.getAllByText(/3 Trends/i).length).toBeGreaterThanOrEqual(1);
  });

  it("renders a contents page listing every section", () => {
    render(<ExportMagazine hub="home" sections={sections} />);
    expect(screen.getByText("Contents")).toBeInTheDocument();
    // Section titles appear in both contents and section openers.
    expect(screen.getAllByText("Sustained Themes").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Colour & Aesthetics").length).toBeGreaterThanOrEqual(1);
  });

  it("renders every trend title and its description", () => {
    render(<ExportMagazine hub="home" sections={sections} />);
    expect(screen.getByText("Biophilic Design")).toBeInTheDocument();
    expect(screen.getByText("Warm Minimalism")).toBeInTheDocument();
    expect(screen.getByText("Terracotta Revival")).toBeInTheDocument();
    expect(screen.getByText("Core to our home range.")).toBeInTheDocument();
  });

  it("uses plain <img> elements (not next/image) for print fidelity", () => {
    const { container } = render(
      <ExportMagazine hub="home" sections={sections} />
    );
    const imgs = container.querySelectorAll("img");
    // 3 cover montage (first image of up to 3 sections) + 3 trend images.
    expect(imgs.length).toBeGreaterThanOrEqual(3);
    imgs.forEach((img) => {
      // next/image injects srcset/data-nimg; plain img should not.
      expect(img.getAttribute("data-nimg")).toBeNull();
    });
  });

  it("applies the beauty theme color override", () => {
    const { container } = render(
      <ExportMagazine hub="beauty" sections={sections} />
    );
    const root = container.querySelector(".export-root") as HTMLElement;
    expect(root.getAttribute("data-theme")).toBe("beauty");
    expect(root.style.getPropertyValue("--export-forest")).toBe("#2D4B37");
  });
});
