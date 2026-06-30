import { describe, expect, it } from "vitest";

import {
  buildIncrementalThemeSynthesisPrompt,
  buildThemeSynthesisPrompt,
  buildTrendCardDigest,
  resolveThemeEvidence,
  type ThemeDraft,
} from "@/lib/theme-synthesis";
import type { HomeTrendSection } from "@/types/home";

describe("theme synthesis evidence", () => {
  it("keeps full theme synthesis and incremental theme refresh output contracts separate", () => {
    const hubPrompt = "the brand theme prompt";
    const cardDigest = 'INTELLIGENCE CARDS:\n[Fragrance] "Mood Signal"';

    const fullPrompt = buildThemeSynthesisPrompt(hubPrompt, cardDigest);
    const incrementalPrompt = buildIncrementalThemeSynthesisPrompt({
      hubPrompt,
      cardDigest,
      targetThemeSection: "sustained-themes",
    });

    expect(fullPrompt).toContain("Return EXACTLY 12 theme briefs");
    expect(incrementalPrompt).toContain("Return between 0 and 3");
    expect(incrementalPrompt).toContain('temporal_tag must be exactly "SUSTAINED"');
    expect(incrementalPrompt).toContain("Return []");
    expect(incrementalPrompt).not.toContain("Return EXACTLY 12 theme briefs");
  });

  it("copies source URLs from supporting cards into theme evidence", () => {
    const sections: HomeTrendSection[] = [
      {
        id: "fragrance",
        title: "Fragrance",
        subtitle: "Beauty fragrance",
        variant: "default",
        trends: [
          {
            title: "Neuroperfumery Gains Proof",
            description: "Mood-led scent claims are becoming more structured.",
            source: "Mintel",
            sourceUrl: "https://www.mintel.com/fragrance-future",
            citationUrls: [
              "https://www.mintel.com/fragrance-future",
              "https://www.cewuk.co.uk/wellness-fragrance",
            ],
            imageUrl: "https://example.com/fragrance.jpg",
            imageAlt: "Fragrance",
            slug: "neuroperfumery-gains-proof",
          },
          {
            title: "Tea Notes Signal Calm",
            description: "Tea and cafe notes are reframing fragrance rituals.",
            source: "CEW UK",
            sourceUrl: "https://www.cewuk.co.uk/tea-notes",
            citationUrls: ["https://www.cewuk.co.uk/tea-notes"],
            imageUrl: "https://example.com/tea.jpg",
            imageAlt: "Tea",
            slug: "tea-notes-signal-calm",
          },
        ],
      },
    ];
    const { titleToSlugMap } = buildTrendCardDigest(sections);
    const theme: ThemeDraft = {
      themeId: "scent-of-calm",
      themeName: "Scent of Calm",
      why: "Functional fragrance is moving into mood management.",
      temporalTag: "EMERGING",
      confidence: "HIGH",
      supportingCardSlugs: [],
      supportingCardTitles: [
        "Neuroperfumery Gains Proof",
        "Tea Notes Signal Calm",
      ],
      dimensions: {},
      thinIntelligence: false,
      status: "PROPOSED",
      generatedAtUtc: "2026-05-22T00:00:00.000Z",
    };

    expect(resolveThemeEvidence(theme, titleToSlugMap)).toEqual({
      source: "Mintel",
      sourceUrl: "https://www.mintel.com/fragrance-future",
      citationUrls: [
        "https://www.mintel.com/fragrance-future",
        "https://www.cewuk.co.uk/wellness-fragrance",
        "https://www.cewuk.co.uk/tea-notes",
      ],
      citationMetadata: [],
    });
  });
});
