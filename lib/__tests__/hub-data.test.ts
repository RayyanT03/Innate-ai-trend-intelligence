import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { HomeData, HomeTrendSection } from "@/types/home";

const mockAssembleDashboardData = vi.fn();
const mockGetDeepDiveData = vi.fn();
const mockNormalizeDashboardForRender = vi.fn();
const mockGetActiveVersion = vi.fn();
const mockGetSectionActiveVersion = vi.fn();
const mockHasGeneratedDeepDive = vi.fn();
const mockGetDeepDiveGenerationState = vi.fn();
const mockGetSectionData = vi.fn();
const mockGetCardPool = vi.fn();
const mockGetCardPoolSignature = vi.fn();

vi.mock("@/lib/data", () => ({
  assembleDashboardData: (...args: unknown[]) =>
    mockAssembleDashboardData(...args),
  getDeepDiveData: (...args: unknown[]) => mockGetDeepDiveData(...args),
  getActiveVersion: (...args: unknown[]) => mockGetActiveVersion(...args),
  getSectionActiveVersion: (...args: unknown[]) =>
    mockGetSectionActiveVersion(...args),
  hasGeneratedDeepDive: (...args: unknown[]) =>
    mockHasGeneratedDeepDive(...args),
  getDeepDiveGenerationState: (...args: unknown[]) =>
    mockGetDeepDiveGenerationState(...args),
  getSectionData: (...args: unknown[]) => mockGetSectionData(...args),
  getCardPool: (...args: unknown[]) => mockGetCardPool(...args),
  getCardPoolSignature: (...args: unknown[]) =>
    mockGetCardPoolSignature(...args),
}));

vi.mock("@/lib/image-sourcing", () => ({
  normalizeDashboardForRender: (...args: unknown[]) =>
    mockNormalizeDashboardForRender(...args),
}));

import {
  getHomeHubSections,
  getBeautyHubSections,
  invalidateHubSectionsCache,
} from "@/lib/hub-data";

describe("hub-data caching", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-05T00:00:00.000Z"));
    invalidateHubSectionsCache("all");
    mockAssembleDashboardData.mockImplementation(async (data: HomeData) => data);
    mockGetDeepDiveData.mockResolvedValue(null);
    mockNormalizeDashboardForRender.mockImplementation((data: HomeData) => data);
    mockGetActiveVersion.mockImplementation(
      async (category: string) => (category === "home-overview" ? "v1" : "v9")
    );
    mockGetSectionActiveVersion.mockResolvedValue("v1");
    mockGetCardPoolSignature.mockResolvedValue("none");
    mockHasGeneratedDeepDive.mockResolvedValue(true);
    mockGetDeepDiveGenerationState.mockResolvedValue({
      status: "ready",
      updatedAtUtc: "2026-03-05T00:00:00.000Z",
      completedAtUtc: "2026-03-05T00:00:00.000Z",
      version: "v1",
    });
    mockGetSectionData.mockResolvedValue(null);
    mockGetCardPool.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    invalidateHubSectionsCache("all");
  });

  it("preserves normalized image evidence while restoring canonical proof summaries", async () => {
    const canonicalSection: HomeTrendSection = {
      id: "sustained-themes",
      title: "Sustained Themes",
      subtitle: "Generated test section",
      variant: "default",
      trends: [
        {
          title: "Treatment Beauty Everywhere",
          description: "Treatment trend description.",
          source: "Theme Synthesis",
          sourceUrl: undefined,
          imageUrl: "https://example.com/rejected-primary.avif",
          imageAlt: "Treatment Beauty Everywhere",
          slug: "treatment-beauty-everywhere",
          citationUrls: undefined,
          alternativeImages: [
            {
              imageUrl: "https://example.com/rejected-primary.avif",
              originUrl: "https://example.com/source",
              provider: "citation-meta",
            },
          ],
          proofSummary: [
            {
              type: "evidence",
              claim: "Canonical proof should be retained.",
              source: "Canonical Source",
              timestamp: "2026-05-08",
            },
          ],
        },
        {
          title: "AVIF Alternative Only",
          description: "Trend with filtered alternatives.",
          source: "Canonical Source",
          sourceUrl: "https://example.com/source",
          imageUrl: "https://example.com/primary.jpg",
          imageAlt: "AVIF Alternative Only",
          slug: "avif-alternative-only",
          alternativeImages: [
            {
              imageUrl: "https://example.com/alt.avif",
              originUrl: "https://example.com/source",
              provider: "citation-meta",
            },
          ],
        },
      ],
    };
    const verifiedImage =
      "https://www.spacenk.com/on/demandware.static/-/Library-Sites-spacenk-global/default/dw3fcee63e/dedcool-mineral-milk-perfume-space-nk.jpg";
    const verifiedSource =
      "https://www.spacenk.com/uk/bath-body/body-moisturiser-oils/body-lotion/urea-5-body-serum-MUK200056648.html";

    mockGetSectionData.mockImplementation(async (sectionId: string) =>
      sectionId === "sustained-themes" ? { data: canonicalSection } : null
    );
    mockNormalizeDashboardForRender.mockImplementation((data: HomeData) =>
      data.map((section) => ({
        ...section,
        trends: section.trends.map((trend) => {
          if (trend.slug === "treatment-beauty-everywhere") {
            return {
              ...trend,
              source: "Space NK",
              sourceUrl: verifiedSource,
              imageUrl: verifiedImage,
              citationUrls: [verifiedSource],
              alternativeImages: [
                {
                  imageUrl: verifiedImage,
                  originUrl: verifiedSource,
                  provider: "verified-image-quality-primary",
                },
              ],
            };
          }
          if (trend.slug === "avif-alternative-only") {
            return {
              ...trend,
              alternativeImages: [],
            };
          }
          return trend;
        }),
      }))
    );

    const sections = await getHomeHubSections();
    const treatment = sections
      .flatMap((section) => section.trends)
      .find((trend) => trend.slug === "treatment-beauty-everywhere");
    const avifAlternativeOnly = sections
      .flatMap((section) => section.trends)
      .find((trend) => trend.slug === "avif-alternative-only");

    expect(treatment?.imageUrl).toBe(verifiedImage);
    expect(treatment?.source).toBe("Space NK");
    expect(treatment?.sourceUrl).toBe(verifiedSource);
    expect(treatment?.citationUrls).toEqual([verifiedSource]);
    expect(treatment?.alternativeImages).toEqual([
      {
        imageUrl: verifiedImage,
        originUrl: verifiedSource,
        provider: "verified-image-quality-primary",
      },
    ]);
    expect(treatment?.proofSummary?.[0]?.claim).toBe(
      "Canonical proof should be retained."
    );
    expect(avifAlternativeOnly?.alternativeImages).toEqual([]);
  });

  it("caches home hub sections within TTL", async () => {
    await getHomeHubSections();
    await getHomeHubSections();

    expect(mockNormalizeDashboardForRender).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(5 * 60_000 + 1);
    await getHomeHubSections();

    expect(mockNormalizeDashboardForRender).toHaveBeenCalledTimes(2);
  });

  it("invalidating home cache also invalidates beauty cache", async () => {
    await getBeautyHubSections();
    await getBeautyHubSections();

    // First beauty build computes both home and beauty.
    expect(mockNormalizeDashboardForRender).toHaveBeenCalledTimes(2);

    invalidateHubSectionsCache("home");
    await getBeautyHubSections();

    // Rebuild both home and beauty after home invalidation.
    expect(mockNormalizeDashboardForRender).toHaveBeenCalledTimes(4);
  });

  it("attaches per-trend deep-dive availability on returned sections", async () => {
    const makeGeneratedSection = (sectionId: string): HomeTrendSection => ({
      id: sectionId,
      title: sectionId,
      subtitle: "Generated test section",
      variant: "default",
      trends: [
        {
          title: "Pending Trend",
          description: "Pending trend description.",
          source: "Dwell",
          imageUrl: "https://example.com/pending.jpg",
          imageAlt: "Pending trend",
          slug: "pending-trend",
        },
        {
          title: "Ready Trend",
          description: "Ready trend description.",
          source: "Stylist",
          imageUrl: "https://example.com/ready.jpg",
          imageAlt: "Ready trend",
          slug: "ready-trend",
        },
      ],
    });
    mockGetSectionData.mockImplementation(async (sectionId: string) => ({
      data: makeGeneratedSection(sectionId),
    }));
    const statusBySlug = new Map<string, "pending" | "ready">();
    mockGetDeepDiveGenerationState.mockImplementation(
      async (_category: string, slug: string) => {
        if (!statusBySlug.has(slug)) {
          statusBySlug.set(slug, statusBySlug.size === 0 ? "pending" : "ready");
        }
        const status = statusBySlug.get(slug);
        return {
          status,
          updatedAtUtc: "2026-03-05T00:00:00.000Z",
          completedAtUtc: "2026-03-05T00:00:00.000Z",
          version: status === "ready" ? "v1" : undefined,
        };
      }
    );
    const sections = await getHomeHubSections();
    const slugs = sections.flatMap((section) => section.trends.map((trend) => trend.slug));
    expect(mockGetDeepDiveGenerationState).toHaveBeenCalledTimes(new Set(slugs).size);
    const readyValues = sections.flatMap((section) =>
      section.trends.map((trend) => trend.hasGeneratedDeepDive)
    );
    expect(readyValues.some((value) => value === false)).toBe(true);
    expect(readyValues.some((value) => value === true)).toBe(true);
    const statuses = sections.flatMap((section) =>
      section.trends.map((trend) => trend.deepDiveStatus)
    );
    expect(statuses.every((status) => typeof status === "string")).toBe(true);
  });

  it("busts stale home cache when section active version changes", async () => {
    await getHomeHubSections();
    await getHomeHubSections();
    expect(mockNormalizeDashboardForRender).toHaveBeenCalledTimes(1);

    mockGetSectionActiveVersion.mockResolvedValueOnce("v2");
    await getHomeHubSections();

    expect(mockNormalizeDashboardForRender).toHaveBeenCalledTimes(2);
  });
});
