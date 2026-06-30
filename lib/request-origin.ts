export function resolveRequestOrigin(request: Request): string {
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const forwardedHost =
    request.headers.get("x-forwarded-host") || request.headers.get("host");

  if (forwardedProto && forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`.replace(/\/+$/, "");
  }

  try {
    const origin = new URL(request.url).origin;
    if (origin && origin !== "null") {
      return origin.replace(/\/+$/, "");
    }
  } catch {
    // Fall through to env and local defaults.
  }

  const configuredOrigin =
    process.env.NEXT_PUBLIC_SITE_URL || process.env.SITE_URL;
  if (configuredOrigin) {
    return configuredOrigin.replace(/\/+$/, "");
  }

  return "http://127.0.0.1:8082";
}
