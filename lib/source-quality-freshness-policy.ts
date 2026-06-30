export const DEFAULT_SOURCE_QUALITY_FRESHNESS_WINDOW_MONTHS = 7;
export const DAYS_PER_APPROXIMATE_MONTH = 30;
export const DEFAULT_SOURCE_QUALITY_FRESHNESS_WINDOW_DAYS =
  DEFAULT_SOURCE_QUALITY_FRESHNESS_WINDOW_MONTHS * DAYS_PER_APPROXIMATE_MONTH;

export interface SourceQualityFreshnessPolicyOptions {
  minFreshnessDate?: string;
  freshnessWindowDays?: number;
  freshnessWindowMonths?: number;
  freshnessNow?: string | Date;
  env?: Record<string, string | undefined>;
}

export interface SourceQualityFreshnessPolicy {
  minFreshnessDate: string;
  minFreshnessMs: number;
  mode: "exact-date" | "rolling-days" | "rolling-months";
  source: "option" | "env" | "default";
  windowDays?: number;
  windowMonths?: number;
  nowIso: string;
}

function envValue(
  env: Record<string, string | undefined>,
  name: string
): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}

function positiveNumber(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : undefined;
  }
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function utcDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
}

function normalizeDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const candidate = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value}T00:00:00.000Z`
    : value;
  const parsed = Date.parse(candidate);
  if (!Number.isFinite(parsed)) return undefined;
  const date = utcDay(new Date(parsed));
  const year = date.getUTCFullYear();
  if (year < 2000 || year > 2030) return undefined;
  return date.toISOString();
}

function normalizeNow(value: SourceQualityFreshnessPolicyOptions["freshnessNow"]): Date {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return utcDay(value);
  }
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return utcDay(new Date(parsed));
  }
  return utcDay(new Date());
}

export function resolveSourceQualityFreshnessPolicy(
  options: SourceQualityFreshnessPolicyOptions = {}
): SourceQualityFreshnessPolicy {
  const env = options.env || process.env;
  const now = normalizeNow(options.freshnessNow);
  const optionDate = normalizeDate(options.minFreshnessDate);
  if (optionDate) {
    return {
      minFreshnessDate: optionDate,
      minFreshnessMs: Date.parse(optionDate),
      mode: "exact-date",
      source: "option",
      nowIso: now.toISOString(),
    };
  }

  const optionDays = positiveNumber(options.freshnessWindowDays);
  if (optionDays) {
    const days = Math.round(optionDays);
    const minFreshnessDate = new Date(
      now.getTime() - days * 24 * 60 * 60 * 1000
    ).toISOString();
    return {
      minFreshnessDate,
      minFreshnessMs: Date.parse(minFreshnessDate),
      mode: "rolling-days",
      source: "option",
      windowDays: days,
      nowIso: now.toISOString(),
    };
  }

  const optionMonths = positiveNumber(options.freshnessWindowMonths);
  if (optionMonths) {
    const months = Math.round(optionMonths);
    const days = months * DAYS_PER_APPROXIMATE_MONTH;
    const minFreshnessDate = new Date(
      now.getTime() - days * 24 * 60 * 60 * 1000
    ).toISOString();
    return {
      minFreshnessDate,
      minFreshnessMs: Date.parse(minFreshnessDate),
      mode: "rolling-months",
      source: "option",
      windowDays: days,
      windowMonths: months,
      nowIso: now.toISOString(),
    };
  }

  const envDate = normalizeDate(envValue(env, "SOURCE_QUALITY_MIN_FRESHNESS_DATE"));
  if (envDate) {
    return {
      minFreshnessDate: envDate,
      minFreshnessMs: Date.parse(envDate),
      mode: "exact-date",
      source: "env",
      nowIso: now.toISOString(),
    };
  }

  const envDays = positiveNumber(envValue(env, "SOURCE_QUALITY_FRESHNESS_WINDOW_DAYS"));
  if (envDays) {
    const days = Math.round(envDays);
    const minFreshnessDate = new Date(
      now.getTime() - days * 24 * 60 * 60 * 1000
    ).toISOString();
    return {
      minFreshnessDate,
      minFreshnessMs: Date.parse(minFreshnessDate),
      mode: "rolling-days",
      source: "env",
      windowDays: days,
      nowIso: now.toISOString(),
    };
  }

  const envMonths = positiveNumber(envValue(env, "SOURCE_QUALITY_FRESHNESS_WINDOW_MONTHS"));
  const months = envMonths || DEFAULT_SOURCE_QUALITY_FRESHNESS_WINDOW_MONTHS;
  const source: SourceQualityFreshnessPolicy["source"] = optionMonths
    ? "option"
    : envMonths
      ? "env"
      : "default";
  const roundedMonths = Math.round(months);
  const days = roundedMonths * DAYS_PER_APPROXIMATE_MONTH;
  const minFreshnessDate = new Date(
    now.getTime() - days * 24 * 60 * 60 * 1000
  ).toISOString();
  return {
    minFreshnessDate,
    minFreshnessMs: Date.parse(minFreshnessDate),
    mode: "rolling-months",
    source,
    windowDays: days,
    windowMonths: roundedMonths,
    nowIso: now.toISOString(),
  };
}

export function sourceQualityFreshnessPolicySummary(
  policy = resolveSourceQualityFreshnessPolicy()
): Record<string, string | number | undefined> {
  return {
    minFreshnessDate: policy.minFreshnessDate,
    mode: policy.mode,
    source: policy.source,
    windowDays: policy.windowDays,
    windowMonths: policy.windowMonths,
    nowIso: policy.nowIso,
  };
}

export function sourceQualityFreshnessPolicyText(
  policy = resolveSourceQualityFreshnessPolicy()
): string {
  const date = policy.minFreshnessDate.slice(0, 10);
  return [
    `Freshness must be on or after ${date} UTC.`,
    `Visible updated, revised, reviewed, or modified dates on or after ${date} count even when a page was first published earlier.`,
    "Publication or update dates after the current run date are not valid freshness evidence.",
    "A bare year signal such as 2025 or 2026 is not enough when no reliable exact publish/update date is available.",
  ].join(" ");
}
