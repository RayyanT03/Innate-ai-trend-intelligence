import { describe, expect, it } from "vitest";
import { toCitationSources } from "@/components/deep-dive/shared/citation-preview-utils";

describe("toCitationSources", () => {
  it("prefers hydrated article metadata over fallback titles", () => {
    const sources = toCitationSources(
      [
        "https://www.glassette.com/us/discover/the-edited-space/why-in-person-markets-supercharge-merchandising",
      ],
      {
        fallbackTitle: "Design Signal",
        thumbnailUrl: "https://www.glassette.com/thumb.jpg",
        metadataByUrl: {
          "https://www.glassette.com/us/discover/the-edited-space/why-in-person-markets-supercharge-merchandising": {
            title: "Why In-Person Markets Supercharge Merchandising",
            domain: "glassette.com",
            thumbnailUrl: "https://www.glassette.com/real-thumb.jpg",
            publishedAt: "2025-06-24T06:41:03.189Z",
            effectiveDate: "2025-06-24T06:41:03.189Z",
            dateConfidence: "high",
          },
        },
      }
    );

    expect(sources).toEqual([
      {
        url: "https://www.glassette.com/us/discover/the-edited-space/why-in-person-markets-supercharge-merchandising",
        title: "Why In-Person Markets Supercharge Merchandising",
        domain: "glassette.com",
        thumbnailUrl: "https://www.glassette.com/real-thumb.jpg",
        publishedAt: "2025-06-24T06:41:03.189Z",
        effectiveDate: "2025-06-24T06:41:03.189Z",
        dateConfidence: "high",
        dateLabel: "Published Jun 2025",
      },
    ]);
  });
});
