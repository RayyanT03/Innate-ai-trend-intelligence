import { describe, expect, it } from "vitest";

import {
  collectDeepDiveCitationIntegrityEntries,
  normalizeDeepDiveCitationIntegrity,
} from "@/lib/deep-dive-citation-integrity";

describe("deep-dive citation integrity", () => {
  it("restores missing source-card citation URLs from image-origin provenance", () => {
    const originUrl = "https://www.wgsn.com/en/blog/key-colours-w-26-27";

    const result = normalizeDeepDiveCitationIntegrity({
      title: "Still Ground",
      keyProofPoints: {
        items: [
          {
            title: "Key Colours A/W 26/27",
            sourceLabel: "WGSN",
            citationUrls: [],
            alternativeImages: [
              {
                imageUrl: "https://example-cdn.test/wgsn.jpg",
                originUrl,
              },
            ],
          },
        ],
      },
    });

    expect(result.recovered).toEqual([
      {
        path: "keyProofPoints.items[0]",
        title: "Key Colours A/W 26/27",
        sourceLabel: "WGSN",
        urls: [originUrl],
        recoveredFrom: "alternativeImages.originUrl",
      },
    ]);
    expect(result.violations).toEqual([]);
    expect(
      (result.data as { keyProofPoints: { items: Array<{ citationUrls: string[] }> } })
        .keyProofPoints.items[0].citationUrls
    ).toEqual([originUrl]);
  });

  it("flags visible source cards that have neither citation URLs nor provenance origins", () => {
    const result = normalizeDeepDiveCitationIntegrity({
      title: "Still Ground",
      keyProofPoints: {
        items: [
          {
            title: "NY NOW Unveils 2026 Winter Market Lineup",
            sourceLabel: "NY NOW",
            citationUrls: [],
          },
        ],
      },
    });

    expect(result.recovered).toEqual([]);
    expect(result.violations).toEqual([
      {
        path: "keyProofPoints.items[0]",
        title: "NY NOW Unveils 2026 Winter Market Lineup",
        sourceLabel: "NY NOW",
        role: "key-source",
        reason: "missing-visible-citation-url",
      },
    ]);
  });

  it("does not treat direct image assets as recoverable citation URLs", () => {
    const result = normalizeDeepDiveCitationIntegrity({
      title: "Image Asset",
      keyProofPoints: {
        items: [
          {
            title: "Asset-only source",
            sourceLabel: "Example",
            citationUrls: [],
            alternativeImages: [
              {
                imageUrl: "https://cdn.example.test/photo.jpg",
                originUrl: "https://cdn.example.test/photo.jpg",
              },
            ],
          },
        ],
      },
    });

    expect(result.recovered).toEqual([]);
    expect(result.violations).toHaveLength(1);
  });

  it("keeps hero citation validation opt-in for the historical cleanup path", () => {
    const payload = {
      title: "Hero Only",
      heroCitationUrls: [],
      heroAlternativeImages: [
        {
          imageUrl: "https://example-cdn.test/hero.jpg",
          originUrl: "https://example.com/fresh-hero-source",
        },
      ],
    };

    expect(collectDeepDiveCitationIntegrityEntries(payload)).toEqual([]);
    expect(
      normalizeDeepDiveCitationIntegrity(payload, { includeHero: true }).recovered
    ).toEqual([
      {
        path: "heroCitationUrls",
        title: "Hero Only",
        sourceLabel: undefined,
        urls: ["https://example.com/fresh-hero-source"],
        recoveredFrom: "heroAlternativeImages.originUrl",
      },
    ]);
  });
});
