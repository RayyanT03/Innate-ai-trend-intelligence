import { unwrapNestedImageUrl } from "@/lib/image-url-identity";

export type SupportedVerifierMediaType =
  | "image/jpeg"
  | "image/png"
  | "image/gif"
  | "image/webp";

const SUPPORTED_VERIFIER_MEDIA_TYPES = new Set<string>([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

function normalizedContentType(contentType?: string): string {
  return (contentType || "").split(";")[0].trim().toLowerCase();
}

export function normalizeVerifierMediaType(
  contentType?: string
): SupportedVerifierMediaType | undefined {
  const normalized = normalizedContentType(contentType);
  if (normalized === "image/jpg") return "image/jpeg";
  return SUPPORTED_VERIFIER_MEDIA_TYPES.has(normalized)
    ? (normalized as SupportedVerifierMediaType)
    : undefined;
}

export function isUnsupportedVerifierContentType(
  contentType?: string
): boolean {
  const normalized = normalizedContentType(contentType);
  return (
    normalized.startsWith("image/") &&
    !SUPPORTED_VERIFIER_MEDIA_TYPES.has(normalized) &&
    normalized !== "image/jpg"
  );
}

export function isUnsupportedVerifierImageUrl(url: string | undefined): boolean {
  if (!url) return false;
  const normalized = unwrapNestedImageUrl(url).toLowerCase();
  try {
    const parsed = new URL(normalized);
    const pathname = parsed.pathname.toLowerCase();
    if (pathname.endsWith(".avif") || pathname.endsWith(".heic")) {
      return true;
    }
    if (pathname.endsWith(".heif")) {
      return true;
    }
    const formatParams = ["auto", "fm", "format", "output"];
    return formatParams.some(
      (param) => parsed.searchParams.get(param)?.toLowerCase() === "avif"
    );
  } catch {
    return (
      normalized.endsWith(".avif") ||
      normalized.endsWith(".heic") ||
      normalized.endsWith(".heif")
    );
  }
}
