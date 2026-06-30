/**
 * Single source of truth for scraping status semantics shown in the admin UI.
 * Maps raw pipeline status values to plain-language labels, visual tones,
 * sort ranks, and one-line help text for non-technical viewers.
 */

export type StatusTone = "success" | "info" | "warning" | "danger" | "neutral";

export interface StatusInfo {
  /** Plain-language label shown in the UI. */
  label: string;
  /** Visual tone driving badge colors. */
  tone: StatusTone;
  /** Sort rank for "best first" ordering (lower = better). */
  rank: number;
  /** Sort rank for "needs attention first" ordering (lower = more urgent). */
  urgency: number;
  /** One-line explanation for the coverage legend. */
  help: string;
}

export const COVERAGE_STATUS: Record<string, StatusInfo> = {
  high_confidence_full_12m: {
    label: "Fully covered",
    tone: "success",
    rank: 0,
    urgency: 4,
    help: "We have this source's articles for the last 12 months and recent scrapes are working.",
  },
  high_confidence_no_recent_12m: {
    label: "Covered, no recent posts",
    tone: "info",
    rank: 1,
    urgency: 3,
    help: "Scraping works, but the source itself hasn't published anything recently.",
  },
  partial_confidence: {
    label: "Partial coverage",
    tone: "warning",
    rank: 2,
    urgency: 0,
    help: "We're only capturing some of this source's content — needs attention.",
  },
  not_article_source: {
    label: "Not an article source",
    tone: "neutral",
    rank: 3,
    urgency: 2,
    help: "This source doesn't publish articles (e.g. a product or data source), so article coverage doesn't apply.",
  },
  blocked: {
    label: "Blocked",
    tone: "danger",
    rank: 4,
    urgency: 1,
    help: "The source is blocking our scraper — no articles can be collected right now.",
  },
  insufficient_evidence: {
    label: "Needs evidence review",
    tone: "warning",
    rank: 5,
    urgency: 2,
    help: "The tracker doesn't yet have enough signals to confirm this source's coverage level.",
  },
  zero_yield: {
    label: "No recent yield",
    tone: "warning",
    rank: 6,
    urgency: 1,
    help: "Recent scrape runs completed but returned no new articles from this source.",
  },
};

export const ARTICLE_STATUS: Record<string, StatusInfo> = {
  collected: {
    label: "Collected",
    tone: "success",
    rank: 0,
    urgency: 3,
    help: "New articles were collected in the latest run.",
  },
  covered_existing: {
    label: "Already covered",
    tone: "info",
    rank: 1,
    urgency: 2,
    help: "No new articles, but existing coverage is current.",
  },
  zero_yield: {
    label: "Zero yield",
    tone: "warning",
    rank: 2,
    urgency: 1,
    help: "The last run found no articles — may need investigation.",
  },
  failed: {
    label: "Failed",
    tone: "danger",
    rank: 3,
    urgency: 0,
    help: "The last collection attempt failed.",
  },
};

export const VALIDATION_STATUS: Record<string, StatusInfo> = {
  pass: {
    label: "Pass",
    tone: "success",
    rank: 0,
    urgency: 2,
    help: "Latest validation passed.",
  },
  warn: {
    label: "Warn",
    tone: "warning",
    rank: 1,
    urgency: 1,
    help: "Latest validation raised warnings.",
  },
  fail: {
    label: "Fail",
    tone: "danger",
    rank: 2,
    urgency: 0,
    help: "Latest validation failed.",
  },
  none: {
    label: "Not validated",
    tone: "neutral",
    rank: 3,
    urgency: 3,
    help: "No validation has run for this source yet.",
  },
};

export const TIER_STATUS: Record<string, StatusInfo> = {
  can_collect_now: {
    label: "Can collect now",
    tone: "success",
    rank: 0,
    urgency: 4,
    help: "Ready for collection.",
  },
  full_collect: {
    label: "Full collect",
    tone: "success",
    rank: 0,
    urgency: 4,
    help: "Full collection is enabled.",
  },
  partial_collect: {
    label: "Partial collect",
    tone: "warning",
    rank: 1,
    urgency: 1,
    help: "Only partial collection is possible.",
  },
  login_required: {
    label: "Login required",
    tone: "warning",
    rank: 2,
    urgency: 2,
    help: "The source requires a login to collect.",
  },
  blocked_or_unclear: {
    label: "Blocked / unclear",
    tone: "danger",
    rank: 3,
    urgency: 0,
    help: "Collection is blocked or the access status is unclear.",
  },
  special_handling: {
    label: "Special handling",
    tone: "info",
    rank: 4,
    urgency: 3,
    help: "This source needs a custom collection approach.",
  },
};

const UNKNOWN_STATUS: StatusInfo = {
  label: "Unknown",
  tone: "neutral",
  rank: 99,
  urgency: 99,
  help: "Status not recognized.",
};

function lookup(map: Record<string, StatusInfo>, value: string | null | undefined): StatusInfo {
  if (!value) return UNKNOWN_STATUS;
  const info = map[value];
  if (info) return info;
  // Fall back to a humanized version of the raw value so new pipeline
  // statuses never render as "Unknown" silently.
  return { ...UNKNOWN_STATUS, label: value.replace(/_/g, " ") };
}

export function coverageInfo(value: string | null | undefined): StatusInfo {
  return lookup(COVERAGE_STATUS, value);
}

export function articleStatusInfo(value: string | null | undefined): StatusInfo {
  return lookup(ARTICLE_STATUS, value);
}

export function validationInfo(value: string | null | undefined): StatusInfo {
  return lookup(VALIDATION_STATUS, value);
}

export function tierInfo(value: string | null | undefined): StatusInfo {
  return lookup(TIER_STATUS, value);
}

/** Tone for a last-run timestamp: fresh (≤7d), aging (≤30d), stale. */
export function lastRunTone(ageDays: number | null): StatusTone {
  if (ageDays === null) return "neutral";
  if (ageDays <= 7) return "success";
  if (ageDays <= 30) return "warning";
  return "danger";
}
