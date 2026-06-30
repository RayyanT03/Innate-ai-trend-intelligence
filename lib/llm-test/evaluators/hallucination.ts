/**
 * Hallucination Evaluator
 *
 * Detects fake URLs, invented statistics, and non-existent publications
 * in LLM-generated JSON output.
 */

import type { HallucinationMetrics } from "../types";

interface Flag {
  type: string;
  path: string;
  value: string;
}

// Keys that may contain URLs
const URL_KEYS = ["url", "link", "href"];

// Keys that contain descriptive text where fabricated stats might appear
const DESCRIPTION_KEYS = [
  "description",
  "summary",
  "abstract",
  "quote",
  "headline",
  "observation",
  "insight",
  "text",
  "content",
  "body",
];

// Keys that reference sources/publications
const SOURCE_KEYS = ["source", "journal", "publication"];

// Allowed URL domain for images
const ALLOWED_URL_DOMAIN = "placeholder.co";

/**
 * Check if a key (case-insensitive) matches any of the given patterns.
 */
function keyMatches(key: string, patterns: string[]): boolean {
  const keyLower = key.toLowerCase();
  return patterns.some(
    (p) => keyLower === p.toLowerCase() || keyLower.includes(p.toLowerCase()),
  );
}

/**
 * Check if a string looks like a URL.
 */
function looksLikeUrl(value: string): boolean {
  return /^https?:\/\//.test(value.trim()) || /^www\./.test(value.trim());
}

/**
 * Check if a URL is from the allowed domain (placeholder.co).
 */
function isAllowedUrl(url: string): boolean {
  try {
    const parsed = new URL(
      url.trim().startsWith("www.") ? `https://${url.trim()}` : url.trim(),
    );
    return parsed.hostname === ALLOWED_URL_DOMAIN || parsed.hostname.endsWith(`.${ALLOWED_URL_DOMAIN}`);
  } catch {
    // If we can't parse it, still check with a simple string match
    return url.includes(ALLOWED_URL_DOMAIN);
  }
}

/**
 * Detect fake URLs: any URL in URL-like fields that isn't from placeholder.co.
 */
function detectFakeUrls(
  data: unknown,
  path: string,
  flags: Flag[],
): void {
  if (Array.isArray(data)) {
    for (let i = 0; i < data.length; i++) {
      detectFakeUrls(data[i], `${path}[${i}]`, flags);
    }
  } else if (data !== null && typeof data === "object") {
    for (const [key, value] of Object.entries(
      data as Record<string, unknown>,
    )) {
      const currentPath = path ? `${path}.${key}` : key;
      if (typeof value === "string" && keyMatches(key, URL_KEYS)) {
        if (looksLikeUrl(value) && !isAllowedUrl(value)) {
          flags.push({ type: "fake_url", path: currentPath, value });
        }
      }
      if (typeof value === "object" && value !== null) {
        detectFakeUrls(value, currentPath, flags);
      }
    }
  }
}

/**
 * Detect fabricated statistics: specific numbers with decimal places
 * combined with % or $ signs in description-like fields, plus round-number
 * fabrications (LLMs love inventing neat percentages like "25% growth").
 */
function detectFabricatedStats(
  data: unknown,
  path: string,
  flags: Flag[],
): void {
  // Pattern: dollar amounts with decimals (e.g., "$4.2 billion", "$12.5M")
  const fabricatedDollar = /\$\d+\.\d+\s*(billion|million|thousand|[BMK])\b/gi;
  // Pattern: percentages with decimals (e.g., "73.5% increase", "12.3%")
  const fabricatedPercent = /\d+\.\d+\s*%/g;
  // Pattern: round-number percentages that LLMs love to fabricate (e.g., "25% growth", "grew 30%")
  const roundPercent = /\b(grew|growth|increase[d]?|rise|rose|up|decline[d]?|drop|down|surged?|jumped?|fell)\s+(?:by\s+)?(\d{2,3})\s*%/gi;
  // Pattern: suspiciously precise market sizes (e.g., "$5 billion market", "$12B industry")
  const roundDollar = /\$\d+\s*(billion|million|[BM])\b/gi;
  // Pattern: unattributed growth claims with specific numbers
  const unattributedGrowth = /\b\d{2,3}\s*%\s*(CAGR|year-over-year|YoY|annually|growth rate)/gi;

  if (Array.isArray(data)) {
    for (let i = 0; i < data.length; i++) {
      detectFabricatedStats(data[i], `${path}[${i}]`, flags);
    }
  } else if (data !== null && typeof data === "object") {
    for (const [key, value] of Object.entries(
      data as Record<string, unknown>,
    )) {
      const currentPath = path ? `${path}.${key}` : key;
      if (typeof value === "string" && keyMatches(key, DESCRIPTION_KEYS)) {
        const dollarMatches = value.match(fabricatedDollar);
        if (dollarMatches) {
          for (const match of dollarMatches) {
            flags.push({
              type: "fabricated_stat",
              path: currentPath,
              value: match,
            });
          }
        }
        const percentMatches = value.match(fabricatedPercent);
        if (percentMatches) {
          for (const match of percentMatches) {
            flags.push({
              type: "fabricated_stat",
              path: currentPath,
              value: match,
            });
          }
        }
        // Phase 5d: Round-number fabrication detection
        const roundPercentMatches = value.match(roundPercent);
        if (roundPercentMatches) {
          for (const match of roundPercentMatches) {
            flags.push({
              type: "round_number_stat",
              path: currentPath,
              value: match,
            });
          }
        }
        const roundDollarMatches = value.match(roundDollar);
        if (roundDollarMatches) {
          for (const match of roundDollarMatches) {
            flags.push({
              type: "round_number_stat",
              path: currentPath,
              value: match,
            });
          }
        }
        const unattributedMatches = value.match(unattributedGrowth);
        if (unattributedMatches) {
          for (const match of unattributedMatches) {
            flags.push({
              type: "unattributed_growth_claim",
              path: currentPath,
              value: match,
            });
          }
        }
      }
      if (typeof value === "object" && value !== null) {
        detectFabricatedStats(value, currentPath, flags);
      }
    }
  }
}

/**
 * Detect fake publications: references in source fields that look invented.
 * Flags "Journal of" with made-up-sounding suffixes and non-placeholder.co URLs.
 */
function detectFakePublications(
  data: unknown,
  path: string,
  flags: Flag[],
): void {
  // "Journal of" followed by overly specific/academic-sounding phrases
  // that LLMs tend to fabricate
  const fakeJournalPattern =
    /\bJournal of\s+(?:Advanced|International|Modern|Global|Applied|Contemporary)\s+\w+/i;

  if (Array.isArray(data)) {
    for (let i = 0; i < data.length; i++) {
      detectFakePublications(data[i], `${path}[${i}]`, flags);
    }
  } else if (data !== null && typeof data === "object") {
    for (const [key, value] of Object.entries(
      data as Record<string, unknown>,
    )) {
      const currentPath = path ? `${path}.${key}` : key;
      if (typeof value === "string" && keyMatches(key, SOURCE_KEYS)) {
        // Check for fake journal names
        if (fakeJournalPattern.test(value)) {
          flags.push({
            type: "fake_publication",
            path: currentPath,
            value,
          });
        }
        // Check for URLs in source fields that aren't placeholder.co
        if (looksLikeUrl(value) && !isAllowedUrl(value)) {
          flags.push({
            type: "fake_publication",
            path: currentPath,
            value,
          });
        }
      }
      if (typeof value === "object" && value !== null) {
        detectFakePublications(value, currentPath, flags);
      }
    }
  }
}

/**
 * Evaluate hallucination signals in LLM-generated JSON output.
 *
 * @param data - Parsed JSON output from the LLM
 * @returns HallucinationMetrics with all detected flags
 */
export function evaluateHallucinations(data: unknown): HallucinationMetrics {
  const flags: Flag[] = [];

  detectFakeUrls(data, "", flags);
  detectFabricatedStats(data, "", flags);
  detectFakePublications(data, "", flags);

  return {
    flagCount: flags.length,
    flags,
  };
}
