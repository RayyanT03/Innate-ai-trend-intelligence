import { NextResponse, type NextRequest } from "next/server";
import { buildHubPptx } from "@/lib/export/build-hub-pptx";
import { fetchImagesMap } from "@/lib/export/fetch-image-data-uri";
import {
  exportDateStamp,
  isExportHub,
  resolveExportImageUrl,
  selectSectionsForExport,
} from "@/lib/export/hub-export-model";
import { getBeautyHubSections, getHomeHubSections } from "@/lib/hub-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/export/hub/pptx?hub=home|beauty[&section=<id>]
 *
 * Streams an editable .pptx of the hub (cover + per-section dividers + one
 * trend per slide). Images are fetched server-side and embedded as base64 so
 * the deck imports into Canva with real image layers + editable text boxes.
 */
export async function GET(request: NextRequest) {
  try {
    const hub = request.nextUrl.searchParams.get("hub");
    if (!isExportHub(hub)) {
      return NextResponse.json(
        { error: "Invalid hub. Use hub=home or hub=beauty." },
        { status: 400 }
      );
    }

    const sectionId = request.nextUrl.searchParams.get("section") || undefined;
    const allSections =
      hub === "home"
        ? await getHomeHubSections()
        : await getBeautyHubSections();
    const sections = selectSectionsForExport(allSections, sectionId);

    if (sections.length === 0) {
      return NextResponse.json(
        { error: "No content available to export for this hub." },
        { status: 404 }
      );
    }

    const imageUrls = sections.flatMap((section) =>
      section.trends.map((trend) => resolveExportImageUrl(trend, hub))
    );
    const images = await fetchImagesMap(imageUrls, request.nextUrl.origin);

    const pptx = buildHubPptx({ hub, sections, images });
    const buffer = (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
    // Copy into a standalone Uint8Array so the Web Response gets a clean,
    // correctly-typed binary body (avoids fragile Buffer→BodyInit casting).
    const body = new Uint8Array(buffer);

    const filename = `innate-${hub}-hub-${exportDateStamp()}.pptx`;
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(body.byteLength),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("[export-hub-pptx]", error);
    return NextResponse.json(
      { error: "Failed to generate PPTX export." },
      { status: 500 }
    );
  }
}
