import type { HomeTrend } from "@/types/home";
import type { EvidenceArticleRecord } from "@/lib/trend-evidence";

const GENERIC_TERMS = new Set([
  "home",
  "homes",
  "trend",
  "trends",
  "design",
  "decor",
  "space",
  "lifestyle",
  "interior",
  "interiors",
  "consumer",
  "consumers",
  "retail",
  "retailer",
  "retailers",
  "product",
  "products",
  "report",
  "guide",
  "ideas",
  "style",
  "using",
  "being",
  "through",
  "across",
  "around",
  "people",
  "their",
  "these",
  "those",
  "where",
  "which",
  "while",
  "still",
  "into",
  "more",
  "most",
  "this",
  "that",
  "with",
  "from",
  "about",
  "because",
  "creates",
  "creating",
  "expected",
  "continue",
  "continues",
  "draw",
  "treating",
  "leaning",
  "focus",
  "focused",
  "increasingly",
]);

function uniq<T>(values: T[]): T[] {
  return [...new Set(values)];
}

export function normalizeHomeDeepDiveText(value: string): string {
  return value
    .toLowerCase()
    .replace(/&[^;\s]+;/g, " ")
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stemHomeDeepDiveToken(token: string): string {
  if (token.endsWith("ies") && token.length > 5) {
    return `${token.slice(0, -3)}y`;
  }
  if (token.endsWith("s") && token.length > 5) {
    return token.slice(0, -1);
  }
  return token;
}

function tokenizeHomeDeepDiveText(value: string, maxTokens = 24): string[] {
  return uniq(
    normalizeHomeDeepDiveText(value)
      .split(" ")
      .map((token) => stemHomeDeepDiveToken(token))
      .filter((token) => token.length >= 4 && !GENERIC_TERMS.has(token))
      .slice(0, maxTokens)
  );
}

export function tokenizeHomeTrend(trend: HomeTrend): string[] {
  return uniq(
    [
      ...tokenizeHomeDeepDiveText(trend.title, 8),
      ...tokenizeHomeDeepDiveText(
        (trend.proofSummary || [])
          .map((item) => `${item.claim} ${item.source}`)
          .join(" "),
        12
      ),
      ...tokenizeHomeDeepDiveText(trend.notesForDeepDive || "", 8),
      ...tokenizeHomeDeepDiveText(trend.description || "", 8),
    ].slice(0, 24)
  );
}

export function tokenizeHomeCoreTrend(trend: HomeTrend): string[] {
  return uniq(
    [
      ...tokenizeHomeDeepDiveText(trend.title, 8),
      ...tokenizeHomeDeepDiveText(
        (trend.proofSummary || [])
          .map((item) => `${item.claim} ${item.source}`)
          .join(" "),
        10
      ),
      ...tokenizeHomeDeepDiveText(trend.description || "", 8),
    ].slice(0, 18)
  );
}

export function countHomeDeepDiveTermMatches(
  article: EvidenceArticleRecord,
  terms: string[]
): number {
  if (terms.length === 0) {
    return 0;
  }
  const haystackTokens = new Set(
    normalizeHomeDeepDiveText(`${article.title} ${article.description} ${article.body.slice(0, 640)}`)
      .split(" ")
      .map((token) => stemHomeDeepDiveToken(token))
      .filter(Boolean)
  );
  return terms.filter((term) => haystackTokens.has(stemHomeDeepDiveToken(term))).length;
}
