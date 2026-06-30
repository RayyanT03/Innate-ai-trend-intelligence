import { fireEvent, render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import DeepDiveBeautyLayout from "./DeepDiveBeautyLayout";
import matchaData from "@/data/seed/deep-dive-beauty-matcha.json";
import type { DeepDiveBeautyData } from "@/types/deep-dive-beauty";
import { normalizeBeautyDeepDiveData } from "@/lib/beauty-deep-dive-builder";

// Mock next/image to render plain img tags
vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    const { fill, priority, sizes, unoptimized, ...rest } = props;
    return <img {...rest} />;
  },
}));

// Mock next/navigation
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

const data = normalizeBeautyDeepDiveData(
  matchaData,
  "matcha-deodorant"
) as DeepDiveBeautyData;

describe("DeepDiveBeautyLayout", () => {
  it("preserves legacy intelligence images during normalization", () => {
    const legacy = normalizeBeautyDeepDiveData(
      {
        slug: "legacy-proof",
        title: "Legacy Proof",
        intelligence: {
          sectionLabel: "Consolidated Reports",
          timestamp: "Last Updated: Mar 18, 2026",
          reports: [
            {
              source: "Happi",
              title: "Barrier-support actives are becoming search-led buying cues",
              description: "Legacy report copy",
              citationUrls: [
                "https://www.happi.com/breaking-news/ingredient-led-skincare-products-are-driving-market-growth/",
              ],
              imageUrl:
                "https://www.happi.com/wp-content/uploads/2026/01/Screenshot-2026-01-12-at-8.42.32-AM-901x1024.png",
              imageAlt: "Happi ingredient-led skincare data image",
              alternativeImages: [
                {
                  imageUrl:
                    "https://www.happi.com/wp-content/uploads/2026/01/Screenshot-2026-01-12-at-8.42.32-AM-901x1024.png",
                  originUrl:
                    "https://www.happi.com/breaking-news/ingredient-led-skincare-products-are-driving-market-growth/",
                  provider: "scraped",
                },
              ],
            },
          ],
        },
      },
      "legacy-proof"
    ) as DeepDiveBeautyData;

    expect(legacy.keyProofPoints?.items[0]?.imageUrl).toContain("happi.com");
    expect(legacy.industryIntelligence?.items[0]?.imageUrl).toContain("happi.com");
  });

  it("renders hero title 'Matcha Deodorant'", () => {
    render(<DeepDiveBeautyLayout data={data} slug={data.slug} />);
    const titles = screen.getAllByText("Matcha Deodorant");
    expect(titles.length).toBeGreaterThanOrEqual(1);
  });

  it("renders hero quote about Uji sourcing", () => {
    render(<DeepDiveBeautyLayout data={data} slug={data.slug} />);
    expect(
      screen.getByText(
        /Uji sourcing is becoming the .Champagne. designation of the beauty world/
      )
    ).toBeInTheDocument();
  });

  it("renders 3 market metrics (20%, $1.8B, +124%)", () => {
    render(<DeepDiveBeautyLayout data={data} slug={data.slug} />);
    expect(screen.getByText("20%")).toBeInTheDocument();
    expect(screen.getByText("$1.8B")).toBeInTheDocument();
    expect(screen.getByText("+124%")).toBeInTheDocument();
  });

  it("renders 3 intelligence report sources (Mintel, WGSN, Euromonitor)", () => {
    render(<DeepDiveBeautyLayout data={data} slug={data.slug} />);
    expect(screen.getAllByText("Mintel").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("WGSN").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Euromonitor").length).toBeGreaterThanOrEqual(1);
  });

  it("renders ingredient trends title", () => {
    render(<DeepDiveBeautyLayout data={data} slug={data.slug} />);
    expect(screen.getByText("Ingredient Trends")).toBeInTheDocument();
  });

  it('renders the strategic "So What?" title', () => {
    render(<DeepDiveBeautyLayout data={data} slug={data.slug} />);
    expect(screen.getByText("So What?")).toBeInTheDocument();
  });

  it("does not render the numbered strategic takeaways list", () => {
    render(<DeepDiveBeautyLayout data={data} slug={data.slug} />);
    expect(
      screen.queryByText("Prioritize 'Ceremonial Grade' in marketing copy.")
    ).not.toBeInTheDocument();
  });

  it("hides Market Dynamics when no grounded metrics are available", () => {
    render(
      <DeepDiveBeautyLayout
        data={{
          ...data,
          marketDynamics: {
            ...data.marketDynamics,
            metrics: [],
          },
        }}
        slug={data.slug}
      />
    );
    expect(
      screen.queryByRole("heading", { level: 2, name: "Market Dynamics" })
    ).not.toBeInTheDocument();
  });

  it("dedupes repeated market metrics in the rendered layout", () => {
    const firstMetric = data.marketDynamics?.metrics?.[0];
    expect(firstMetric).toBeTruthy();

    render(
      <DeepDiveBeautyLayout
        data={{
          ...data,
          marketDynamics: {
            ...data.marketDynamics,
            metrics: [...(data.marketDynamics?.metrics || []), firstMetric!],
          },
        }}
        slug={data.slug}
      />
    );

    expect(screen.getAllByText(firstMetric!.value)).toHaveLength(1);
  });

  it("renders social pulse when legacy social data exists", () => {
    render(<DeepDiveBeautyLayout data={data} slug={data.slug} />);
    expect(screen.getByText("Social Pulse")).toBeInTheDocument();
    expect(screen.getAllByText("#matcha-aesthetic").length).toBeGreaterThanOrEqual(1);
  });

  it("renders inline and drawer source dates from citation metadata", () => {
    const firstCitation = "https://example.com/matcha-source";

    render(
      <DeepDiveBeautyLayout
        data={{
          ...data,
          keyProofPoints: {
            ...data.keyProofPoints,
            items: [
              {
                ...data.keyProofPoints.items[0],
                citationUrls: [firstCitation],
              },
              ...data.keyProofPoints.items.slice(1),
            ],
          },
          citationCatalog: {
            [firstCitation]: {
              title: "Dated source",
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
    fireEvent.click(screen.getAllByRole("button", { name: /View sources/i })[0]);
    expect(screen.getByRole("dialog", { name: "Citation Preview" })).toBeInTheDocument();
    expect(screen.getAllByText("Published Jun 2025").length).toBeGreaterThanOrEqual(2);
  });
});
