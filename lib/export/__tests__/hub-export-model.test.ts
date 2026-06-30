import { describe, it, expect } from "vitest";
import type { HomeData, HomeTrend, HomeTrendSection } from "@/types/home";
import {
  exportDateStamp,
  formatExportDate,
  hubLabelFor,
  isExportHub,
  resolveExportImageUrl,
  selectSectionsForExport,
  summarizeHub,
  themeColorsFor,
} from "@/lib/export/hub-export-model";

function trend(overrides: Partial<HomeTrend> = {}): HomeTrend {
  return {
    title: "A Trend",
    description: "A description",
    source: "WGSN",
    imageUrl: "https://example.com/a.jpg",
    imageAlt: "alt",
    slug: "a-trend",
    ...overrides,
  };
}

function section(
  id: string,
  trends: HomeTrend[],
  overrides: Partial<HomeTrendSection> = {}
): HomeTrendSection {
  return {
    id,
    title: id,
    subtitle: "",
    variant: "default",
    trends,
    ...overrides,
  };
}

const sections: HomeData = [
  section("sustained-themes", [trend(), trend()]),
  section("emerging-themes", [trend()]),
  section("colour-aesthetics", [trend(), trend(), trend()]),
  section("empty-section", []),
];

describe("isExportHub", () => {
  it("accepts only home/beauty", () => {
    expect(isExportHub("home")).toBe(true);
    expect(isExportHub("beauty")).toBe(true);
    expect(isExportHub("deep-dive")).toBe(false);
    expect(isExportHub(undefined)).toBe(false);
  });
});

describe("hubLabelFor", () => {
  it("maps hub to display label", () => {
    expect(hubLabelFor("home")).toBe("Home & Fragrance");
    expect(hubLabelFor("beauty")).toBe("Beauty");
  });
});

describe("themeColorsFor", () => {
  it("uses forest green for home and the beauty override for beauty", () => {
    expect(themeColorsFor("home").primary).toBe("#0A2E1F");
    expect(themeColorsFor("beauty").primary).toBe("#2D4B37");
  });

  it("exposes bare hex (no #) for pptxgenjs", () => {
    const colors = themeColorsFor("home");
    expect(colors.primaryHex).toBe("0A2E1F");
    expect(colors.creamHex).not.toContain("#");
    expect(colors.clayHex).toBe("B87352");
  });
});

describe("selectSectionsForExport", () => {
  it("returns all non-empty sections when no id is given", () => {
    const result = selectSectionsForExport(sections);
    expect(result.map((s) => s.id)).toEqual([
      "sustained-themes",
      "emerging-themes",
      "colour-aesthetics",
    ]);
  });

  it("expands intelligent-themes to sustained + emerging", () => {
    const result = selectSectionsForExport(sections, "intelligent-themes");
    expect(result.map((s) => s.id)).toEqual([
      "sustained-themes",
      "emerging-themes",
    ]);
  });

  it("returns a single section by real id", () => {
    const result = selectSectionsForExport(sections, "colour-aesthetics");
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("colour-aesthetics");
  });

  it("returns nothing for synthetic/unknown ids", () => {
    expect(selectSectionsForExport(sections, "coming-soon")).toEqual([]);
    expect(selectSectionsForExport(sections, "does-not-exist")).toEqual([]);
  });

  it("never returns empty sections", () => {
    const result = selectSectionsForExport(sections);
    expect(result.some((s) => s.trends.length === 0)).toBe(false);
  });
});

describe("resolveExportImageUrl", () => {
  it("prefers the trend image", () => {
    expect(resolveExportImageUrl(trend({ imageUrl: "https://x/y.jpg" }), "home")).toBe(
      "https://x/y.jpg"
    );
  });

  it("falls back to a curated image when missing", () => {
    const url = resolveExportImageUrl(
      trend({ imageUrl: "", slug: "no-image" }),
      "beauty"
    );
    expect(url).toBeTruthy();
    expect(url).not.toBe("");
  });
});

describe("summarizeHub", () => {
  it("counts sections and trends", () => {
    const selected = selectSectionsForExport(sections);
    expect(summarizeHub(selected)).toEqual({ sectionCount: 3, trendCount: 6 });
  });
});

describe("date helpers", () => {
  it("formats a long date", () => {
    expect(formatExportDate(new Date("2026-05-26T12:00:00Z"))).toContain("2026");
  });

  it("stamps an ISO date for filenames", () => {
    expect(exportDateStamp(new Date("2026-05-26T12:00:00Z"))).toBe("2026-05-26");
  });
});
