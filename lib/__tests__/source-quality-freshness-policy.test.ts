import { describe, expect, it } from "vitest";

import {
  DEFAULT_SOURCE_QUALITY_FRESHNESS_WINDOW_DAYS,
  resolveSourceQualityFreshnessPolicy,
  sourceQualityFreshnessPolicyText,
} from "@/lib/source-quality-freshness-policy";

describe("source quality freshness policy", () => {
  it("defaults to a seven-month rolling cutoff", () => {
    const policy = resolveSourceQualityFreshnessPolicy({
      freshnessNow: "2026-05-27T12:34:00.000Z",
      env: {},
    });

    expect(policy).toMatchObject({
      mode: "rolling-months",
      source: "default",
      windowMonths: 7,
      windowDays: DEFAULT_SOURCE_QUALITY_FRESHNESS_WINDOW_DAYS,
      nowIso: "2026-05-27T00:00:00.000Z",
      minFreshnessDate: "2025-10-29T00:00:00.000Z",
    });
  });

  it("lets explicit month and day windows override environment dates", () => {
    expect(
      resolveSourceQualityFreshnessPolicy({
        freshnessWindowMonths: 6,
        freshnessNow: "2026-05-27T00:00:00.000Z",
        env: { SOURCE_QUALITY_MIN_FRESHNESS_DATE: "2025-01-01" },
      })
    ).toMatchObject({
      mode: "rolling-months",
      source: "option",
      windowMonths: 6,
      minFreshnessDate: "2025-11-28T00:00:00.000Z",
    });

    expect(
      resolveSourceQualityFreshnessPolicy({
        freshnessWindowDays: 240,
        freshnessNow: "2026-05-27T00:00:00.000Z",
        env: { SOURCE_QUALITY_MIN_FRESHNESS_DATE: "2025-01-01" },
      })
    ).toMatchObject({
      mode: "rolling-days",
      source: "option",
      windowDays: 240,
      minFreshnessDate: "2025-09-29T00:00:00.000Z",
    });
  });

  it("uses an exact date when explicitly configured", () => {
    const policy = resolveSourceQualityFreshnessPolicy({
      minFreshnessDate: "2025-11-01",
      freshnessNow: "2026-05-27T00:00:00.000Z",
      env: {},
    });

    expect(policy).toMatchObject({
      mode: "exact-date",
      source: "option",
      minFreshnessDate: "2025-11-01T00:00:00.000Z",
    });
    expect(sourceQualityFreshnessPolicyText(policy)).toContain("2025-11-01");
    expect(sourceQualityFreshnessPolicyText(policy)).toContain(
      "bare year signal"
    );
  });
});
