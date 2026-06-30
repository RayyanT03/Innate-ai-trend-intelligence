/**
 * Citation URL Verification Evaluator
 *
 * Verifies that URLs cited in LLM-generated output actually resolve.
 * Uses HEAD-then-GET fallback with a concurrency-limited parallel approach.
 */

import type { CitationVerificationMetrics } from "../types";

// ---------------------------------------------------------------------------
// URL extraction helper
// ---------------------------------------------------------------------------

const URL_PATTERN = /^https?:\/\//;

/**
 * Recursively walk a JSON value and collect all string values that look like
 * URLs (start with http:// or https://).
 *
 * Useful for finding URLs embedded anywhere in LLM output, not just in a
 * dedicated citations array.
 */
export function extractUrlsFromData(data: unknown): string[] {
  const urls: string[] = [];

  function walk(value: unknown): void {
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (URL_PATTERN.test(trimmed)) {
        urls.push(trimmed);
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        walk(item);
      }
      return;
    }
    if (value !== null && typeof value === "object") {
      for (const v of Object.values(value as Record<string, unknown>)) {
        walk(v);
      }
    }
  }

  walk(data);
  return urls;
}

// ---------------------------------------------------------------------------
// Concurrency limiter (simple semaphore)
// ---------------------------------------------------------------------------

function createSemaphore(limit: number) {
  let active = 0;
  const queue: Array<() => void> = [];

  function release() {
    active--;
    if (queue.length > 0) {
      active++;
      const next = queue.shift()!;
      next();
    }
  }

  async function acquire(): Promise<void> {
    if (active < limit) {
      active++;
      return;
    }
    return new Promise<void>((resolve) => {
      queue.push(resolve);
    });
  }

  return { acquire, release };
}

// ---------------------------------------------------------------------------
// Single-URL check
// ---------------------------------------------------------------------------

const TIMEOUT_MS = 5_000;

/**
 * Check whether a single URL is reachable.
 *
 * Strategy:
 *  1. Try HEAD with a 5 s timeout (lightweight, no body downloaded).
 *  2. If HEAD fails or times out, fall back to GET with a 5 s timeout
 *     (some servers reject HEAD requests).
 *  3. A URL is "reachable" if the final status is 200-399.
 */
async function checkUrl(
  url: string,
): Promise<{ url: string; status: number | "error"; reachable: boolean }> {
  // Attempt a request with a given method
  async function attempt(method: "HEAD" | "GET"): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      return await fetch(url, {
        method,
        signal: controller.signal,
        // Don't follow too many redirects (native fetch follows ~20 by default, fine)
        redirect: "follow",
        // Avoid downloading large bodies on GET — we only care about status
        headers: { Range: "bytes=0-0" },
      });
    } finally {
      clearTimeout(timer);
    }
  }

  try {
    // Try HEAD first
    const headRes = await attempt("HEAD");
    const reachable = headRes.status >= 200 && headRes.status < 400;
    return { url, status: headRes.status, reachable };
  } catch {
    // HEAD failed — fall back to GET
    try {
      const getRes = await attempt("GET");
      const reachable = getRes.status >= 200 && getRes.status < 400;
      return { url, status: getRes.status, reachable };
    } catch {
      // Both methods failed (network error, DNS failure, timeout, etc.)
      return { url, status: "error", reachable: false };
    }
  }
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

const CONCURRENCY_LIMIT = 5;

/**
 * Verify an array of citation URLs by checking whether each one resolves.
 *
 * - Filters out empty strings and non-http(s) URLs before checking.
 * - Deduplicates URLs so the same link cited multiple times only counts once.
 * - Runs checks in parallel with a concurrency limit of 5.
 *
 * @param citations - Array of URL strings to verify.
 * @returns CitationVerificationMetrics with per-URL results and aggregate rates.
 */
export async function verifyCitations(
  citations: string[],
): Promise<CitationVerificationMetrics> {
  // Filter: keep only valid http(s) URLs, deduplicate
  const seen = new Set<string>();
  const validUrls: string[] = [];
  for (const raw of citations) {
    const url = raw.trim();
    if (url.length === 0) continue;
    if (!URL_PATTERN.test(url)) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    validUrls.push(url);
  }

  if (validUrls.length === 0) {
    return {
      totalUrls: 0,
      reachableUrls: 0,
      unreachableUrls: 0,
      reachabilityRate: 1, // vacuously true
      results: [],
    };
  }

  // Check all URLs with bounded concurrency
  const semaphore = createSemaphore(CONCURRENCY_LIMIT);
  const results = await Promise.all(
    validUrls.map(async (url) => {
      await semaphore.acquire();
      try {
        return await checkUrl(url);
      } finally {
        semaphore.release();
      }
    }),
  );

  const reachableUrls = results.filter((r) => r.reachable).length;
  const unreachableUrls = results.length - reachableUrls;

  return {
    totalUrls: results.length,
    reachableUrls,
    unreachableUrls,
    reachabilityRate: results.length === 0 ? 1 : reachableUrls / results.length,
    results,
  };
}
