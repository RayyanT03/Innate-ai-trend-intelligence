function normalizeSourceUrlCandidate(url: string): string {
  if (!url.startsWith("https://")) {
    return url;
  }

  const duplicateHostMatch = url.match(/^https:\/\/([^/]+)\/https?:\/\/(.+)$/i);
  if (duplicateHostMatch) {
    return `https://${duplicateHostMatch[2]}`;
  }

  const prefixedHostMatch = url.match(/^https:\/\/([^/]+)\/www\.([^/]+)\/(.+)$/i);
  if (prefixedHostMatch) {
    return `https://www.${prefixedHostMatch[2]}/${prefixedHostMatch[3]}`;
  }

  return url;
}

export function unwrapNestedImageUrl(url: string): string {
  if (!url) {
    return url;
  }

  try {
    const parsed = new URL(url);
    if (parsed.pathname.includes("/_next/image")) {
      const nested = parsed.searchParams.get("url");
      if (nested) {
        return unwrapNestedImageUrl(decodeURIComponent(nested));
      }
    }
  } catch {
    return url;
  }

  return url;
}

export function getImageIdentityKey(url: string | undefined): string {
  if (!url) {
    return "";
  }

  const normalized = normalizeSourceUrlCandidate(unwrapNestedImageUrl(url));
  try {
    const parsed = new URL(normalized);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    if (host.endsWith("dwell.com")) {
      const dwellIdMatch = parsed.pathname.match(
        /(\d{10,})[/-](\d{10,})/i
      );
      if (dwellIdMatch) {
        return `${host}:${dwellIdMatch[1]}:${dwellIdMatch[2]}`;
      }
    }
    const pathname = parsed.pathname.replace(/\/+$/, "").toLowerCase();
    return `${host}${pathname}`;
  } catch {
    return normalized.toLowerCase();
  }
}
