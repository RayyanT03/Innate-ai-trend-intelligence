import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { getCuratedFallbackImageUrl } from "@/lib/fallback-images";
import { getLocalUploadFilePath } from "@/lib/object-storage";

export const runtime = "nodejs";

const CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

export async function GET(
  _request: Request,
  context: { params: Promise<{ path?: string[] }> }
) {
  const params = await context.params;
  const key = params.path?.join("/");
  if (!key) {
    return NextResponse.json({ error: "Upload not found" }, { status: 404 });
  }

  let filePath: string;
  try {
    filePath = getLocalUploadFilePath(key);
  } catch {
    return NextResponse.json({ error: "Invalid upload path" }, { status: 400 });
  }

  try {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) {
      return NextResponse.json({ error: "Upload not found" }, { status: 404 });
    }
    const buffer = await readFile(filePath);
    return new NextResponse(buffer, {
      headers: {
        "Content-Type": CONTENT_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    const fallbackUrl = getMissingTrendUploadFallbackUrl(key);
    if (fallbackUrl) {
      return new NextResponse(null, {
        status: 302,
        headers: {
          Location: fallbackUrl,
          "Cache-Control": "public, max-age=300",
        },
      });
    }
    return NextResponse.json({ error: "Upload not found" }, { status: 404 });
  }
}

function getMissingTrendUploadFallbackUrl(key: string): string | null {
  const parts = key.split("/");
  const [kind, , hub, , cardId] = parts;
  if (
    kind !== "trend-images" ||
    (hub !== "home" && hub !== "beauty") ||
    !cardId
  ) {
    return null;
  }

  return getCuratedFallbackImageUrl(hub, cardId);
}
