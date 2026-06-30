import { describe, expect, it } from "vitest";
import {
  formatPolicyHorizon,
  getAllowedSourceNamesForPolicy,
  getPolicyRefreshProfile,
  getRequiredSourceNamesForPolicy,
  getTrendGenerationPolicy,
  getWeightedSourcesForPolicy,
} from "@/lib/trend-policies";
import { normalizeSourceName } from "@/lib/sources";

describe("trend policies", () => {
  it("loads the home emerging policy with scraped retrieval and weighted sources", async () => {
    const policy = await getTrendGenerationPolicy({
      surface: "hub",
      category: "home-overview",
      sectionKey: "emerging",
    });

    expect(policy.retrievalMode).toBe("scraped");
    expect(policy.lookback).toEqual({ unit: "month", value: 12 });
    expect(formatPolicyHorizon(policy)).toBe("12 month");
    expect(getPolicyRefreshProfile(policy)).toBe("3m_append");

    const weights = await getWeightedSourcesForPolicy(policy);
    expect(weights.get(normalizeSourceName("Dwell"))).toBe(5);
    expect(weights.get(normalizeSourceName("Stylist"))).toBe(3);

    const requiredSources = await getRequiredSourceNamesForPolicy(policy);
    expect(requiredSources).toContain("Dwell");
    expect(requiredSources).not.toContain("Stylist");
  });

  it("grounds home sustained on scraped Home evidence", async () => {
    const policy = await getTrendGenerationPolicy({
      surface: "hub",
      category: "home-overview",
      sectionKey: "sustained",
    });

    expect(policy.retrievalMode).toBe("scraped");
    expect(policy.autoRefreshOnInsufficient).toBe(false);
    expect(policy.promptVariant).toBe("strict-grounding");
    expect(policy.minCitationsPerTrend).toBe(4);
  });

  it("grounds beauty sustained on scraped Beauty evidence", async () => {
    const policy = await getTrendGenerationPolicy({
      surface: "hub",
      category: "beauty-overview",
      sectionKey: "sustained",
    });

    expect(policy.retrievalMode).toBe("scraped");
    expect(policy.autoRefreshOnInsufficient).toBe(false);
    expect(policy.promptVariant).toBe("strict-grounding");
  });

  it("filters blocked sources out of a policy allowlist", async () => {
    const policy = await getTrendGenerationPolicy({
      surface: "hub",
      category: "home-overview",
      sectionKey: "point-in-time",
    });

    const allowedSources = await getAllowedSourceNamesForPolicy(policy);
    expect(allowedSources).not.toContain("Dazed Digital");
    expect(allowedSources).not.toContain("Coveteur");
    expect(allowedSources).toContain("Country Living");
  });

  it("respects scoped home source groups for point-in-time and excludes home brands", async () => {
    const policy = await getTrendGenerationPolicy({
      surface: "hub",
      category: "home-overview",
      sectionKey: "point-in-time",
    });

    const allowedSources = await getAllowedSourceNamesForPolicy(policy);
    expect(allowedSources).toContain("Country Living");
    expect(allowedSources).not.toContain("Aery");
    expect(allowedSources).not.toContain("Wildsmith");
    expect(allowedSources).not.toContain("Homecourt");
  });

  it("tightens beauty short-horizon policies against noisy mixed-topic sources", async () => {
    const policy = await getTrendGenerationPolicy({
      surface: "hub",
      category: "beauty-overview",
      sectionKey: "point-in-time",
    });

    const allowedSources = await getAllowedSourceNamesForPolicy(policy);
    expect(allowedSources).not.toContain("Aery");
    expect(allowedSources).not.toContain("Wildsmith");
    expect(allowedSources).not.toContain("Playbook of Beauty");
    expect(allowedSources).toContain("Cult Beauty");
  });

  it("applies explicit Beauty source weighting for culture and market signals", async () => {
    const pointInTimePolicy = await getTrendGenerationPolicy({
      surface: "hub",
      category: "beauty-overview",
      sectionKey: "point-in-time",
    });
    const sustainedPolicy = await getTrendGenerationPolicy({
      surface: "hub",
      category: "beauty-overview",
      sectionKey: "sustained",
    });

    const pointInTimeWeights = await getWeightedSourcesForPolicy(pointInTimePolicy);
    const sustainedWeights = await getWeightedSourcesForPolicy(sustainedPolicy);

    expect(pointInTimeWeights.get(normalizeSourceName("Cult Beauty"))).toBe(5);
    expect(pointInTimeWeights.get(normalizeSourceName("Beauty Bay"))).toBe(5);
    expect(pointInTimeWeights.get(normalizeSourceName("Space NK"))).toBe(4);
    expect(sustainedWeights.get(normalizeSourceName("Mintel"))).toBe(5);
    expect(
      sustainedWeights.get(normalizeSourceName("Business of Beauty (Business of Fashion)"))
    ).toBe(5);
  });
});
