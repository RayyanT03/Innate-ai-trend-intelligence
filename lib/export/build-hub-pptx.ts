import pptxgen from "pptxgenjs";
import type { HomeTrend, HomeTrendSection } from "@/types/home";
import {
  domainOf,
  formatExportDate,
  hubLabelFor,
  resolveExportImageUrl,
  summarizeHub,
  themeColorsFor,
  type ExportHub,
} from "@/lib/export/hub-export-model";
import type { FetchedImage } from "@/lib/export/fetch-image-data-uri";

const DISPLAY_FONT = "Playfair Display";
const BODY_FONT = "Inter";
const PAPER = "FDFBF7";
const BODY_GRAY = "444444";
const MUTED_GRAY = "8A8A8A";

interface BuildHubPptxArgs {
  hub: ExportHub;
  sections: HomeTrendSection[];
  /** Resolved images keyed by `resolveExportImageUrl(trend, hub)`. */
  images: Map<string, FetchedImage | null>;
  date?: Date;
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const slice = text.slice(0, max - 1);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > max * 0.6 ? slice.slice(0, lastSpace) : slice;
  return `${cut.trimEnd()}…`;
}

/**
 * Place an image filling a panel WITHOUT warping. pptxgenjs's `sizing: cover`
 * uses the top-level `w`/`h` as the image's aspect ratio, then overrides the
 * displayed extent to the sizing box — so passing the measured intrinsic
 * dimensions yields a correct crop. When dimensions are unknown, fall back to
 * an aspect-preserving "contain" placement (centered, never stretched).
 */
function addCoverImage(
  slide: pptxgen.Slide,
  image: FetchedImage,
  panel: { x: number; y: number; w: number; h: number }
) {
  if (image.width && image.height) {
    slide.addImage({
      data: image.dataUri,
      x: panel.x,
      y: panel.y,
      w: image.width / 96, // ratio only; sizing overrides the displayed extent
      h: image.height / 96,
      sizing: { type: "cover", w: panel.w, h: panel.h },
    });
    return;
  }
  // Unknown dimensions: contain within the panel using the panel's own ratio
  // (no stretch). Worst case it is centered with even margins.
  slide.addImage({
    data: image.dataUri,
    x: panel.x,
    y: panel.y,
    w: panel.w,
    h: panel.h,
    sizing: { type: "contain", w: panel.w, h: panel.h },
  });
}

/**
 * Build an editable PPTX deck from hub data. One trend per slide (image layer +
 * real text boxes) so Canva's PPTX import yields cleanly editable elements.
 * Cover slide + per-section divider slides give it a designed, branded feel.
 */
export function buildHubPptx({
  hub,
  sections,
  images,
  date,
}: BuildHubPptxArgs): pptxgen {
  const colors = themeColorsFor(hub);
  const label = hubLabelFor(hub);
  const summary = summarizeHub(sections);
  const dateLabel = formatExportDate(date);

  const pptx = new pptxgen();
  pptx.layout = "LAYOUT_16x9"; // 10 x 5.625 in
  pptx.author = "Innate AI";
  pptx.company = "Innate AI";
  pptx.title = `${label} — Trend Intelligence`;

  addCoverSlide(pptx, { colors, label, dateLabel, summary });

  sections.forEach((section, sectionIndex) => {
    addSectionDivider(pptx, {
      colors,
      section,
      sectionNumber: sectionIndex + 1,
      totalSections: sections.length,
    });
    section.trends.forEach((trend) => {
      const imageUrl = resolveExportImageUrl(trend, hub);
      addTrendSlide(pptx, {
        colors,
        trend,
        sectionTitle: section.title,
        image: images.get(imageUrl) ?? null,
      });
    });
  });

  return pptx;
}

function addCoverSlide(
  pptx: pptxgen,
  {
    colors,
    label,
    dateLabel,
    summary,
  }: {
    colors: ReturnType<typeof themeColorsFor>;
    label: string;
    dateLabel: string;
    summary: ReturnType<typeof summarizeHub>;
  }
) {
  const slide = pptx.addSlide();
  slide.background = { color: colors.primaryHex };

  slide.addText("INNATE AI   ·   TREND INTELLIGENCE", {
    x: 0.6,
    y: 0.5,
    w: 8.8,
    h: 0.3,
    fontFace: BODY_FONT,
    fontSize: 10,
    color: PAPER,
    charSpacing: 4,
    bold: true,
  });
  slide.addShape(pptx.ShapeType.line, {
    x: 0.6,
    y: 0.95,
    w: 8.8,
    h: 0,
    line: { color: PAPER, width: 0.75, transparency: 60 },
  });

  slide.addText("TREND INTELLIGENCE REPORT", {
    x: 0.6,
    y: 1.9,
    w: 8.8,
    h: 0.3,
    fontFace: BODY_FONT,
    fontSize: 11,
    color: colors.ochreHex,
    charSpacing: 5,
    bold: true,
  });
  slide.addText(label, {
    x: 0.55,
    y: 2.2,
    w: 8.9,
    h: 1.5,
    fontFace: DISPLAY_FONT,
    fontSize: 54,
    italic: true,
    color: PAPER,
  });

  slide.addText(
    [
      { text: `Edition · ${dateLabel}`, options: { breakLine: true } },
      {
        text: `${summary.sectionCount} Sections · ${summary.trendCount} Trends`,
        options: {},
      },
    ],
    {
      x: 0.6,
      y: 4.2,
      w: 8.8,
      h: 0.8,
      fontFace: BODY_FONT,
      fontSize: 12,
      color: PAPER,
      charSpacing: 3,
      lineSpacingMultiple: 1.4,
    }
  );
}

function addSectionDivider(
  pptx: pptxgen,
  {
    colors,
    section,
    sectionNumber,
    totalSections,
  }: {
    colors: ReturnType<typeof themeColorsFor>;
    section: HomeTrendSection;
    sectionNumber: number;
    totalSections: number;
  }
) {
  const slide = pptx.addSlide();
  slide.background = { color: colors.primaryHex };
  const num = String(sectionNumber).padStart(2, "0");
  const total = String(totalSections).padStart(2, "0");

  slide.addText(`SECTION ${num} / ${total}`, {
    x: 0.6,
    y: 1.4,
    w: 8.8,
    h: 0.3,
    fontFace: BODY_FONT,
    fontSize: 11,
    color: colors.ochreHex,
    charSpacing: 5,
    bold: true,
  });
  slide.addText(num, {
    x: 0.55,
    y: 1.75,
    w: 8.9,
    h: 1.0,
    fontFace: DISPLAY_FONT,
    fontSize: 40,
    italic: true,
    color: colors.clayHex,
  });
  slide.addText(section.title, {
    x: 0.55,
    y: 2.6,
    w: 8.9,
    h: 1.0,
    fontFace: DISPLAY_FONT,
    fontSize: 36,
    italic: true,
    color: PAPER,
    wrap: true,
    fit: "shrink",
  });
  if (section.subtitle) {
    slide.addText(section.subtitle, {
      x: 0.6,
      y: 3.6,
      w: 8.0,
      h: 0.8,
      fontFace: BODY_FONT,
      fontSize: 13,
      italic: true,
      color: PAPER,
      transparency: 20,
      wrap: true,
      fit: "shrink",
    });
  }
}

function addTrendSlide(
  pptx: pptxgen,
  {
    colors,
    trend,
    sectionTitle,
    image,
  }: {
    colors: ReturnType<typeof themeColorsFor>;
    trend: HomeTrend;
    sectionTitle: string;
    image: FetchedImage | null;
  }
) {
  const slide = pptx.addSlide();
  slide.background = { color: PAPER };

  const imgW = 4.5;
  const panel = { x: 0, y: 0, w: imgW, h: 5.625 };
  if (image) {
    addCoverImage(slide, image, panel);
  } else {
    // Placeholder: solid brand block with the title, so a missing image never
    // leaves a blank slide.
    slide.addShape(pptx.ShapeType.rect, {
      x: panel.x,
      y: panel.y,
      w: panel.w,
      h: panel.h,
      fill: { color: colors.primaryHex },
    });
    slide.addText(trend.title, {
      x: 0.3,
      y: 2.2,
      w: imgW - 0.6,
      h: 1.2,
      fontFace: DISPLAY_FONT,
      fontSize: 18,
      italic: true,
      color: PAPER,
      align: "center",
      wrap: true,
      fit: "shrink",
    });
  }

  const tx = imgW + 0.5;
  const tw = 10 - tx - 0.5;

  // Section running head (kicker) — top-left of the text column.
  slide.addText(truncate(sectionTitle.toUpperCase(), 48), {
    x: tx,
    y: 0.32,
    w: tw,
    h: 0.25,
    fontFace: BODY_FONT,
    fontSize: 8,
    color: colors.primaryHex,
    charSpacing: 2,
    transparency: 45,
    wrap: false,
  });

  const eyebrow = [trend.source, trend.horizon].filter(Boolean).join("   ·   ");
  slide.addText(eyebrow.toUpperCase(), {
    x: tx,
    y: 0.62,
    w: tw,
    h: 0.3,
    fontFace: BODY_FONT,
    fontSize: 10,
    bold: true,
    color: colors.primaryHex,
    charSpacing: 3,
    wrap: true,
    fit: "shrink",
  });

  slide.addText(trend.title, {
    x: tx,
    y: 1.0,
    w: tw,
    h: 1.45,
    fontFace: DISPLAY_FONT,
    fontSize: 24,
    italic: true,
    color: colors.inkHex,
    valign: "top",
    wrap: true,
    fit: "shrink",
  });

  slide.addText(truncate(trend.description, 320), {
    x: tx,
    y: 2.55,
    w: tw,
    h: 1.5,
    fontFace: BODY_FONT,
    fontSize: 12,
    color: BODY_GRAY,
    lineSpacingMultiple: 1.25,
    valign: "top",
    wrap: true,
    fit: "shrink",
  });

  if (trend.whyItMatters) {
    slide.addText(
      [
        {
          text: "WHY IT MATTERS   ",
          options: { bold: true, color: colors.clayHex, charSpacing: 2 },
        },
        { text: truncate(trend.whyItMatters, 220), options: {} },
      ],
      {
        x: tx,
        y: 4.15,
        w: tw,
        h: 0.9,
        fontFace: BODY_FONT,
        fontSize: 10.5,
        color: BODY_GRAY,
        lineSpacingMultiple: 1.2,
        valign: "top",
        wrap: true,
        fit: "shrink",
      }
    );
  }

  const citationDomain =
    domainOf(trend.sourceUrl) || domainOf(trend.citationUrls?.[0]);
  const footerBits = [
    citationDomain ? `SOURCE · ${citationDomain.toUpperCase()}` : null,
    trend.confidence ? `${trend.confidence.toUpperCase()} CONFIDENCE` : null,
  ].filter(Boolean);
  if (footerBits.length > 0) {
    slide.addText(footerBits.join("      "), {
      x: tx,
      y: 5.2,
      w: tw,
      h: 0.3,
      fontFace: BODY_FONT,
      fontSize: 8,
      color: MUTED_GRAY,
      charSpacing: 2,
      wrap: false,
    });
  }
}
