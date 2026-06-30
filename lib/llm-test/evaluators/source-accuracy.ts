/**
 * Source Accuracy Evaluator
 *
 * Checks what percentage of cited sources in LLM-generated JSON
 * come from our actual known source list.
 */

import type { SourceAccuracyMetrics } from "../types";

// Keys that indicate a field references a source
const SOURCE_KEYS = ["source", "publication", "journal", "retailer"];

/**
 * Recursively extract string values from fields whose keys match source patterns.
 */
function extractSourceCitations(
  data: unknown,
  results: string[] = [],
): string[] {
  if (Array.isArray(data)) {
    for (const item of data) {
      extractSourceCitations(item, results);
    }
  } else if (data !== null && typeof data === "object") {
    for (const [key, value] of Object.entries(
      data as Record<string, unknown>,
    )) {
      const keyLower = key.toLowerCase();
      if (
        typeof value === "string" &&
        SOURCE_KEYS.some((sk) => keyLower === sk || keyLower.endsWith(sk))
      ) {
        const trimmed = value.trim();
        if (trimmed.length > 0) {
          results.push(trimmed);
        }
      }
      // Always recurse into nested structures
      if (typeof value === "object" && value !== null) {
        extractSourceCitations(value, results);
      }
    }
  }
  return results;
}

/**
 * Check if a cited source matches any known source via case-insensitive partial match.
 *
 * A citation is valid if:
 * - The known source name appears within the citation (e.g., "Mintel" in "Mintel Reports"), OR
 * - The citation appears within the known source name (e.g., "WGSN" matches "WGSN Trend Forecasting")
 */
function isValidSource(citation: string, knownSources: string[]): boolean {
  const citationLower = citation.toLowerCase();
  return knownSources.some((source) => {
    const sourceLower = source.toLowerCase();
    return citationLower.includes(sourceLower) || sourceLower.includes(citationLower);
  });
}

/**
 * Evaluate source accuracy of LLM-generated JSON output.
 *
 * @param data - Parsed JSON output from the LLM
 * @param knownSources - Flat list of all valid source names
 * @returns SourceAccuracyMetrics with accuracy rate and invalid sources
 */
export function evaluateSourceAccuracy(
  data: unknown,
  knownSources: string[],
): SourceAccuracyMetrics {
  const citations = extractSourceCitations(data);
  const invalidSources: string[] = [];
  let validCitations = 0;

  for (const citation of citations) {
    if (isValidSource(citation, knownSources)) {
      validCitations++;
    } else {
      // Only add unique invalid sources
      if (!invalidSources.includes(citation)) {
        invalidSources.push(citation);
      }
    }
  }

  const totalCitations = citations.length;
  const accuracyRate = totalCitations === 0 ? 1 : validCitations / totalCitations;

  return {
    totalCitations,
    validCitations,
    accuracyRate,
    invalidSources,
  };
}
