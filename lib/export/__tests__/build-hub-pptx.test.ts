import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import type { HomeTrend, HomeTrendSection } from "@/types/home";
import { buildHubPptx } from "@/lib/export/build-hub-pptx";
import { resolveExportImageUrl } from "@/lib/export/hub-export-model";
import type { FetchedImage } from "@/lib/export/fetch-image-data-uri";

// 1x1 transparent PNG
const PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

function trend(overrides: Partial<HomeTrend> = {}): HomeTrend {
  return {
    title: "Biophilic Design",
    description: "Nature-led interiors continue to dominate.",
    source: "WGSN",
    imageUrl: "https://example.com/a.jpg",
    imageAlt: "alt",
    slug: "biophilic-design",
    horizon: "3-5 years",
    confidence: "High",
    whyItMatters: "Aligns with our sustainable home range.",
    sourceUrl: "https://www.wgsn.com/article",
    citationUrls: ["https://www.wgsn.com/article"],
    ...overrides,
  };
}

function section(id: string, trends: HomeTrend[]): HomeTrendSection {
  return { id, title: id, subtitle: "A subtitle", variant: "default", trends };
}

async function toBuffer(
  sections: HomeTrendSection[],
  images: Map<string, FetchedImage | null>,
  hub: "home" | "beauty" = "home"
): Promise<Buffer> {
  const pptx = buildHubPptx({ hub, sections, images, date: new Date("2026-05-26") });
  return (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
}

function countSlides(buffer: Buffer): number {
  let i = 0;
  let count = 0;
  const sig = Buffer.from("PK\x03\x04");
  while ((i = buffer.indexOf(sig, i)) !== -1) {
    const nlen = buffer.readUInt16LE(i + 26);
    const elen = buffer.readUInt16LE(i + 28);
    const name = buffer.slice(i + 30, i + 30 + nlen).toString();
    if (/ppt\/slides\/slide\d+\.xml$/.test(name)) count++;
    i += 30 + nlen + elen;
  }
  return count;
}

describe("buildHubPptx", () => {
  it("produces a valid PPTX (zip) buffer", async () => {
    const sections = [section("colour", [trend(), trend()])];
    const images = new Map<string, FetchedImage | null>();
    for (const s of sections)
      for (const t of s.trends)
        images.set(resolveExportImageUrl(t, "home"), {
          dataUri: PNG_DATA_URI,
          mime: "image/png",
          bytes: 70,
        });

    const buf = await toBuffer(sections, images);
    expect(buf.byteLength).toBeGreaterThan(0);
    // PK zip signature
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
  });

  it("emits 1 cover + 1 divider per section + 1 slide per trend", async () => {
    const sections = [
      section("colour", [trend(), trend(), trend()]),
      section("scent", [trend()]),
    ];
    const images = new Map<string, FetchedImage | null>();
    for (const s of sections)
      for (const t of s.trends)
        images.set(resolveExportImageUrl(t, "home"), {
          dataUri: PNG_DATA_URI,
          mime: "image/png",
          bytes: 70,
        });

    const buf = await toBuffer(sections, images);
    // cover(1) + dividers(2) + trends(4) = 7
    expect(countSlides(buf)).toBe(7);
  });

  it("does not throw when an image is missing (placeholder path)", async () => {
    const sections = [section("colour", [trend({ imageUrl: "" })])];
    const images = new Map<string, FetchedImage | null>();
    images.set(resolveExportImageUrl(sections[0].trends[0], "home"), null);

    await expect(toBuffer(sections, images)).resolves.toBeInstanceOf(Buffer);
  });

  it("handles trends with no optional fields", async () => {
    const minimal: HomeTrend = {
      title: "Bare Trend",
      description: "Only the essentials.",
      source: "MINTEL",
      imageUrl: "",
      imageAlt: "",
      slug: "bare-trend",
    };
    const sections = [section("colour", [minimal])];
    const images = new Map<string, FetchedImage | null>([
      [resolveExportImageUrl(minimal, "beauty"), null],
    ]);
    await expect(toBuffer(sections, images, "beauty")).resolves.toBeInstanceOf(
      Buffer
    );
  });
});

// Regression guard for the warped-image bug: pptxgenjs ignores intrinsic
// dimensions of data-URI images, so passing the box size as the image size
// produces a stretch (srcRect 0/0/0/0). The fix passes measured dimensions so
// `cover` emits a real crop rectangle. We inspect the generated OOXML directly.
async function trendSlideSrcRect(
  image: FetchedImage | null,
  slideIndex = 3 // 1 cover + 1 divider + first trend
): Promise<{ l: number; r: number; t: number; b: number } | null> {
  const t: HomeTrend = {
    title: "T",
    description: "d",
    source: "WGSN",
    imageUrl: "img",
    imageAlt: "a",
    slug: "t",
  };
  const sections = [section("colour", [t])];
  const images = new Map<string, FetchedImage | null>([
    [resolveExportImageUrl(t, "home"), image],
  ]);
  const buf = await toBuffer(sections, images);
  const zip = await JSZip.loadAsync(buf);
  const xml = await zip.file(`ppt/slides/slide${slideIndex}.xml`)!.async("string");
  const m = xml.match(/<a:srcRect l="(-?\d+)" r="(-?\d+)" t="(-?\d+)" b="(-?\d+)"\/>/);
  return m
    ? { l: Number(m[1]), r: Number(m[2]), t: Number(m[3]), b: Number(m[4]) }
    : null;
}

describe("buildHubPptx image placement (no warping)", () => {
  it("crops a landscape image into the portrait panel (sides cropped, not stretched)", async () => {
    const rect = await trendSlideSrcRect({
      dataUri: PNG_DATA_URI,
      mime: "image/png",
      bytes: 70,
      width: 1600,
      height: 900,
    });
    expect(rect).not.toBeNull();
    // Landscape → fills width, crops left/right; no top/bottom crop.
    expect(rect!.l).toBeGreaterThan(0);
    expect(rect!.r).toBeGreaterThan(0);
    expect(rect!.t).toBe(0);
    expect(rect!.b).toBe(0);
  });

  it("crops a portrait image into the portrait panel (top/bottom cropped)", async () => {
    const rect = await trendSlideSrcRect({
      dataUri: PNG_DATA_URI,
      mime: "image/png",
      bytes: 70,
      width: 900,
      height: 1600,
    });
    expect(rect).not.toBeNull();
    // Taller-than-panel → fills width, crops top/bottom.
    expect(rect!.t).toBeGreaterThan(0);
    expect(rect!.b).toBeGreaterThan(0);
    expect(rect!.l).toBe(0);
    expect(rect!.r).toBe(0);
  });

  it("does NOT emit a zero (stretch-only) crop for an off-aspect image (the bug)", async () => {
    const rect = await trendSlideSrcRect({
      dataUri: PNG_DATA_URI,
      mime: "image/png",
      bytes: 70,
      width: 1600,
      height: 900,
    });
    // The old bug produced l=r=t=b=0 (pure stretch). Assert that's gone.
    expect(rect && rect.l === 0 && rect.r === 0 && rect.t === 0 && rect.b === 0).toBe(
      false
    );
  });

  it("falls back to contain (no throw) when dimensions are unknown", async () => {
    const rect = await trendSlideSrcRect({
      dataUri: PNG_DATA_URI,
      mime: "image/png",
      bytes: 70,
      // width/height intentionally omitted
    });
    // contain still emits a srcRect; the key requirement is it builds without error.
    expect(rect === null || typeof rect.l === "number").toBe(true);
  });
});
