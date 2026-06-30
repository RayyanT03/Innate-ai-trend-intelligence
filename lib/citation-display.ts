import type { CitationMetadata, HomeTrend } from "@/types/home";

// Citations cannot be published in the future. Some cached/LLM-generated
// payloads carry erroneous future dates (e.g. a "Jan 2027" publication date
// while we are in 2026); those must never surface as a card's citation date.
// A small tolerance absorbs timezone/clock skew without admitting real future
// dates.
const FUTURE_DATE_TOLERANCE_MS = 2 * 24 * 60 * 60 * 1000;

function isFutureDateValue(value: string | undefined, now: number): boolean {
  if (!value) return false;
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return false;
  return time > now + FUTURE_DATE_TOLERANCE_MS;
}

function hasUsableCitationDate(
  metadata: Pick<
    CitationMetadata,
    "publishedAt" | "modifiedAt" | "effectiveDate"
  >,
  now: number = Date.now()
): boolean {
  return [
    metadata.publishedAt,
    metadata.modifiedAt,
    metadata.effectiveDate,
  ].some((value) => {
    if (!value) return false;
    const time = new Date(value).getTime();
    return !Number.isNaN(time) && !isFutureDateValue(value, now);
  });
}

export function getTrendCitationUrls(trend: HomeTrend): string[] {
  const urls = [trend.sourceUrl, ...(trend.citationUrls || [])].filter(
    (url): url is string => Boolean(url)
  );
  return [...new Set(urls)];
}

export function getPrimaryCitationMetadata(
  trend: HomeTrend
): CitationMetadata | null {
  const now = Date.now();
  const urls = getTrendCitationUrls(trend);
  if (trend.citationMetadata && trend.citationMetadata.length > 0) {
    const byUrl = new Map(trend.citationMetadata.map((item) => [item.url, item]));
    for (const url of urls) {
      const item = byUrl.get(url);
      if (item && hasUsableCitationDate(item, now)) {
        return item;
      }
    }
    const firstDated = trend.citationMetadata.find((item) =>
      hasUsableCitationDate(item, now)
    );
    if (firstDated) return firstDated;
  }

  const proofTimestamp = trend.proofSummary?.find(
    (proof) => proof.timestamp && !isFutureDateValue(proof.timestamp, now)
  )?.timestamp;
  if (proofTimestamp) {
    return {
      url: urls[0] || trend.sourceUrl || "",
      source: trend.source,
      effectiveDate: proofTimestamp,
      dateConfidence: "low",
      fetchStatus: "not_found",
    };
  }

  if (trend.sourceVerifiedAt && !isFutureDateValue(trend.sourceVerifiedAt, now)) {
    return {
      url: urls[0] || trend.sourceUrl || "",
      source: trend.source,
      effectiveDate: trend.sourceVerifiedAt,
      dateConfidence: "low",
      fetchStatus: "not_found",
    };
  }

  return null;
}

export function formatCitationDateLabel(
  metadata: CitationMetadata | null
): string | null {
  const dateValue = selectDisplayDate(metadata);
  if (!dateValue) return null;
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return null;
  const label = date.toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric",
  });
  return metadata?.dateConfidence === "low" ? `Approx. ${label}` : label;
}

export function formatVisibleCitationDateLabel(
  metadata: CitationMetadata | null
): string | null {
  const label = formatCitationDateLabel(metadata);
  if (!label) return null;
  if (label.startsWith("Approx. ")) {
    return `Approx. published ${label.replace("Approx. ", "")}`;
  }
  return `Published ${label}`;
}

function selectDisplayDate(metadata: CitationMetadata | null): string | undefined {
  if (!metadata) return undefined;
  const now = Date.now();
  const dates = [
    metadata.publishedAt,
    metadata.modifiedAt,
    metadata.effectiveDate,
  ]
    .map((value) => {
      if (!value) return null;
      const date = new Date(value);
      const time = date.getTime();
      if (Number.isNaN(time)) return null;
      // Never surface a future publication date — it is always erroneous.
      if (isFutureDateValue(value, now)) return null;
      return { value, time };
    })
    .filter((value): value is { value: string; time: number } => Boolean(value));

  if (dates.length === 0) return undefined;
  dates.sort((a, b) => b.time - a.time);
  return dates[0].value;
}
