import { describe, it, expect } from "vitest";
import { runQualityChecks } from "../quality-checks";
import type { HomeData } from "@/types/home";
import seedData from "@/data/seed/home-trends.json";

function makeTrend(overrides = {}) {
  return {
    title: "Test Trend",
    description: "A test description that is long enough to pass checks.",
    source: "WGSN",
    imageUrl: "https://lh3.googleusercontent.com/aida-public/test.jpg",
    imageAlt: "Test image",
    slug: "test-trend",
    ...overrides,
  };
}

function makeSection(overrides = {}) {
  return {
    id: "test",
    title: "Test Section",
    subtitle: "Test subtitle",
    variant: "default" as const,
    trends: Array.from({ length: 6 }, (_, i) =>
      makeTrend({ title: `Trend ${i + 1}`, slug: `trend-${i + 1}` })
    ),
    ...overrides,
  };
}

function makeValidData(): HomeData {
  return [
    makeSection({ id: "sustained", variant: "default" }),
    makeSection({
      id: "emerging",
      variant: "default",
      trends: Array.from({ length: 6 }, (_, i) =>
        makeTrend({
          title: `Emerging ${i + 1}`,
          slug: `emerging-${i + 1}`,
        })
      ),
    }),
    makeSection({
      id: "point-in-time",
      variant: "tinted",
      trends: Array.from({ length: 6 }, (_, i) =>
        makeTrend({
          title: `Point ${i + 1}`,
          slug: `point-${i + 1}`,
        })
      ),
    }),
    makeSection({
      id: "mindset",
      variant: "mindset",
      trends: Array.from({ length: 6 }, (_, i) =>
        makeTrend({
          title: `Mindset ${i + 1}`,
          slug: `mindset-${i + 1}`,
          badge: "Trending",
        })
      ),
    }),
    makeSection({
      id: "retailer",
      variant: "retailer",
      trends: Array.from({ length: 6 }, (_, i) =>
        makeTrend({
          title: `Retailer ${i + 1}`,
          slug: `retailer-${i + 1}`,
          quote: "A quote",
          status: "Growing",
        })
      ),
    }),
  ];
}

describe("runQualityChecks", () => {
  it("returns perfect score for well-formed data", () => {
    const data = makeValidData();
    const report = runQualityChecks(data);
    expect(report.passed).toBe(true);
    expect(report.score).toBe(100);
    expect(report.issues.filter((i) => i.severity === "error")).toHaveLength(0);
  });

  it("seed data passes all checks", () => {
    const report = runQualityChecks(seedData as HomeData);
    expect(report.passed).toBe(true);
    // Seed data may have warnings (e.g., enriched fields missing) but no errors
    expect(report.issues.filter((i) => i.severity === "error")).toHaveLength(0);
  });

  it("flags placeholder.co URLs as errors", () => {
    const data = makeValidData();
    data[0].trends[0].imageUrl = "https://placeholder.co/600x400";
    const report = runQualityChecks(data);
    expect(report.passed).toBe(false);
    const placeholderIssues = report.issues.filter(
      (i) => i.message.includes("Placeholder URL")
    );
    expect(placeholderIssues).toHaveLength(1);
    expect(placeholderIssues[0].severity).toBe("error");
  });

  it("reports non-whitelisted image domains as info", () => {
    const data = makeValidData();
    data[0].trends[0].imageUrl = "https://unknown-domain.com/image.jpg";
    const report = runQualityChecks(data);
    const domainInfos = report.issues.filter(
      (i) => i.message.includes("non-whitelisted domain")
    );
    expect(domainInfos).toHaveLength(1);
    expect(domainInfos[0].severity).toBe("info");
  });

  it("warns about external URLs not using HTTPS", () => {
    const data = makeValidData();
    data[0].trends[0].imageUrl = "http://example.com/image.jpg";
    const report = runQualityChecks(data);
    const httpsWarnings = report.issues.filter(
      (i) => i.message.includes("not using HTTPS")
    );
    expect(httpsWarnings).toHaveLength(1);
    expect(httpsWarnings[0].severity).toBe("warning");
  });

  it("accepts local image paths", () => {
    const data = makeValidData();
    data[0].trends[0].imageUrl = "/images/generated/test.jpg";
    const report = runQualityChecks(data);
    const imageIssues = report.issues.filter(
      (i) =>
        i.trend === data[0].trends[0].title && i.field === "imageUrl"
    );
    expect(imageIssues).toHaveLength(0);
  });

  it("flags too-short descriptions", () => {
    const data = makeValidData();
    data[0].trends[0].description = "Short";
    const report = runQualityChecks(data);
    const descIssues = report.issues.filter(
      (i) => i.message.includes("too short")
    );
    expect(descIssues).toHaveLength(1);
    expect(descIssues[0].severity).toBe("error");
  });

  it("warns about too-long descriptions", () => {
    const data = makeValidData();
    data[0].trends[0].description = "A".repeat(301);
    const report = runQualityChecks(data);
    const descIssues = report.issues.filter(
      (i) => i.message.includes("too long")
    );
    expect(descIssues).toHaveLength(1);
    expect(descIssues[0].severity).toBe("warning");
  });

  it("warns about missing badge on mindset trends", () => {
    const data = makeValidData();
    // Remove badge from first mindset trend
    delete (data[3].trends[0] as unknown as Record<string, unknown>).badge;
    const report = runQualityChecks(data);
    const badgeIssues = report.issues.filter(
      (i) => i.message.includes("missing badge")
    );
    expect(badgeIssues).toHaveLength(1);
  });

  it("warns about missing quote/status on retailer trends", () => {
    const data = makeValidData();
    delete (data[4].trends[0] as unknown as Record<string, unknown>).quote;
    delete (data[4].trends[0] as unknown as Record<string, unknown>).status;
    const report = runQualityChecks(data);
    const retailerIssues = report.issues.filter(
      (i) =>
        i.message.includes("missing quote") ||
        i.message.includes("missing status")
    );
    expect(retailerIssues).toHaveLength(2);
  });

  it("flags duplicate trend titles", () => {
    const data = makeValidData();
    data[0].trends[0].title = data[1].trends[0].title;
    data[0].trends[0].slug = "unique-slug-override";
    const report = runQualityChecks(data);
    const dupIssues = report.issues.filter(
      (i) => i.message.includes("Duplicate trend title")
    );
    expect(dupIssues).toHaveLength(1);
    expect(dupIssues[0].severity).toBe("error");
  });

  it("flags invalid slug format", () => {
    const data = makeValidData();
    data[0].trends[0].slug = "Not Kebab Case";
    const report = runQualityChecks(data);
    const slugIssues = report.issues.filter(
      (i) => i.message.includes("not kebab-case")
    );
    expect(slugIssues).toHaveLength(1);
  });

  it("flags duplicate slugs", () => {
    const data = makeValidData();
    data[0].trends[0].slug = data[1].trends[0].slug;
    const report = runQualityChecks(data);
    const dupSlugIssues = report.issues.filter(
      (i) => i.message.includes("Duplicate slug")
    );
    expect(dupSlugIssues).toHaveLength(1);
  });

  it("flags wrong section count", () => {
    const data = makeValidData();
    data.pop(); // Remove one section
    const report = runQualityChecks(data);
    const structIssues = report.issues.filter(
      (i) => i.message.includes("Expected 5 sections")
    );
    expect(structIssues).toHaveLength(1);
  });

  it("flags wrong trend count per section", () => {
    const data = makeValidData();
    data[0].trends.pop(); // Remove one trend
    const report = runQualityChecks(data);
    const trendCountIssues = report.issues.filter(
      (i) => i.message.includes("Expected 6 trends")
    );
    expect(trendCountIssues).toHaveLength(1);
  });

  it("calculates score correctly: 10 per error, 3 per warning", () => {
    const data = makeValidData();
    // Add 2 errors (placeholder URLs)
    data[0].trends[0].imageUrl = "https://placeholder.co/600x400";
    data[0].trends[1].imageUrl = "https://placeholder.co/600x400";
    // The placeholder URLs also trigger "non-whitelisted" info (not scored)
    const report = runQualityChecks(data);
    const errors = report.issues.filter((i) => i.severity === "error").length;
    const warnings = report.issues.filter(
      (i) => i.severity === "warning"
    ).length;
    expect(report.score).toBe(Math.max(0, 100 - errors * 10 - warnings * 3));
  });

  it("reports enriched field coverage as info", () => {
    const data = makeValidData();
    const report = runQualityChecks(data);
    const infoIssues = report.issues.filter(
      (i) => i.severity === "info" && i.message.includes("enriched fields")
    );
    // All enriched fields are empty in our test data
    expect(infoIssues).toHaveLength(1);
  });
});
