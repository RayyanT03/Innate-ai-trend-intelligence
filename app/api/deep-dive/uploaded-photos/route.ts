import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getActiveVersion,
  getCachedResult,
  setCachedResult,
  hashPrompt,
  loadSeedData,
  SEED_MAP,
} from "@/lib/data";
import { getHubUserFromRequest } from "@/lib/hub-state/auth";
import { isFirstPartyUploadUrl } from "@/lib/object-storage";
import { validateSlug, errorResponse } from "@/lib/api-helpers";
import type {
  DeepDiveHomeData,
  UploadedPhoto,
  UploadedPhotosSection,
} from "@/types/deep-dive-home";
import type { DeepDiveBeautyData } from "@/types/deep-dive-beauty";

export const runtime = "nodejs";

const MAX_PHOTOS = 60;
const MAX_CAPTION = 280;

const PhotoSchema = z.object({
  id: z.string().min(1).max(128),
  imageUrl: z.string().min(1).max(2048),
  caption: z.string().max(MAX_CAPTION).optional(),
  uploadedAt: z.string().min(1),
  originUrl: z.string().max(2048).optional(),
});

const RequestSchema = z.object({
  category: z.enum(["home", "beauty"]),
  slug: z.string(),
  action: z.enum(["add", "remove", "update-caption", "reorder"]),
  photo: PhotoSchema.optional(),
  photoId: z.string().optional(),
  caption: z.string().max(MAX_CAPTION).optional(),
  order: z.array(z.string()).optional(),
  expectedVersion: z.string().optional(),
});

type DeepDiveData = DeepDiveHomeData | DeepDiveBeautyData;

/**
 * POST /api/deep-dive/uploaded-photos
 *
 * Adds/removes/reorders client-uploaded photos on a deep-dive. Uploaded photos
 * are citation-less, but older payloads without source-quality metadata still
 * pass through the source gate before a new active version is saved.
 */
export async function POST(request: Request) {
  try {
    const user = getHubUserFromRequest(request);
    if (!user) {
      return errorResponse("Sign in to manage photos", 401);
    }

    const body = await request.json();
    const parsed = RequestSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse(
        `Invalid request: ${parsed.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join(", ")}`,
        400
      );
    }

    const { category, action, photo, photoId, caption, order, expectedVersion } =
      parsed.data;
    const slugResult = validateSlug(parsed.data.slug);
    if (slugResult instanceof NextResponse) {
      return slugResult;
    }

    // Guard: only first-party upload URLs may be stored in the section. This
    // prevents arbitrary/citation-like external URLs from being injected.
    if (action === "add") {
      if (!photo) {
        return errorResponse("photo is required for add", 400);
      }
      if (!isFirstPartyUploadUrl(photo.imageUrl)) {
        return errorResponse("imageUrl must be an uploaded image URL", 400);
      }
    }

    // Load current deep dive data (cached version, else seed).
    let currentData: DeepDiveData | null = null;
    const cached = await getCachedResult<DeepDiveData>(category, slugResult);
    if (cached) {
      currentData = cached.data;
    } else {
      const seedFile = SEED_MAP[category]?.[slugResult];
      if (seedFile) {
        currentData = await loadSeedData<DeepDiveData>(seedFile);
      }
    }
    if (!currentData) {
      return errorResponse(
        `No existing deep dive found for ${category}/${slugResult}`,
        404
      );
    }

    // Optimistic-concurrency guard for simultaneous managers.
    const activeVersion = await getActiveVersion(category, slugResult);
    if (expectedVersion && expectedVersion !== activeVersion) {
      return NextResponse.json(
        {
          success: false,
          conflict: true,
          version: activeVersion,
          uploadedPhotos: currentData.uploadedPhotos ?? { timestamp: "", photos: [] },
        },
        { status: 409 }
      );
    }

    const existing: UploadedPhotosSection = currentData.uploadedPhotos ?? {
      timestamp: new Date().toISOString(),
      photos: [],
    };
    let photos: UploadedPhoto[] = [...existing.photos];

    if (action === "add" && photo) {
      if (
        photos.some((p) => p.id === photo.id || p.imageUrl === photo.imageUrl)
      ) {
        // Idempotent: already present, return current state.
      } else if (photos.length >= MAX_PHOTOS) {
        return errorResponse(`At most ${MAX_PHOTOS} photos are allowed`, 400);
      } else {
        photos.push({
          id: photo.id,
          imageUrl: photo.imageUrl,
          caption: photo.caption?.trim() || undefined,
          uploadedAt: photo.uploadedAt,
          originUrl: photo.originUrl,
        });
      }
    } else if (action === "remove") {
      if (!photoId) return errorResponse("photoId is required for remove", 400);
      photos = photos.filter((p) => p.id !== photoId);
    } else if (action === "update-caption") {
      if (!photoId)
        return errorResponse("photoId is required for update-caption", 400);
      photos = photos.map((p) =>
        p.id === photoId
          ? { ...p, caption: caption?.trim() ? caption.trim() : undefined }
          : p
      );
    } else if (action === "reorder") {
      if (!order) return errorResponse("order is required for reorder", 400);
      const byId = new Map(photos.map((p) => [p.id, p]));
      const reordered = order
        .map((id) => byId.get(id))
        .filter((p): p is UploadedPhoto => Boolean(p));
      // Keep any photos not referenced in `order` appended at the end.
      const referenced = new Set(order);
      for (const p of photos) {
        if (!referenced.has(p.id)) reordered.push(p);
      }
      photos = reordered;
    }

    const nextSection: UploadedPhotosSection = {
      timestamp: new Date().toISOString(),
      photos,
    };
    // Photo management is a narrow manual edit. Do not run source-quality or
    // LLM remediation here: uploading/removing a photo must not fail because an
    // unrelated citation on an older deep dive needs review.
    const merged = { ...currentData, uploadedPhotos: nextSection } as DeepDiveData;

    const promptHash = hashPrompt(`uploaded-photos-${action}-${Date.now()}`);
    const version = await setCachedResult(
      category,
      slugResult,
      merged,
      promptHash,
      "manual-edit"
    );

    return NextResponse.json({
      success: true,
      version,
      uploadedPhotos: nextSection,
    });
  } catch (error) {
    console.error("Uploaded photos update error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return errorResponse(`Uploaded photos update failed: ${message}`, 500);
  }
}
