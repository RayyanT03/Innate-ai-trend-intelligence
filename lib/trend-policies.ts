import "server-only";

import path from "path";
import { existsSync, readFileSync } from "fs";
import { getSources, normalizeSourceName, type SourceData } from "@/lib/sources";
import { readJSON } from "@/lib/data";

export type TrendPolicySurface = "hub" | "deep-dive";
export type TrendPolicyCategory =
  | "home-overview"
  | "beauty-overview"
  | "beauty-skin-body"
  | "home"
  | "beauty";
export type TrendSourceCategory = "home" | "beauty";
export type TrendRetrievalMode = "scraped" | "hybrid" | "legacy";
export type TrendWindowUnit = "day" | "month";

export interface TrendSourceRule {
  sourceName: string;
  includeUrlPatterns?: string[];
  excludeUrlPatterns?: string[];
  includeTerms?: string[];
  excludeTerms?: string[];
}

export interface TrendGenerationPolicy {
  surface: TrendPolicySurface;
  category: TrendPolicyCategory;
  sourceCategory: TrendSourceCategory;
  sectionKey: string;
  retrievalMode: TrendRetrievalMode;
  lookback: {
    unit: TrendWindowUnit;
    value: number;
  };
  freshnessMaxAgeDays: number;
  defaultSourceGroups: string[];
  usagePolicySections?: string[];
  minArticleCount: number;
  minDistinctSources: number;
  minCitationsPerTrend: number;
  articleSelectionLimit: number;
  initialEvidencePerTrend: number;
  finalEvidencePerTrend: number;
  autoRefreshOnInsufficient: boolean;
  refreshProfile?: string;
  refreshMaxSources?: number;
  blockedSourceNames?: string[];
  relevanceIncludeTerms?: string[];
  relevanceExcludeTerms?: string[];
  minimumRelevanceScore?: number;
  sourceRules?: TrendSourceRule[];
  promptVariant?: "baseline" | "cross-source" | "seasonal-signal" | "strict-grounding";
}

interface TrendGenerationPolicyConfig {
  version: number;
  policies: TrendGenerationPolicy[];
}

interface SourceUsagePolicyRow {
  source_name: string;
  surface: string;
  section: string;
  weight: number;
}

function getPolicyPath(): string {
  return process.env.TREND_GENERATION_POLICY_PATH
    ? path.resolve(process.env.TREND_GENERATION_POLICY_PATH)
    : path.join(process.cwd(), "data", "config", "trend-generation-policies.json");
}

function getSourceUsagePolicyPath(): string {
  return process.env.SOURCE_USAGE_POLICY_PATH
    ? path.resolve(process.env.SOURCE_USAGE_POLICY_PATH)
    : path.join(process.cwd(), "data-collection", "config", "source-usage-policy.json");
}

function getPrioritySourcesPath(): string {
  return process.env.PRIORITY_SOURCES_PATH
    ? path.resolve(process.env.PRIORITY_SOURCES_PATH)
    : path.join(process.cwd(), "data-collection", "sources", "high_priority_sources.csv");
}

function parseCsv(content: string): Array<Record<string, string>> {
  const lines = content.trim().split("\n");
  if (lines.length < 2) {
    return [];
  }

  const headers = lines[0].split(",").map((entry) => entry.trim());
  return lines.slice(1).map((line) => {
    const values = line.split(",").map((entry) => entry.trim());
    return Object.fromEntries(headers.map((header, index) => [header, values[index] || ""]));
  });
}

function mapCategoryToSurface(
  sourceCategory: TrendSourceCategory
): "home" | "beauty" {
  return sourceCategory === "beauty" ? "beauty" : "home";
}

async function readPolicyConfig(): Promise<TrendGenerationPolicyConfig> {
  return readJSON<TrendGenerationPolicyConfig>(getPolicyPath());
}

function readSourceUsagePolicies(): SourceUsagePolicyRow[] {
  const sourceUsagePolicyPath = getSourceUsagePolicyPath();
  if (!existsSync(sourceUsagePolicyPath)) {
    return [];
  }

  const parsed = JSON.parse(
    readFileSync(sourceUsagePolicyPath, "utf8")
  ) as { policies?: SourceUsagePolicyRow[] };
  return Array.isArray(parsed.policies) ? parsed.policies : [];
}

function readPrioritySourceMap(): Map<string, { tracks: string[]; level: string }> {
  const prioritySourcesPath = getPrioritySourcesPath();
  if (!existsSync(prioritySourcesPath)) {
    return new Map();
  }

  const rows = parseCsv(readFileSync(prioritySourcesPath, "utf8"));
  const map = new Map<string, { tracks: string[]; level: string }>();

  for (const row of rows) {
    if ((row.active || "").toLowerCase() === "no") {
      continue;
    }
    const key = normalizeSourceName(row.source_name || "");
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        tracks: row.priority_track ? [row.priority_track] : [],
        level: row.priority_level || "",
      });
      continue;
    }
    existing.tracks = [...new Set([...existing.tracks, row.priority_track].filter(Boolean))];
    if (!existing.level && row.priority_level) {
      existing.level = row.priority_level;
    }
  }

  return map;
}

export async function getTrendGenerationPolicy(scope: {
  surface: TrendPolicySurface;
  category: TrendPolicyCategory;
  sectionKey: string;
  sourceGroups?: string[];
}): Promise<TrendGenerationPolicy> {
  const config = await readPolicyConfig();
  const found = config.policies.find(
    (policy) =>
      policy.surface === scope.surface &&
      policy.category === scope.category &&
      policy.sectionKey === scope.sectionKey
  );

  if (!found) {
    throw new Error(
      `No trend generation policy for ${scope.surface}:${scope.category}:${scope.sectionKey}`
    );
  }

  return {
    ...found,
    defaultSourceGroups:
      scope.sourceGroups && scope.sourceGroups.length > 0
        ? [...new Set(scope.sourceGroups)]
        : [...new Set(found.defaultSourceGroups || [])],
  };
}

export async function getAllowedSourceNamesForPolicy(
  policy: TrendGenerationPolicy
): Promise<string[]> {
  const sourceData = await getSources(policy.sourceCategory);
  const blocked = new Set(
    (policy.blockedSourceNames || []).map((name) => normalizeSourceName(name))
  );

  return getAllowedSourceNamesForGroups(
    sourceData,
    policy.defaultSourceGroups
  ).filter((sourceName) => !blocked.has(normalizeSourceName(sourceName)));
}

export function getAllowedSourceNamesForGroups(
  sourceData: SourceData,
  sourceGroups?: string[]
): string[] {
  const requestedGroups =
    sourceGroups && sourceGroups.length > 0
      ? sourceGroups.filter((group) => group in sourceData)
      : Object.keys(sourceData);

  const all = requestedGroups.flatMap((group) => sourceData[group] || []);
  return [...new Set(all.filter(Boolean))];
}

export async function getWeightedSourcesForPolicy(
  policy: TrendGenerationPolicy
): Promise<Map<string, number>> {
  const [allowedSourceNames, sourceData] = await Promise.all([
    getAllowedSourceNamesForPolicy(policy),
    getSources(policy.sourceCategory),
  ]);

  const allowedNormalized = new Set(
    allowedSourceNames.map((name) => normalizeSourceName(name))
  );
  const sourceUsagePolicies = readSourceUsagePolicies();
  const priorityMap = readPrioritySourceMap();
  const surfaceKey = mapCategoryToSurface(policy.sourceCategory);
  const sectionAliases = new Set(policy.usagePolicySections || []);
  sectionAliases.add("*");

  const out = new Map<string, number>();

  for (const [groupName, sourceNames] of Object.entries(sourceData)) {
    for (const sourceName of sourceNames) {
      const normalized = normalizeSourceName(sourceName);
      if (!allowedNormalized.has(normalized)) {
        continue;
      }

      const explicitMatches = sourceUsagePolicies.filter((row) => {
        if (normalizeSourceName(row.source_name) !== normalized) {
          return false;
        }
        if (row.surface !== surfaceKey) {
          return false;
        }
        return sectionAliases.has(row.section) || row.section === "*";
      });

      if (explicitMatches.length > 0) {
        const weight = explicitMatches.reduce(
          (max, row) => Math.max(max, Number(row.weight || 0)),
          0
        );
        out.set(normalized, weight);
        continue;
      }

      const priority = priorityMap.get(normalized);
      if (priority?.tracks.includes(surfaceKey)) {
        out.set(normalized, 4);
        continue;
      }

      if (groupName === "social") {
        out.set(normalized, 2);
        continue;
      }

      out.set(normalized, 3);
    }
  }

  return out;
}

export async function getRequiredSourceNamesForPolicy(
  policy: TrendGenerationPolicy
): Promise<string[]> {
  const weighted = await getWeightedSourcesForPolicy(policy);
  const sourceData = await getSources(policy.sourceCategory);
  const reverseLookup = new Map<string, string>();
  for (const values of Object.values(sourceData)) {
    for (const sourceName of values) {
      reverseLookup.set(normalizeSourceName(sourceName), sourceName);
    }
  }

  return [...weighted.entries()]
    .filter(([, weight]) => weight >= 5)
    .map(([normalized]) => reverseLookup.get(normalized) || normalized);
}

export function formatPolicyHorizon(policy: TrendGenerationPolicy): string {
  if (policy.lookback.unit === "day") {
    return `${policy.lookback.value} day`;
  }
  return `${policy.lookback.value} month`;
}

export function getPolicyRefreshProfile(policy: TrendGenerationPolicy): string {
  if (policy.refreshProfile) {
    return policy.refreshProfile;
  }

  if (policy.lookback.unit === "day" && policy.lookback.value <= 7) {
    return "1w_fast";
  }
  if (policy.lookback.unit === "month" && policy.lookback.value <= 1) {
    return "1m_refresh";
  }
  return "3m_append";
}
