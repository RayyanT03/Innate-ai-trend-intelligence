import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import DeepDiveHomeLayout from "./DeepDiveHomeLayout";
import biophilicData from "@/data/seed/deep-dive-home-biophilic.json";
import type { DeepDiveHomeData } from "@/types/deep-dive-home";

// Mock next/image to render a plain img tag
vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    const { fill, priority, sizes, ...rest } = props;
    return <img {...rest} />;
  },
}));

// Mock next/navigation
vi.mock("next/navigation", () => ({
  notFound: vi.fn(),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

const data = biophilicData as DeepDiveHomeData;

describe("DeepDiveHomeLayout", () => {
  it("renders the hero title 'Biophilic Design'", () => {
    render(<DeepDiveHomeLayout data={data} slug={data.slug} />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Biophilic Design" })
    ).toBeInTheDocument();
  });

  it("renders all 3 proof point sources", () => {
    render(<DeepDiveHomeLayout data={data} slug={data.slug} />);
    expect(screen.getByText("WGSN")).toBeInTheDocument();
    expect(screen.getByText("MINTEL")).toBeInTheDocument();
    expect(screen.getByText("Architectural Digest PRO Analysis")).toBeInTheDocument();
  });

  it("renders 4 market dynamics metrics", () => {
    render(<DeepDiveHomeLayout data={data} slug={data.slug} />);
    expect(screen.getByText("+85%")).toBeInTheDocument();
    expect(screen.getByText("1.2M")).toBeInTheDocument();
    expect(screen.getByText("3.4x")).toBeInTheDocument();
    expect(screen.getByText("64%")).toBeInTheDocument();
  });

  it("renders inline source dates from the citation catalog", () => {
    render(
      <DeepDiveHomeLayout
        data={{
          ...data,
          marketDynamics: {
            ...data.marketDynamics,
            metrics: [
              {
                ...data.marketDynamics.metrics[0],
                citationUrls: ["https://example.com/market-source"],
              },
              ...data.marketDynamics.metrics.slice(1),
            ],
          },
          citationCatalog: {
            "https://example.com/market-source": {
              title: "Market source",
              domain: "example.com",
              publishedAt: "2025-06-24T06:41:03.189Z",
              effectiveDate: "2025-06-24T06:41:03.189Z",
              dateConfidence: "high",
            },
          },
        }}
        slug={data.slug}
      />
    );

    expect(screen.getByText("Published Jun 2025")).toBeInTheDocument();
  });

  it("renders 4 palette colors", () => {
    render(<DeepDiveHomeLayout data={data} slug={data.slug} />);
    expect(screen.getByText("FOREST MIST")).toBeInTheDocument();
    expect(screen.getByText("SUN-DRIED CLAY")).toBeInTheDocument();
    expect(screen.getByText("WILD OCHRE")).toBeInTheDocument();
    expect(screen.getByText("MOSS SLATE")).toBeInTheDocument();
  });

  it("renders the strategic so-what title", () => {
    render(<DeepDiveHomeLayout data={data} slug={data.slug} />);
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /The Strategic.*So What/,
      })
    ).toBeInTheDocument();
  });
});
