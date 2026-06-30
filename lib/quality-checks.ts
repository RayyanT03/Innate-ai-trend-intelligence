import type { HomeData } from "@/types/home";

export interface QualityIssue {
  severity: "error" | "warning" | "info";
  section?: string;
  trend?: string;
  field?: string;
  message: string;
}

export interface QualityReport {
  score: number;
  issues: QualityIssue[];
  passed: boolean;
}

const WHITELISTED_IMAGE_DOMAINS = [
  "lh3.googleusercontent.com",
  "images.unsplash.com",
  "cdn.shopify.com",
  "i.pinimg.com",
];

/**
 * Run automated quality checks on generated HomeData.
 * Returns a report with score (0-100), issues, and pass/fail.
 */
export function runQualityChecks(data: HomeData): QualityReport {
  const issues: QualityIssue[] = [];

  // Check 1: No placeholder.co URLs
  for (const section of data) {
    for (const trend of section.trends) {
      if (trend.imageUrl.includes("placeholder.co")) {
        issues.push({
          severity: "error",
          section: section.id,
          trend: trend.title,
          field: "imageUrl",
          message: `Placeholder URL found: ${trend.imageUrl}`,
        });
      }
    }
  }

  // Check 2: Image URLs are whitelisted domains or local (info-only — external URLs are expected)
  for (const section of data) {
    for (const trend of section.trends) {
      const url = trend.imageUrl;
      if (url.startsWith("/")) continue; // Local path, OK

      try {
        const parsed = new URL(url);

        // External URLs must use HTTPS
        if (parsed.protocol !== "https:") {
          issues.push({
            severity: "warning",
            section: section.id,
            trend: trend.title,
            field: "imageUrl",
            message: `External image URL not using HTTPS: ${url}`,
          });
        }

        const hostname = parsed.hostname;
        if (!WHITELISTED_IMAGE_DOMAINS.some((d) => hostname.includes(d))) {
          issues.push({
            severity: "info",
            section: section.id,
            trend: trend.title,
            field: "imageUrl",
            message: `Image from non-whitelisted domain: ${hostname}`,
          });
        }
      } catch {
        issues.push({
          severity: "error",
          section: section.id,
          trend: trend.title,
          field: "imageUrl",
          message: `Invalid image URL: ${url}`,
        });
      }
    }
  }

  // Check 3: Description length (10-300 chars)
  for (const section of data) {
    for (const trend of section.trends) {
      const len = trend.description.length;
      if (len < 10) {
        issues.push({
          severity: "error",
          section: section.id,
          trend: trend.title,
          field: "description",
          message: `Description too short (${len} chars, min 10)`,
        });
      } else if (len > 300) {
        issues.push({
          severity: "warning",
          section: section.id,
          trend: trend.title,
          field: "description",
          message: `Description too long (${len} chars, max 300)`,
        });
      }
    }
  }

  // Check 4: Mindset section trends have badge
  for (const section of data) {
    if (section.variant !== "mindset") continue;
    for (const trend of section.trends) {
      if (!trend.badge) {
        issues.push({
          severity: "warning",
          section: section.id,
          trend: trend.title,
          field: "badge",
          message: "Mindset trend missing badge field",
        });
      }
    }
  }

  // Check 5: Retailer section trends have quote and status
  for (const section of data) {
    if (section.variant !== "retailer") continue;
    for (const trend of section.trends) {
      if (!trend.quote) {
        issues.push({
          severity: "warning",
          section: section.id,
          trend: trend.title,
          field: "quote",
          message: "Retailer trend missing quote field",
        });
      }
      if (!trend.status) {
        issues.push({
          severity: "warning",
          section: section.id,
          trend: trend.title,
          field: "status",
          message: "Retailer trend missing status field",
        });
      }
    }
  }

  // Check 6: No duplicate trend titles
  const allTitles = data.flatMap((s) => s.trends.map((t) => t.title));
  const titleCounts = new Map<string, number>();
  for (const title of allTitles) {
    titleCounts.set(title, (titleCounts.get(title) || 0) + 1);
  }
  for (const [title, count] of titleCounts) {
    if (count > 1) {
      issues.push({
        severity: "error",
        trend: title,
        message: `Duplicate trend title appears ${count} times`,
      });
    }
  }

  // Check 7: Slugs are valid kebab-case and unique
  const allSlugs = data.flatMap((s) => s.trends.map((t) => t.slug));
  const kebabRegex = /^[a-z0-9]+(-[a-z0-9]+)*$/;
  for (const section of data) {
    for (const trend of section.trends) {
      if (!kebabRegex.test(trend.slug)) {
        issues.push({
          severity: "error",
          section: section.id,
          trend: trend.title,
          field: "slug",
          message: `Invalid slug (not kebab-case): "${trend.slug}"`,
        });
      }
    }
  }
  const slugCounts = new Map<string, number>();
  for (const slug of allSlugs) {
    slugCounts.set(slug, (slugCounts.get(slug) || 0) + 1);
  }
  for (const [slug, count] of slugCounts) {
    if (count > 1) {
      issues.push({
        severity: "error",
        field: "slug",
        message: `Duplicate slug "${slug}" appears ${count} times`,
      });
    }
  }

  // Check 8: Enriched fields populated
  let enrichedMissing = 0;
  let enrichedTotal = 0;
  for (const section of data) {
    for (const trend of section.trends) {
      enrichedTotal += 3;
      if (!trend.whyItMatters) enrichedMissing++;
      if (!trend.retailerLens || trend.retailerLens.length === 0)
        enrichedMissing++;
      if (!trend.proofSummary || trend.proofSummary.length === 0)
        enrichedMissing++;
    }
  }
  if (enrichedMissing > 0) {
    const percent = Math.round((enrichedMissing / enrichedTotal) * 100);
    issues.push({
      severity: "info",
      message: `${enrichedMissing}/${enrichedTotal} enriched fields empty (${percent}% missing)`,
    });
  }

  // Check 9: Section structure (5 sections, 6 trends each)
  if (data.length !== 5) {
    issues.push({
      severity: "error",
      message: `Expected 5 sections, got ${data.length}`,
    });
  }
  for (const section of data) {
    if (section.trends.length !== 6) {
      issues.push({
        severity: "error",
        section: section.id,
        message: `Expected 6 trends, got ${section.trends.length}`,
      });
    }
  }

  // Calculate score
  const errorCount = issues.filter((i) => i.severity === "error").length;
  const warningCount = issues.filter((i) => i.severity === "warning").length;

  // Start at 100, deduct 10 per error, 3 per warning (floor at 0)
  const score = Math.max(0, 100 - errorCount * 10 - warningCount * 3);

  return {
    score,
    issues,
    passed: errorCount === 0,
  };
}
