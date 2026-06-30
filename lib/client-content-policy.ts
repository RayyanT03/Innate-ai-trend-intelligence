import type {
  DeepDiveRefreshNotificationMatch,
  DeepDiveRefreshNotificationRejection,
  DeepDiveRefreshNotificationSource,
} from "@/lib/deep-dive-refresh-notifications";

const WHITE_LOTUS_RE = /\bwhite\s+lotus\b/i;
const MS_RE = /\b(?:M&S|Marks\s*&\s*Spencer|Marks\s+and\s+Spencer)\b/i;

const MS_KNOWN_PRODUCT_OR_CORPORATE_PATTERNS: RegExp[] = [
  /\bM&S\s*x\b/i,
  /\bMarks\s*(?:&|and)\s*Spencer\s*x\b/i,
  /\bKelly\s+Hoppen\b/i,
  /\b(?:M&S|Marks\s*(?:&|and)\s*Spencer)(?:'s)?\s+Apothecary\b/i,
  /\bNo\.?\s*1\s+Fragrance\b/i,
  /\bSleep\s+Refillable\s+Candle\b/i,
  /\b(?:M&S|Marks\s*(?:&|and)\s*Spencer)\s+(?:boss|chief|CEO|pay|cyber|traineeship|training)\b/i,
  /\bFormer\s+M&S\s+boss\b/i,
  /(?:^|[/.])marksandspencer\.com\b/i,
  /\bcorporate\.marksandspencer\.com\b/i,
  /\bassets\.digitalcontent\.marksandspencer\.app\b/i,
];

function safeText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value == null) return "";
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function recordValue(value: unknown, key: string): string {
  return value && typeof value === "object" && !Array.isArray(value)
    ? safeText((value as Record<string, unknown>)[key])
    : "";
}

export function clientContentExclusionReasonForTrendLike(
  value: unknown
): string | null {
  const title = recordValue(value, "title");
  const slug = recordValue(value, "slug");
  const imageAlt = recordValue(value, "imageAlt");
  const centeredTitleText = [title, slug, imageAlt].join(" ");
  if (WHITE_LOTUS_RE.test(centeredTitleText)) {
    return "white-lotus-overindexed";
  }

  const fullText = safeText(value);
  if (
    MS_KNOWN_PRODUCT_OR_CORPORATE_PATTERNS.some((pattern) =>
      pattern.test(fullText)
    )
  ) {
    return "client-known-ms-product-or-corporate";
  }

  return null;
}

export function isClientContentExcludedTrendLike(value: unknown): boolean {
  return clientContentExclusionReasonForTrendLike(value) !== null;
}

export function clientContentExclusionReasonForNotificationSource(
  source: Pick<
    DeepDiveRefreshNotificationSource,
    "sourceName" | "title" | "articleUrl" | "normalizedUrl" | "description"
  >
): string | null {
  const text = [
    source.sourceName,
    source.title,
    source.articleUrl,
    source.normalizedUrl,
    source.description,
  ].join(" ");
  if (
    MS_RE.test(text) &&
    MS_KNOWN_PRODUCT_OR_CORPORATE_PATTERNS.some((pattern) =>
      pattern.test(text)
    )
  ) {
    return "client-known-ms-notification-source";
  }
  return null;
}

export function isClientContentExcludedNotificationMatch(
  item: DeepDiveRefreshNotificationMatch | DeepDiveRefreshNotificationRejection
): boolean {
  return clientContentExclusionReasonForTrendLike({
    title: item.trendTitle,
    slug: item.slug,
  }) !== null;
}
