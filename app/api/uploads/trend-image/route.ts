import { NextResponse } from "next/server";
import { getHubUserFromRequest } from "@/lib/hub-state/auth";
import { buildTrendUploadKey, uploadTrendObject } from "@/lib/object-storage";

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const CONTENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const user = getHubUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Sign in to upload images" }, { status: 401 });
    }

    const form = await request.formData();
    const hub = form.get("hub");
    const sectionId = form.get("sectionId");
    const cardId = form.get("cardId");
    const file = form.get("file");

    if (hub !== "home" && hub !== "beauty") {
      return NextResponse.json({ error: "hub must be home or beauty" }, { status: 400 });
    }
    if (typeof sectionId !== "string" || !sectionId) {
      return NextResponse.json({ error: "sectionId is required" }, { status: 400 });
    }
    if (typeof cardId !== "string" || !cardId) {
      return NextResponse.json({ error: "cardId is required" }, { status: 400 });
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

    const key = buildTrendUploadKey({
      userId: user.id,
      hub,
      sectionId,
      cardId,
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
      imageUrl: uploaded.publicUrl,
      image: {
        imageUrl: uploaded.publicUrl,
        originUrl: uploaded.publicUrl,
        provider: "manual-upload",
        uploadedAt,
      },
    });
  } catch (error) {
    console.error("trend image upload error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Upload failed" },
      { status: 500 }
    );
  }
}

function matchesImageSignature(buffer: Buffer, contentType: string): boolean {
  if (contentType === "image/jpeg") {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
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
