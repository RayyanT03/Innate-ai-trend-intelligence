import { describe, expect, it } from "vitest";
import type { HomeTrend } from "@/types/home";
import {
  collectPrimarySourceCandidates,
  getCanonicalEvidenceUrls,
  mergeHydratedMediaPreservingCanonicalEvidence,
  normalizeWeakPrimaryTrend,
} from "@/lib/trend-pipeline/providers/home-sustained-postprocess";

function createTrend(overrides: Partial<HomeTrend> = {}): HomeTrend {
  return {
    title: "New Craft Artisanal Domesticity",
    description: "A craft-led interiors trend.",
    source: "Homes & Gardens",
    imageUrl: "https://example.com/missing-image.jpg",
    imageAlt: "trend visual",
    slug: "new-craft-artisanal-domesticity",
    sourceUrl: "https://www.homesandgardens.com/interior-design/modern-artisan-decor",
    citationUrls: [
      "https://www.homesandgardens.com/interior-design/modern-artisan-decor",
      "https://www.homesandgardens.com/interior-design/imperfect-interiors-trend",
      "https://www.watg.com/interior-design-trends-2026-authenticity-resonance-and-resilience/",
    ],
    alternativeImages: [
      {
        imageUrl: "https://www.homesandgardens.com/images/hero.jpg",
        originUrl:
          "https://www.homesandgardens.com/interior-design/modern-artisan-decor",
        provider: "claude-agent-sdk",
      },
    ],
    whyItMatters: "Relevant for vessel design.",
    retailerLens: [],
    horizon: "2026-2028",
    confidence: "High",
    proofSummary: [],
    notesForDeepDive: "notes",
    rankWithinCategory: 1,
    ...overrides,
  };
}

describe("Home sustained canonical evidence preservation", () => {
  it("collects canonical evidence URLs without alternative image origins", () => {
    const trend = createTrend({
      alternativeImages: [
        {
          imageUrl: "https://images.example.com/noncanonical.jpg",
          originUrl: "https://www.dwell.com/article/non-canonical-origin",
          provider: "perplexity",
        },
      ],
    });

    expect(getCanonicalEvidenceUrls(trend)).toEqual([
      "https://www.homesandgardens.com/interior-design/modern-artisan-decor",
      "https://www.homesandgardens.com/interior-design/imperfect-interiors-trend",
      "https://www.watg.com/interior-design-trends-2026-authenticity-resonance-and-resilience/",
    ]);
    expect(collectPrimarySourceCandidates(trend)).toEqual(
      getCanonicalEvidenceUrls(trend)
    );
  });

  it("merges hydrated media without replacing canonical evidence", () => {
    const canonicalTrend = createTrend();
    const hydratedTrend = createTrend({
      source: "Glassette",
      sourceUrl: "https://www.glassette.com/discover/the-edited-space/2026-interior-trends",
      citationUrls: [
        "https://www.glassette.com/discover/the-edited-space/2026-interior-trends",
        "https://www.dwell.com/article/non-canonical-origin",
      ],
      imageUrl: "https://images.example.com/canonical-hero.jpg",
      alternativeImages: [
        {
          imageUrl: "https://images.example.com/noncanonical.jpg",
          originUrl: "https://www.dwell.com/article/non-canonical-origin",
          provider: "perplexity",
        },
        {
          imageUrl: "https://images.example.com/canonical-hero.jpg",
          originUrl:
            "https://www.homesandgardens.com/interior-design/imperfect-interiors-trend",
          provider: "perplexity",
        },
      ],
    });

    const merged = mergeHydratedMediaPreservingCanonicalEvidence(
      canonicalTrend,
      hydratedTrend
    );

    expect(merged.source).toBe("Homes & Gardens");
    expect(merged.sourceUrl).toBe(
      "https://www.homesandgardens.com/interior-design/modern-artisan-decor"
    );
    expect(merged.citationUrls).toEqual(canonicalTrend.citationUrls);
    expect(merged.imageUrl).toBe("https://images.example.com/canonical-hero.jpg");
    expect(merged.alternativeImages).toEqual([
      {
        imageUrl: "https://images.example.com/canonical-hero.jpg",
        originUrl:
          "https://www.homesandgardens.com/interior-design/imperfect-interiors-trend",
        provider: "perplexity",
      },
      {
        imageUrl: "https://www.homesandgardens.com/images/hero.jpg",
        originUrl:
          "https://www.homesandgardens.com/interior-design/modern-artisan-decor",
        provider: "claude-agent-sdk",
      },
    ]);
  });

  it("can preserve beauty and fragrance citation images for Home Agent category runs", () => {
    const canonicalTrend = createTrend({
      title: "Quiet Luxury Skin Musk",
      source: "BeautyMatter",
      sourceUrl: "https://beautymatter.com/articles/the-fragrance-trends-set-to-define-2026",
      citationUrls: [
        "https://beautymatter.com/articles/the-fragrance-trends-set-to-define-2026",
        "https://www.whowhatwear.com/beauty/fragrance/best-skin-scents-for-women",
        "https://www.beautyindependent.com/in-out-fragrance-year/",
        "https://www.beautyindependent.com/what-next-fragrance-2026/",
      ],
      alternativeImages: [
        {
          imageUrl:
            "https://beautymatter.com/uploads/2026/01/seo/qLpkfsb09OAoul1LvweVgvT2nFvbTiS4CW7oOpYH.jpg",
          originUrl:
            "https://beautymatter.com/articles/the-fragrance-trends-set-to-define-2026",
          provider: "claude-agent-sdk",
        },
        {
          imageUrl:
            "https://cdn.mos.cms.futurecdn.net/gz5KfmBAnTbY7WD7DnvYUT-1920-80.jpg",
          originUrl:
            "https://www.whowhatwear.com/beauty/fragrance/best-skin-scents-for-women",
          provider: "claude-agent-sdk",
        },
        {
          imageUrl:
            "https://cdn.mos.cms.futurecdn.net/TUDC7T9iE74Sw2HeVqLC6o.jpg",
          originUrl:
            "https://www.whowhatwear.com/beauty/fragrance/best-skin-scents-for-women",
          provider: "claude-agent-sdk",
        },
        {
          imageUrl:
            "https://www.beautyindependent.com/wp-content/uploads/2025/01/Lake-Skye-trends-1440x1000.jpeg",
          originUrl: "https://www.beautyindependent.com/in-out-fragrance-year/",
          provider: "claude-agent-sdk",
        },
        {
          imageUrl:
            "https://www.beautyindependent.com/wp-content/uploads/2025/12/Discotheque-fragrance-trends-scaled.jpg",
          originUrl:
            "https://www.beautyindependent.com/what-next-fragrance-2026/",
          provider: "claude-agent-sdk",
        },
      ],
      imageUrl:
        "https://beautymatter.com/uploads/2026/01/seo/qLpkfsb09OAoul1LvweVgvT2nFvbTiS4CW7oOpYH.jpg",
    });

    const merged = mergeHydratedMediaPreservingCanonicalEvidence(
      canonicalTrend,
      canonicalTrend,
      { allowCrossCategoryEvidence: true }
    );

    expect(getCanonicalEvidenceUrls(canonicalTrend, {
      allowCrossCategoryEvidence: true,
    })).toEqual(canonicalTrend.citationUrls);
    expect(merged.alternativeImages).toHaveLength(5);
    expect(merged.alternativeImages?.map((image) => image.originUrl)).toEqual([
      "https://beautymatter.com/articles/the-fragrance-trends-set-to-define-2026",
      "https://www.whowhatwear.com/beauty/fragrance/best-skin-scents-for-women",
      "https://www.whowhatwear.com/beauty/fragrance/best-skin-scents-for-women",
      "https://www.beautyindependent.com/in-out-fragrance-year/",
      "https://www.beautyindependent.com/what-next-fragrance-2026/",
    ]);
  });

  it("does not restore rejected-primary audit images over a curated fallback", () => {
    const canonicalTrend = createTrend({
      imageUrl: "https://example.com/rejected-primary.jpg",
      alternativeImages: [
        {
          imageUrl: "https://example.com/rejected-primary.jpg",
          originUrl:
            "https://www.homesandgardens.com/interior-design/modern-artisan-decor",
          provider: "rejected-primary-curated-default-used",
        },
      ],
    });
    const hydratedTrend = createTrend({
      imageUrl: "/images/defaults/innate-home-fallback-01.svg",
      alternativeImages: [
        {
          imageUrl: "https://example.com/rejected-primary.jpg",
          originUrl:
            "https://www.homesandgardens.com/interior-design/modern-artisan-decor",
          provider: "rejected-primary-curated-default-used",
        },
      ],
    });

    const merged = mergeHydratedMediaPreservingCanonicalEvidence(
      canonicalTrend,
      hydratedTrend
    );

    expect(merged.imageUrl).toBe("/images/defaults/innate-home-fallback-01.svg");
    expect(merged.alternativeImages?.[0]).toMatchObject({
      imageUrl: "https://example.com/rejected-primary.jpg",
      provider: "rejected-primary-curated-default-used",
    });
  });

  it("skips rejected-primary audit alternatives when weak primary normalization promotes an image", () => {
    const trend = createTrend({
      imageUrl: "https://example.com/missing-image.jpg",
      alternativeImages: [
        {
          imageUrl: "https://example.com/rejected-primary.jpg",
          originUrl:
            "https://www.homesandgardens.com/interior-design/modern-artisan-decor",
          provider: "rejected-primary",
        },
        {
          imageUrl: "https://example.com/usable.jpg",
          originUrl:
            "https://www.homesandgardens.com/interior-design/imperfect-interiors-trend",
          provider: "perplexity",
        },
      ],
    });

    expect(normalizeWeakPrimaryTrend(trend).imageUrl).toBe(
      "https://example.com/usable.jpg"
    );
  });

  it("promotes a usable alternative image when the current primary is text-heavy or unusable", () => {
    const sanctuary = createTrend({
      title: "Sanctuary Rituals",
      source: "Trend Bible",
      sourceUrl:
        "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/",
      imageUrl:
        "https://trend-bible.s3.eu-west-2.amazonaws.com/wp-content/uploads/2023/12/15105128/The-Big-Picture-2026-Covers-Home-and-Interiors.jpg",
      citationUrls: [
        "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/",
        "https://www.trendbible.com/wellness-trends-the-great-rest-revolution/",
      ],
      alternativeImages: [
        {
          imageUrl:
            "https://trend-bible.s3.eu-west-2.amazonaws.com/wp-content/uploads/2023/12/15105128/The-Big-Picture-2026-Covers-Home-and-Interiors.jpg",
          originUrl:
            "https://www.trendbible.com/the-big-picture-2026-macro-trends-report-home-interiors/",
          provider: "citation-meta",
        },
        {
          imageUrl:
            "https://trend-bible.s3.eu-west-2.amazonaws.com/wp-content/uploads/2023/06/08143906/Ron-Lack-Pexels.jpg",
          originUrl:
            "https://www.trendbible.com/wellness-trends-the-great-rest-revolution/",
          provider: "citation-meta",
        },
      ],
    });

    const heritage = createTrend({
      title: "Heritage Maximalism",
      source: "Maison&Objet",
      sourceUrl:
        "https://www.maison-objet.com/en/paris/magazine/deco-trends/past-reveals-future-a-revisited-memory",
      imageUrl:
        "https://hips.hearstapps.com/hmg-prod/images/17-68d28187415e4.jpg?resize=640:*",
      citationUrls: [
        "https://www.maison-objet.com/en/paris/magazine/deco-trends/past-reveals-future-a-revisited-memory",
        "https://www.wallpaper.com/design-interiors/colour-trends-2026",
      ],
      alternativeImages: [
        {
          imageUrl:
            "https://www.stylist.co.uk/_next/image?url=https%3A%2F%2Fmedia.stylist.co.uk%2Fapp%2Fuploads%2F2026%2F03%2Fcover_plus_xxx_applenews_72dpi.jpg&w=256&q=85",
          originUrl:
            "https://www.stylist.co.uk/home/nostalgia-core-retro-interiors-trend/1030546",
          provider: "citation-meta",
        },
        {
          imageUrl:
            "https://cdn.mos.cms.futurecdn.net/h2PBx2KhGVLUMhzhxAovtR-1920-80.jpg",
          originUrl:
            "https://www.wallpaper.com/design-interiors/colour-trends-2026",
          provider: "citation-meta",
        },
      ],
    });

    expect(normalizeWeakPrimaryTrend(sanctuary).imageUrl).toBe(
      "https://trend-bible.s3.eu-west-2.amazonaws.com/wp-content/uploads/2023/06/08143906/Ron-Lack-Pexels.jpg"
    );
    expect(normalizeWeakPrimaryTrend(heritage).imageUrl).toBe(
      "https://hips.hearstapps.com/hmg-prod/images/17-68d28187415e4.jpg?resize=640:*"
    );
  });
});
