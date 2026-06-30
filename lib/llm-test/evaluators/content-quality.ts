/**
 * Content Quality Evaluator
 *
 * Measures description richness, uniqueness, and specificity
 * in LLM-generated JSON output. Returns a 0-100 composite score.
 */

import type { ContentQualityMetrics } from "../types";

// Keys that indicate a field contains descriptive text
const DESCRIPTION_KEYS = [
  "description",
  "summary",
  "abstract",
  "quote",
  "headline",
  "observation",
];

/**
 * Recursively extract all string values from an unknown data structure.
 */
function extractAllStrings(data: unknown, results: string[] = []): string[] {
  if (typeof data === "string") {
    results.push(data);
  } else if (Array.isArray(data)) {
    for (const item of data) {
      extractAllStrings(item, results);
    }
  } else if (data !== null && typeof data === "object") {
    for (const value of Object.values(data as Record<string, unknown>)) {
      extractAllStrings(value, results);
    }
  }
  return results;
}

/**
 * Recursively extract string values whose keys match description-like patterns.
 */
function extractDescriptionStrings(
  data: unknown,
  results: string[] = [],
): string[] {
  if (Array.isArray(data)) {
    for (const item of data) {
      extractDescriptionStrings(item, results);
    }
  } else if (data !== null && typeof data === "object") {
    for (const [key, value] of Object.entries(
      data as Record<string, unknown>,
    )) {
      const keyLower = key.toLowerCase();
      if (
        typeof value === "string" &&
        DESCRIPTION_KEYS.some((dk) => keyLower.includes(dk))
      ) {
        results.push(value);
      }
      // Always recurse into nested structures
      if (typeof value === "object" && value !== null) {
        extractDescriptionStrings(value, results);
      }
    }
  }
  return results;
}

/**
 * Tokenize a string into a lowercase word set (for Jaccard comparison).
 */
function wordSet(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 0),
  );
}

/**
 * Compute Jaccard distance between two sets: 1 - |A intersect B| / |A union B|.
 * Returns 1.0 if both sets are empty (no overlap possible).
 */
function jaccardDistance(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1.0;

  let intersectionSize = 0;
  a.forEach((item) => {
    if (b.has(item)) intersectionSize++;
  });
  const unionSize = a.size + b.size - intersectionSize;
  if (unionSize === 0) return 1.0;

  return 1 - intersectionSize / unionSize;
}

/**
 * Score richness: average word count of all strings.
 * Score 100 if avg >= 20 words, scale linearly below.
 */
function scoreRichness(strings: string[]): number {
  if (strings.length === 0) return 0;

  const totalWords = strings.reduce((sum, s) => {
    const words = s.split(/\s+/).filter((w) => w.length > 0);
    return sum + words.length;
  }, 0);

  const avgWordCount = totalWords / strings.length;
  return Math.min(100, Math.round((avgWordCount / 20) * 100));
}

/**
 * Score uniqueness: average pairwise Jaccard distance between description fields.
 * Score 100 if avg distance >= 0.8, scale linearly below.
 */
function scoreUniqueness(descriptions: string[]): number {
  if (descriptions.length <= 1) return 100; // single or no descriptions are trivially unique

  const sets = descriptions.map(wordSet);
  let totalDistance = 0;
  let pairCount = 0;

  for (let i = 0; i < sets.length; i++) {
    for (let j = i + 1; j < sets.length; j++) {
      totalDistance += jaccardDistance(sets[i], sets[j]);
      pairCount++;
    }
  }

  const avgDistance = totalDistance / pairCount;
  return Math.min(100, Math.round((avgDistance / 0.8) * 100));
}

/**
 * Score specificity: count specific indicators (numbers, dates, brand names,
 * publications, percentages, dollar amounts) in description-like fields.
 * Score = min(100, (specificCount / totalDescriptions) * 50).
 */
function scoreSpecificity(descriptions: string[]): number {
  if (descriptions.length === 0) return 0;

  // Patterns that indicate specific, grounded content
  const specificPatterns = [
    /\b\d{4}\b/g, // Years (e.g., 2024, 2025, 2026, 2027)
    /\d+(\.\d+)?%/g, // Percentages
    /\$[\d,.]+(\s*(billion|million|thousand|B|M|K))?/gi, // Dollar amounts
    /\b\d+(\.\d+)?\s*(billion|million|thousand)/gi, // Numeric amounts
    /\b[A-Z][a-z]+(?:\s[A-Z][a-z]+)+\b/g, // Proper nouns (multi-word capitalized)
  ];

  let specificCount = 0;

  for (const desc of descriptions) {
    for (const pattern of specificPatterns) {
      const matches = desc.match(pattern);
      if (matches) {
        specificCount += matches.length;
      }
    }
  }

  return Math.min(100, Math.round((specificCount / descriptions.length) * 50));
}

/**
 * Evaluate content quality of LLM-generated JSON output.
 *
 * @param data - Parsed JSON output from the LLM
 * @returns ContentQualityMetrics with composite score and sub-scores
 */
export function evaluateContentQuality(data: unknown): ContentQualityMetrics {
  const allStrings = extractAllStrings(data);
  const descriptions = extractDescriptionStrings(data);

  const richness = scoreRichness(allStrings);
  const uniqueness = scoreUniqueness(descriptions);
  const specificity = scoreSpecificity(descriptions);
  const score = Math.round((richness + uniqueness + specificity) / 3);

  return { score, richness, uniqueness, specificity };
}
