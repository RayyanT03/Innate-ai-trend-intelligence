import type { TrendImage } from "@/types/home";

export const REJECTED_PRIMARY_PROVIDER_PREFIX = "rejected-primary";

export function isRejectedPrimaryProvider(
  provider: string | null | undefined
): boolean {
  return (
    typeof provider === "string" &&
    provider.startsWith(REJECTED_PRIMARY_PROVIDER_PREFIX)
  );
}

export function isRejectedPrimaryAuditImage(
  image: Pick<TrendImage, "provider"> | null | undefined
): boolean {
  return isRejectedPrimaryProvider(image?.provider);
}

export function isCuratedFallbackImageUrl(
  url: string | null | undefined
): boolean {
  if (!url) return false;
  return (
    url.startsWith("/images/defaults/") &&
    (url.includes("innate-home-fallback-") ||
      url.includes("innate-beauty-fallback-") ||
      url.includes("innate-beauty-default-square.png"))
  );
}
