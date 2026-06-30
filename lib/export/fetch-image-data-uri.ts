/**
 * Server-side image fetching for the PPTX export. pptxgenjs needs raw image
 * bytes (as a base64 data URI), so we download each trend image defensively:
 * per-request timeout, content-type + size guards, and bounded concurrency to
 * protect the single-CPU prod box. Any failure yields `null` so the deck can
 * fall back to a placeholder rather than failing or hanging.
 */

import imageSize from "image-size";

const FETCH_TIMEOUT_MS = 10_000;
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const DEFAULT_CONCURRENCY = 4;

export interface FetchedImage {
  /** `data:<mime>;base64,<...>` suitable for pptxgenjs `addImage({ data })`. */
  dataUri: string;
  mime: string;
  bytes: number;
  /** Intrinsic pixel dimensions (when measurable) — required for non-warped PPTX cover crop. */
  width?: number;
  height?: number;
}

function measureDimensions(
  buffer: Buffer
): { width?: number; height?: number } {
  try {
    const dims = imageSize(new Uint8Array(buffer));
    if (dims.width && dims.height && dims.width > 0 && dims.height > 0) {
      return { width: dims.width, height: dims.height };
    }
  } catch {
    // Unmeasurable (rare/odd format) — caller falls back to safe placement.
  }
  return {};
}

/**
 * Resolve a possibly-relative image URL against the request origin and fetch
 * its bytes as a base64 data URI. Returns `null` on any failure (bad URL,
 * timeout, non-image, oversized, network error).
 */
export async function fetchImageDataUri(
  url: string,
  origin?: string
): Promise<FetchedImage | null> {
  let absolute: string;
  try {
    absolute = origin ? new URL(url, origin).toString() : new URL(url).toString();
  } catch {
    return null;
  }

  try {
    const res = await fetch(absolute, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: "follow",
    });
    if (!res.ok) return null;

    const mime = (res.headers.get("content-type") || "").split(";")[0].trim();
    if (!mime.startsWith("image/")) return null;

    const declaredLength = Number(res.headers.get("content-length") || "0");
    if (declaredLength && declaredLength > MAX_BYTES) return null;

    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_BYTES) return null;

    return {
      dataUri: `data:${mime};base64,${buffer.toString("base64")}`,
      mime,
      bytes: buffer.byteLength,
      ...measureDimensions(buffer),
    };
  } catch {
    return null;
  }
}

/**
 * Fetch many images with bounded concurrency, returning a Map keyed by the
 * original (pre-resolution) URL. Duplicate URLs are fetched once.
 */
export async function fetchImagesMap(
  urls: string[],
  origin?: string,
  concurrency: number = DEFAULT_CONCURRENCY
): Promise<Map<string, FetchedImage | null>> {
  const unique = [...new Set(urls.filter(Boolean))];
  const result = new Map<string, FetchedImage | null>();
  let cursor = 0;

  async function worker() {
    while (cursor < unique.length) {
      const index = cursor++;
      const url = unique[index];
      result.set(url, await fetchImageDataUri(url, origin));
    }
  }

  const workerCount = Math.max(1, Math.min(concurrency, unique.length));
  await Promise.all(Array.from({ length: workerCount }, worker));
  return result;
}
