import { describe, expect, it } from "vitest";
import {
  extractCitationMetadataFromHtml,
} from "@/lib/citation-metadata";
import {
  formatCitationDateLabel,
  formatVisibleCitationDateLabel,
  getPrimaryCitationMetadata,
} from "@/lib/citation-display";
import type { HomeTrend } from "@/types/home";

describe("citation metadata extraction", () => {
  it("prefers JSON-LD article published dates", () => {
    const metadata = extractCitationMetadataFromHtml(
      `
        <html><head>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "NewsArticle",
              "headline": "Trend report",
              "datePublished": "2026-02-12T10:00:00Z",
              "dateModified": "2026-02-13T10:00:00Z"
            }
          </script>
        </head></html>
      `,
      "https://example.com/report"
    );

    expect(metadata.title).toBe("Trend report");
    expect(metadata.publishedAt).toBe("2026-02-12T10:00:00.000Z");
    expect(metadata.effectiveDate).toBe("2026-02-12T10:00:00.000Z");
    expect(metadata.dateConfidence).toBe("high");
  });

  it("falls back to article meta tags", () => {
    const metadata = extractCitationMetadataFromHtml(
      `
        <html><head>
          <meta property="og:title" content="Meta title">
          <meta property="og:site_name" content="Beauty Source">
          <meta property="article:published_time" content="2025-11-03">
        </head></html>
      `,
      "https://beauty.example/story"
    );

    expect(metadata.title).toBe("Meta title");
    expect(metadata.source).toBe("Beauty Source");
    expect(metadata.publishedAt).toBe("2025-11-03T00:00:00.000Z");
  });

  it("does not treat future trend-year dates as publication freshness", () => {
    const metadata = extractCitationMetadataFromHtml(
      `
        <html><head>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "NewsArticle",
              "headline": "WGSN and Coloro announce Colour of the Year 2027",
              "datePublished": "2027-01-01T00:00:00Z",
              "dateModified": "2025-04-29T00:00:00Z"
            }
          </script>
        </head></html>
      `,
      "https://www.wgsn.com/en/wgsn-and-coloro-announce-the-colour-of-the-year-2027",
      { now: "2026-06-16T00:00:00.000Z" }
    );

    expect(metadata.title).toBe("WGSN and Coloro announce Colour of the Year 2027");
    expect(metadata.publishedAt).toBeUndefined();
    expect(metadata.modifiedAt).toBe("2025-04-29T00:00:00.000Z");
    expect(metadata.effectiveDate).toBe("2025-04-29T00:00:00.000Z");
    expect(metadata.dateConfidence).toBe("medium");
  });

  it("formats proof-summary dates as approximate preview dates", () => {
    const trend: HomeTrend = {
      title: "Trend",
      description: "Description",
      source: "Source",
      imageUrl: "https://example.com/image.jpg",
      imageAlt: "Image",
      slug: "trend",
      proofSummary: [
        {
          type: "article",
          claim: "Claim",
          source: "Source",
          timestamp: "2025-08-10T00:00:00.000Z",
        },
      ],
    };

    expect(formatCitationDateLabel(getPrimaryCitationMetadata(trend))).toBe(
      "Approx. Aug 2025"
    );
    expect(
      formatVisibleCitationDateLabel(getPrimaryCitationMetadata(trend))
    ).toBe("Approx. published Aug 2025");
  });

  it("formats the newest reliable source date when metadata includes a newer modified date", () => {
    expect(
      formatVisibleCitationDateLabel({
        url: "https://example.com/report",
        publishedAt: "2023-08-30T00:00:00.000Z",
        modifiedAt: "2025-07-30T00:00:00.000Z",
        effectiveDate: "2023-08-30T00:00:00.000Z",
        dateConfidence: "high",
      })
    ).toBe("Published Jul 2025");
  });

  it("omits invalid citation dates", () => {
    expect(
      formatVisibleCitationDateLabel({
        url: "https://example.com/report",
        effectiveDate: "not-a-date",
      })
    ).toBeNull();
  });
});
