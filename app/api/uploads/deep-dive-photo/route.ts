import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getHubUserFromRequest } from "@/lib/hub-state/auth";
import {
  buildDeepDivePhotoUploadKey,
  uploadTrendObject,
} from "@/lib/object-storage";
import { validateSlug } from "@/lib/api-helpers";

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const CONTENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export const runtime = "nodejs";

/**
 * POST /api/uploads/deep-dive-photo
 *
 * Stores a client-uploaded photo for a specific deep-dive and returns its
 * public URL. This route only persists the file — attaching it to the
 * deep-dive JSON is done separately via /api/deep-dive/uploaded-photos.
 */
export async function POST(request: Request) {
  try {
    const user = getHubUserFromRequest(request);
    if (!user) {
      return NextResponse.json(
        { error: "Sign in to upload photos" },
        { status: 401 }
      );
    }

    const form = await request.formData();
    const category = form.get("category");
    const slug = form.get("slug");
    const file = form.get("file");

    if (category !== "home" && category !== "beauty") {
      return NextResponse.json(
        { error: "category must be home or beauty" },
        { status: 400 }
      );
    }
    if (typeof slug !== "string" || !slug) {
      return NextResponse.json({ error: "slug is required" }, { status: 400 });
    }
    const slugResult = validateSlug(slug);
    if (slugResult instanceof NextResponse) {
      return slugResult;
    }
    if (!isUploadFile(file)) {
      return NextResponse.json({ error: "file is required" }, { status: 400 });
    }
    if (!CONTENT_TYPES.has(file.type)) {
      return NextResponse.json(
        { error: "Upload a JPEG, PNG, or WebP image" },
        { status: 400 }
      );
    }
    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: "Image must be between 1 byte and 8 MB" },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (!matchesImageSignature(buffer, file.type)) {
      return NextResponse.json(
        { error: "File bytes do not match the selected image type" },
        { status: 400 }
      );
    }

    const key = buildDeepDivePhotoUploadKey({
      userId: user.id,
      category,
      slug: slugResult,
      filename: file.name,
    });
    const uploaded = await uploadTrendObject({
      key,
      body: buffer,
      contentType: file.type,
    });
    const uploadedAt = new Date().toISOString();

    return NextResponse.json({
      success: true,
      photo: {
        id: crypto.randomUUID(),
        imageUrl: uploaded.publicUrl,
        originUrl: uploaded.publicUrl,
        uploadedAt,
      },
    });
  } catch (error) {
    console.error("deep-dive photo upload error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Upload failed" },
      { status: 500 }
    );
  }
}

function matchesImageSignature(buffer: Buffer, contentType: string): boolean {
  if (contentType === "image/jpeg") {
    return (
      buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff
    );
  }
  if (contentType === "image/png") {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (contentType === "image/webp") {
    return (
      buffer.length >= 12 &&
      buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WEBP"
    );
  }
  return false;
}

function isUploadFile(value: FormDataEntryValue | null): value is File {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as File).arrayBuffer === "function" &&
    typeof (value as File).name === "string" &&
    typeof (value as File).size === "number" &&
    typeof (value as File).type === "string"
  );
}
