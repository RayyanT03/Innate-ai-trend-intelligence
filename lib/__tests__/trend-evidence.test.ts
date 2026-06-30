import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrendGenerationPolicy } from "@/lib/trend-policies";

const ORIGINAL_ENV = {
  TREND_EVIDENCE_CACHE_ROOT: process.env.TREND_EVIDENCE_CACHE_ROOT,
  TREND_EVIDENCE_DB_PATH: process.env.TREND_EVIDENCE_DB_PATH,
  TREND_EVIDENCE_REQUEST_ROOT: process.env.TREND_EVIDENCE_REQUEST_ROOT,
  TREND_EVIDENCE_COLLECTED_ROOT: process.env.TREND_EVIDENCE_COLLECTED_ROOT,
};

function writeArticleRun(
  rootDir: string,
  slug: string,
  runId: string,
  records: Array<Record<string, unknown>>
): void {
  const runDir = path.join(rootDir, slug, "runs", runId);
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(
    path.join(runDir, "articles.jsonl"),
    `${records.map((record) => JSON.stringify(record)).join("\n")}\n`,
    "utf8"
  );
}

function buildPolicy(
  overrides?: Partial<TrendGenerationPolicy>
): TrendGenerationPolicy {
  return {
    surface: "hub",
    category: "home-overview",
    sourceCategory: "home",
    sectionKey: "emerging-test",
    retrievalMode: "scraped",
    lookback: {
      unit: "month",
      value: 12,
    },
    freshnessMaxAgeDays: 45,
    defaultSourceGroups: ["magazines"],
    usagePolicySections: ["design_signals", "lifestyle_signals"],
    minArticleCount: 2,
    minDistinctSources: 1,
    minCitationsPerTrend: 2,
    articleSelectionLimit: 50,
    initialEvidencePerTrend: 4,
    finalEvidencePerTrend: 6,
    autoRefreshOnInsufficient: false,
    refreshProfile: "3m_append",
    refreshMaxSources: 4,
    ...overrides,
  };
}

function isoDaysAgo(days: number): string {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString();
}

describe("trend evidence index", () => {
  let tempRoot = "";

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "trend-evidence-test-"));
    process.env.TREND_EVIDENCE_CACHE_ROOT = path.join(tempRoot, "cache");
    process.env.TREND_EVIDENCE_DB_PATH = path.join(
      tempRoot,
      "cache",
      "trend-evidence.sqlite"
    );
    process.env.TREND_EVIDENCE_REQUEST_ROOT = path.join(tempRoot, "requests");
    process.env.TREND_EVIDENCE_COLLECTED_ROOT = path.join(tempRoot, "collected");
  });

  afterEach(() => {
    vi.resetModules();
    process.env.TREND_EVIDENCE_CACHE_ROOT = ORIGINAL_ENV.TREND_EVIDENCE_CACHE_ROOT;
    process.env.TREND_EVIDENCE_DB_PATH = ORIGINAL_ENV.TREND_EVIDENCE_DB_PATH;
    process.env.TREND_EVIDENCE_REQUEST_ROOT = ORIGINAL_ENV.TREND_EVIDENCE_REQUEST_ROOT;
    process.env.TREND_EVIDENCE_COLLECTED_ROOT =
      ORIGINAL_ENV.TREND_EVIDENCE_COLLECTED_ROOT;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it("builds a deduped SQLite evidence index and supports preflight/search", async () => {
    const collectedRoot = process.env.TREND_EVIDENCE_COLLECTED_ROOT as string;
    writeArticleRun(collectedRoot, "dwell", "run-a", [
      {
        article_url: "https://www.dwell.com/article/scented-interiors",
        source_name: "Dwell",
        source_category: "home",
        title: "Scented interiors are shaping modern homes",
        description: "Fragrance-forward rooms are gaining momentum.",
        text: "Fragrance layering and scent zoning are recurring in home coverage.",
        published_at: isoDaysAgo(8),
        image_urls: ["https://images.example/dwell-1.jpg"],
        source_url: "https://www.dwell.com",
        listing_url: "https://www.dwell.com/articles",
        run_id: "run-a",
      },
    ]);
    writeArticleRun(collectedRoot, "dwell", "run-b", [
      {
        article_url: "https://www.dwell.com/article/scented-interiors",
        source_name: "Dwell",
        source_category: "home",
        title: "Scented interiors are shaping modern homes",
        description: "Fragrance-forward rooms are gaining momentum.",
        text: "Fragrance layering, ambient rituals, and scent zoning remain strong signals.",
        published_at: isoDaysAgo(8),
        image_urls: ["https://images.example/dwell-2.jpg"],
        source_url: "https://www.dwell.com",
        listing_url: "https://www.dwell.com/articles",
        run_id: "run-b",
      },
    ]);
    writeArticleRun(collectedRoot, "stylist", "run-a", [
      {
        article_url: "https://www.stylist.co.uk/life/spring-fragrance-trends",
        source_name: "Stylist",
        source_category: "home",
        title: "Spring fragrance rituals are becoming more layered",
        description: "Homes are embracing softer daily rituals.",
        text: "Editors are linking spring refresh rituals with layered home fragrance moments.",
        published_at: isoDaysAgo(7),
        image_urls: ["https://images.example/stylist-1.jpg"],
        source_url: "https://www.stylist.co.uk",
        listing_url: "https://www.stylist.co.uk/life",
        run_id: "run-a",
      },
    ]);

    const trendEvidence = await import("@/lib/trend-evidence");
    const policy = buildPolicy();

    const index = await trendEvidence.ensureTrendEvidenceIndex({ force: true });
    expect(index.articleCount).toBe(2);
    expect(fs.existsSync(index.dbPath)).toBe(true);

    const preflight = await trendEvidence.getEvidencePreflight(policy);
    expect(preflight.sufficient).toBe(true);
    expect(preflight.articleCount).toBe(2);
    expect(preflight.distinctSourceCount).toBe(2);
    expect(preflight.missingRequiredSources).toEqual([]);

    const metadata = await trendEvidence.getFilteredArticleMetadata(policy);
    expect(metadata).toHaveLength(2);
    expect(metadata[0]?.sourceName).toBe("Dwell");
    expect(metadata[0]?.weight).toBe(5);

    const results = await trendEvidence.searchArticlesByTerms(
      policy,
      ["scent zoning", "fragrance rituals"],
      5
    );
    expect(results.length).toBeGreaterThan(0);
    expect(results[0]?.imageUrls).toContain("https://images.example/dwell-1.jpg");
    expect(results[0]?.imageUrls).toContain("https://images.example/dwell-2.jpg");

    const snippet = trendEvidence.extractRelevantSnippet(results[0], [
      "scent zoning",
    ]);
    expect(snippet.toLowerCase()).toContain("scent zoning");
  });

  it("supports uncapped metadata sweeps and strict AND term matching", async () => {
    const collectedRoot = process.env.TREND_EVIDENCE_COLLECTED_ROOT as string;
    writeArticleRun(collectedRoot, "dwell", "run-a", [
      {
        article_url: "https://www.dwell.com/article/layered-fragrance-rituals",
        source_name: "Dwell",
        source_category: "home",
        title: "Layered fragrance rituals for spring homes",
        description: "Layered fragrance rituals are defining the season.",
        text: "Layered fragrance rituals and scent zoning are shaping spring homes.",
        published_at: isoDaysAgo(6),
        image_urls: ["https://images.example/dwell-layered.jpg"],
        source_url: "https://www.dwell.com",
        listing_url: "https://www.dwell.com/articles",
        run_id: "run-a",
      },
      {
        article_url: "https://www.dwell.com/article/spring-homes",
        source_name: "Dwell",
        source_category: "home",
        title: "Spring homes",
        description: "Spring rituals are arriving.",
        text: "Spring rituals and home refresh are everywhere.",
        published_at: isoDaysAgo(5),
        image_urls: ["https://images.example/dwell-spring.jpg"],
        source_url: "https://www.dwell.com",
        listing_url: "https://www.dwell.com/articles",
        run_id: "run-a",
      },
    ]);
    writeArticleRun(collectedRoot, "stylist", "run-a", [
      {
        article_url: "https://www.stylist.co.uk/life/layered-home-fragrance",
        source_name: "Stylist",
        source_category: "home",
        title: "Layered home fragrance",
        description: "Layered fragrance is trending at home.",
        text: "Layered fragrance ideas are rising, but this piece stays focused on scent mood boards.",
        published_at: isoDaysAgo(4),
        image_urls: ["https://images.example/stylist-layered.jpg"],
        source_url: "https://www.stylist.co.uk",
        listing_url: "https://www.stylist.co.uk/life",
        run_id: "run-a",
      },
    ]);

    const trendEvidence = await import("@/lib/trend-evidence");
    const policy = buildPolicy({
      articleSelectionLimit: 1,
      minArticleCount: 1,
      minDistinctSources: 1,
    });

    await trendEvidence.ensureTrendEvidenceIndex({ force: true });
    const cappedMetadata = await trendEvidence.getFilteredArticleMetadata(policy);
    const fullMetadata = await trendEvidence.getFilteredArticleMetadata(policy, {
      balanceLimit: 0,
      selectionLimit: 0,
    });
    const strictResults = await trendEvidence.searchArticlesByTerms(
      policy,
      ["layered", "fragrance", "rituals"],
      5,
      { matchMode: "and" }
    );
    const looseResults = await trendEvidence.searchArticlesByTerms(
      policy,
      ["layered", "fragrance", "rituals"],
      5,
      { matchMode: "or" }
    );

    expect(cappedMetadata).toHaveLength(1);
    expect(fullMetadata).toHaveLength(3);
    expect(strictResults).toHaveLength(1);
    expect(strictResults[0]?.articleUrl).toContain("layered-fragrance-rituals");
    expect(looseResults.length).toBeGreaterThan(strictResults.length);
  });

  it("can disable weak search fallback when a caller needs only relevance-qualified evidence", async () => {
    const collectedRoot = process.env.TREND_EVIDENCE_COLLECTED_ROOT as string;
    writeArticleRun(collectedRoot, "dwell", "run-a", [
      {
        article_url: "https://www.dwell.com/article/why-in-person-markets-supercharge-merchandising",
        source_name: "Dwell",
        source_category: "home",
        title: "Why In-Person Markets Supercharge Merchandising",
        description: "Independent brands are refining merchandising moments.",
        text: "Merchandising stories are strong, but packaging is not the focus here.",
        published_at: isoDaysAgo(6),
        image_urls: ["https://images.example/dwell-merchandising.jpg"],
        source_url: "https://www.dwell.com",
        listing_url: "https://www.dwell.com/articles",
        run_id: "run-a",
      },
    ]);

    const trendEvidence = await import("@/lib/trend-evidence");
    const policy = buildPolicy({
      minimumRelevanceScore: 999,
      minArticleCount: 1,
    });

    await trendEvidence.ensureTrendEvidenceIndex({ force: true });
    const fallbackResults = await trendEvidence.searchArticlesByTerms(
      policy,
      ["merchandising"],
      12
    );
    const strictResults = await trendEvidence.searchArticlesByTerms(
      policy,
      ["merchandising"],
      12,
      { allowWeakFallback: false }
    );

    expect(fallbackResults).toHaveLength(1);
    expect(strictResults).toHaveLength(0);
  });

  it("flags missing required high-weight sources during preflight", async () => {
    const collectedRoot = process.env.TREND_EVIDENCE_COLLECTED_ROOT as string;
    writeArticleRun(collectedRoot, "stylist", "run-a", [
      {
        article_url: "https://www.stylist.co.uk/life/trend-scan",
        source_name: "Stylist",
        source_category: "home",
        title: "Trend scan",
        description: "A lighter trend scan.",
        text: "Signal only from Stylist.",
        published_at: isoDaysAgo(7),
        image_urls: ["https://images.example/stylist-2.jpg"],
        run_id: "run-a",
      },
    ]);

    const trendEvidence = await import("@/lib/trend-evidence");
    const policy = buildPolicy({
      minArticleCount: 2,
      minDistinctSources: 2,
    });

    await trendEvidence.ensureTrendEvidenceIndex({ force: true });
    const preflight = await trendEvidence.getEvidencePreflight(policy);

    expect(preflight.sufficient).toBe(false);
    expect(preflight.missingRequiredSources).toContain("Dwell");
    expect(preflight.refreshSourceNames[0]).toBe("Dwell");
    expect(preflight.reasons.join(" ")).toContain("missing required sources");
  });

  it("balances the metadata universe before applying the article cap", async () => {
    const collectedRoot = process.env.TREND_EVIDENCE_COLLECTED_ROOT as string;
    writeArticleRun(
      collectedRoot,
      "dwell",
      "run-a",
      Array.from({ length: 6 }, (_, index) => ({
        article_url: `https://www.dwell.com/article/ritual-${index + 1}`,
        source_name: "Dwell",
        source_category: "home",
        title: `Layered fragrance ritual ${index + 1}`,
        description: "Repeated Dwell fragrance signal.",
        text: "Fragrance layering and scent zoning remain strong home signals.",
        published_at: isoDaysAgo(20 - index),
        image_urls: [`https://images.example/dwell-${index + 1}.jpg`],
        source_url: "https://www.dwell.com",
        listing_url: "https://www.dwell.com/articles",
        run_id: "run-a",
      }))
    );
    writeArticleRun(collectedRoot, "stylist", "run-a", [
      {
        article_url: "https://www.stylist.co.uk/life/home-fragrance-shift",
        source_name: "Stylist",
        source_category: "home",
        title: "Home fragrance shift",
        description: "Stylist corroborates the same ritual signal.",
        text: "Layered fragrance and ritual signals are moving into everyday homes.",
        published_at: isoDaysAgo(7),
        image_urls: ["https://images.example/stylist-balanced.jpg"],
        source_url: "https://www.stylist.co.uk",
        listing_url: "https://www.stylist.co.uk/life",
        run_id: "run-a",
      },
    ]);

    const trendEvidence = await import("@/lib/trend-evidence");
    const policy = buildPolicy({
      articleSelectionLimit: 3,
    });

    await trendEvidence.ensureTrendEvidenceIndex({ force: true });
    const metadata = await trendEvidence.getFilteredArticleMetadata(policy);

    expect(metadata).toHaveLength(3);
    expect(new Set(metadata.map((article) => article.sourceName))).toEqual(
      new Set(["Dwell", "Stylist"])
    );
  });

  it("caps overrepresented sources in larger metadata universes", async () => {
    const collectedRoot = process.env.TREND_EVIDENCE_COLLECTED_ROOT as string;
    const makeRecords = (sourceName: string, slug: string) =>
      Array.from({ length: 10 }, (_, index) => ({
        article_url: `https://${slug}.example/article-${index + 1}`,
        source_name: sourceName,
        source_category: "home",
        title: `${sourceName} home signal ${index + 1}`,
        description: "Repeated home signal.",
        text: "Home, decor, interior, and living signals remain strong.",
        published_at: isoDaysAgo(20 - index),
        image_urls: [`https://images.example/${slug}-${index + 1}.jpg`],
        source_url: `https://${slug}.example`,
        listing_url: `https://${slug}.example/articles`,
        run_id: "run-a",
      }));

    writeArticleRun(collectedRoot, "dwell", "run-a", makeRecords("Dwell", "dwell"));
    writeArticleRun(collectedRoot, "stylist", "run-a", makeRecords("Stylist", "stylist"));
    writeArticleRun(collectedRoot, "country-living", "run-a", makeRecords("Country Living", "countryliving"));
    writeArticleRun(
      collectedRoot,
      "architectural-digest",
      "run-a",
      makeRecords("Architectural Digest", "architecturaldigest")
    );
    writeArticleRun(
      collectedRoot,
      "elle-decoration",
      "run-a",
      makeRecords("Elle Decoration", "elledecoration")
    );
    writeArticleRun(
      collectedRoot,
      "house-beautiful",
      "run-a",
      makeRecords("House Beautiful", "housebeautiful")
    );

    const trendEvidence = await import("@/lib/trend-evidence");
    const policy = buildPolicy({
      articleSelectionLimit: 12,
      minArticleCount: 6,
      minDistinctSources: 4,
    });

    await trendEvidence.ensureTrendEvidenceIndex({ force: true });
    const metadata = await trendEvidence.getFilteredArticleMetadata(policy);
    const perSourceCounts = metadata.reduce<Record<string, number>>((acc, article) => {
      acc[article.sourceName] = (acc[article.sourceName] || 0) + 1;
      return acc;
    }, {});

    expect(metadata).toHaveLength(12);
    expect(Object.keys(perSourceCounts).length).toBeGreaterThanOrEqual(4);
    expect(Math.max(...Object.values(perSourceCounts))).toBeLessThanOrEqual(3);
  });

  it("hard-filters source-rule URL mismatches out of the metadata universe", async () => {
    const collectedRoot = process.env.TREND_EVIDENCE_COLLECTED_ROOT as string;
    writeArticleRun(collectedRoot, "mintel", "run-a", [
      {
        article_url: "https://www.mintel.com/insights/beauty-and-personal-care/inside-my-algorithm",
        source_name: "Mintel",
        source_category: "home",
        title: "Inside My Algorithm",
        description: "Beauty article that should be rejected for Home.",
        text: "Beauty signals only.",
        published_at: isoDaysAgo(7),
        image_urls: ["https://images.example/mintel-beauty.jpg"],
        run_id: "run-a",
      },
      {
        article_url: "https://www.mintel.com/insights/household/home-fragrance-rituals",
        source_name: "Mintel",
        source_category: "home",
        title: "Home fragrance rituals",
        description: "Home article that should survive.",
        text: "Home rituals and fragrance moments.",
        published_at: isoDaysAgo(6),
        image_urls: ["https://images.example/mintel-home.jpg"],
        run_id: "run-a",
      },
    ]);

    const trendEvidence = await import("@/lib/trend-evidence");
    const policy = buildPolicy({
      defaultSourceGroups: ["online"],
      minArticleCount: 1,
      minDistinctSources: 1,
      minimumRelevanceScore: 0,
      sourceRules: [
        {
          sourceName: "Mintel",
          includeUrlPatterns: ["/insights/household/"],
          excludeUrlPatterns: ["/insights/beauty-and-personal-care/"],
        },
      ],
    });

    await trendEvidence.ensureTrendEvidenceIndex({ force: true });
    const metadata = await trendEvidence.getFilteredArticleMetadata(policy);

    expect(metadata).toHaveLength(1);
    expect(metadata[0]?.articleUrl).toContain("/insights/household/");
  });
});
