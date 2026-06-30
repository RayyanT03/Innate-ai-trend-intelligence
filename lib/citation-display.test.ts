import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  formatCitationDateLabel,
  formatVisibleCitationDateLabel,
  getPrimaryCitationMetadata,
} from "@/lib/citation-display";
import type { CitationMetadata, HomeTrend } from "@/types/home";

// Fixed "now" in 2026 so future-date handling is deterministic regardless of
// when the suite runs.
const NOW = new Date("2026-06-16T12:00:00.000Z");

function trend(overrides: Partial<HomeTrend>): HomeTrend {
  return {
    title: "A trend",
    description: "desc",
    source: "Example",
    imageUrl: "/x.jpg",
    slug: "a-trend",
    ...overrides,
  } as HomeTrend;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("citation-display future-date guard", () => {
  it("never renders a future publication date", () => {
    const metadata: CitationMetadata = {
      url: "https://example.com/a",
      publishedAt: "2027-01-15T00:00:00.000Z",
      effectiveDate: "2027-01-15T00:00:00.000Z",
      dateConfidence: "high",
      fetchStatus: "resolved",
    };
    expect(formatCitationDateLabel(metadata)).toBeNull();
    expect(formatVisibleCitationDateLabel(metadata)).toBeNull();
  });

  it("falls back to a valid past date when a future date is also present", () => {
    const metadata: CitationMetadata = {
      url: "https://example.com/a",
      publishedAt: "2027-01-15T00:00:00.000Z",
      modifiedAt: "2025-09-01T00:00:00.000Z",
      dateConfidence: "high",
      fetchStatus: "resolved",
    };
    expect(formatVisibleCitationDateLabel(metadata)).toBe("Published Sept 2025");
  });

  it("still renders a normal past date", () => {
    const metadata: CitationMetadata = {
      url: "https://example.com/a",
      publishedAt: "2025-03-10T00:00:00.000Z",
      dateConfidence: "high",
      fetchStatus: "resolved",
    };
    expect(formatVisibleCitationDateLabel(metadata)).toBe("Published Mar 2025");
  });

  it("ignores citation metadata whose only date is in the future when picking a primary", () => {
    const futureOnly = trend({
      sourceUrl: "https://example.com/future",
      citationUrls: ["https://example.com/future"],
      citationMetadata: [
        {
          url: "https://example.com/future",
          publishedAt: "2027-02-01T00:00:00.000Z",
          effectiveDate: "2027-02-01T00:00:00.000Z",
          fetchStatus: "resolved",
        },
      ],
    });
    expect(getPrimaryCitationMetadata(futureOnly)).toBeNull();
  });

  it("does not fall back to a future sourceVerifiedAt", () => {
    const futureVerified = trend({
      sourceUrl: "https://example.com/a",
      sourceVerifiedAt: "2027-05-01T00:00:00.000Z",
    });
    expect(getPrimaryCitationMetadata(futureVerified)).toBeNull();
  });

  it("selects a dated citation that has a usable (non-future) date", () => {
    const mixed = trend({
      sourceUrl: "https://example.com/a",
      citationUrls: ["https://example.com/a"],
      citationMetadata: [
        {
          url: "https://example.com/a",
          publishedAt: "2027-01-01T00:00:00.000Z",
          modifiedAt: "2025-11-20T00:00:00.000Z",
          fetchStatus: "resolved",
        },
      ],
    });
    const primary = getPrimaryCitationMetadata(mixed);
    expect(primary).not.toBeNull();
    expect(formatVisibleCitationDateLabel(primary)).toBe("Published Nov 2025");
  });
});
