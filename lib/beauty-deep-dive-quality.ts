import { existsSync } from "fs";
import { readdir, readFile } from "fs/promises";
import path from "path";
import type { DeepDiveBeautyData } from "@/types/deep-dive-beauty";
import {
  getApprovedSourceNames,
  isApprovedSourceUrl,
  normalizeSourceName,
} from "@/lib/sources";

export interface BeautyQualityReport {
  issues: string[];
  placeholderCount: number;
  metricsTuple: string;
  pressTuple: string;
}

const CACHE_DIR = path.join(process.cwd(), "data", "cache", "beauty");
const TEMP_URL_PATTERNS = [
  "placeholder.co",
  "example.com",
  "via.placeholder",
  "loremflickr",
  "dummyimage.com",
  "picsum.photos",
];
const EXTRA_ALLOWED_BEAUTY_SOURCES = new Set([
  "wgsn",
  "euromonitor",
  "vogue",
  "allure",
  "harpers bazaar",
]);

const BEAUTY_IMAGE_PATHS: Array<Array<string | number>> = [
  ["heroImageUrl"],
  ["pressPulse", "items", 0, "imageUrl"],
  ["pressPulse", "items", 1, "imageUrl"],
  ["pressPulse", "items", 2, "imageUrl"],
  ["socialPulse", "instagram", "images", 0, "url"],
  ["socialPulse", "instagram", "images", 1, "url"],
  ["socialPulse", "instagram", "images", 2, "url"],
  ["socialPulse", "instagram", "images", 3, "url"],
  ["socialPulse", "tiktok", "imageUrl"],
];

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function getByPath(root: unknown, pathParts: Array<string | number>): unknown {
  let current = root as Record<string, unknown> | Array<unknown> | undefined;
  for (const part of pathParts) {
    if (current === null || current === undefined) {
      return undefined;
    }

    if (typeof part === "number") {
      if (!Array.isArray(current) || part >= current.length) {
        return undefined;
      }
      current = current[part] as Record<string, unknown>;
      continue;
    }

    if (Array.isArray(current)) {
      return undefined;
    }

    current = current[part] as Record<string, unknown>;
  }

  return current;
}

function setByPath(
  root: Record<string, unknown>,
  pathParts: Array<string | number>,
  value: unknown
): void {
  let current: Record<string, unknown> | Array<unknown> = root;

  for (let i = 0; i < pathParts.length - 1; i += 1) {
    const part = pathParts[i];

    if (typeof part === "number") {
      if (
        !Array.isArray(current) ||
        part < 0 ||
        part >= current.length ||
        current[part] === undefined ||
        current[part] === null
      ) {
        return;
      }
      current = current[part] as Record<string, unknown>;
      continue;
    }

    if (Array.isArray(current)) {
      return;
    }
    if (current[part] === undefined || current[part] === null) {
      return;
    }
    current = current[part] as Record<string, unknown>;
  }

  const last = pathParts[pathParts.length - 1];
  if (typeof last === "number") {
    if (Array.isArray(current) && last >= 0 && last < current.length) {
      current[last] = value;
    }
    return;
  }

  if (!Array.isArray(current)) {
    current[last] = value;
  }
}

function isTemporaryImageUrl(value: unknown): boolean {
  if (typeof value !== "string") {
    return true;
  }

  const normalized = value.trim().toLowerCase();
  if (!normalized.startsWith("http://") && !normalized.startsWith("https://")) {
    return true;
  }

  return TEMP_URL_PATTERNS.some((pattern) => normalized.includes(pattern));
}

function extractTrendTokens(trendName: string): string[] {
  const stopWords = new Set([
    "the",
    "and",
    "for",
    "with",
    "from",
    "into",
    "trend",
    "beauty",
  ]);

  return normalizeText(trendName)
    .split(" ")
    .filter((token) => token.length >= 4 && !stopWords.has(token));
}

function textContainsTrendSignal(text: string, tokens: string[]): boolean {
  const normalized = normalizeText(text);
  if (!normalized) {
    return false;
  }

  if (tokens.length === 0) {
    return true;
  }

  return tokens.some((token) => normalized.includes(token));
}

function getMetricsTuple(data: DeepDiveBeautyData): string {
  return (data.stats?.items ||
    data.marketDynamics?.metrics?.map((metric) => ({
      label: metric.label,
      value: metric.value,
      chartType: "bar" as const,
    })) ||
    [])
    .map((item) =>
      [
        normalizeText(item.label || ""),
        normalizeText(item.value || ""),
        normalizeText(item.chartType || ""),
      ].join("|")
    )
    .join("||");
}

function getPressTuple(data: DeepDiveBeautyData): string {
  return (
    data.pressPulse?.items?.map((item) => item.headline) ||
    data.pressNews?.items?.map((item) => item.title) ||
    []
  )
    .map((item) => normalizeText(item || ""))
    .join("||");
}

export function collectBeautyImageUrls(data: DeepDiveBeautyData): string[] {
  const urls: string[] = [];
  for (const imagePath of BEAUTY_IMAGE_PATHS) {
    const value = getByPath(data, imagePath);
    if (typeof value === "string" && value.trim()) {
      urls.push(value.trim());
    }
  }
  return urls;
}

export function repairBeautyDeepDiveImages(
  data: DeepDiveBeautyData,
  fallbackPool: string[],
  slug: string
): DeepDiveBeautyData {
  const repaired = JSON.parse(JSON.stringify(data)) as DeepDiveBeautyData;
  if (fallbackPool.length === 0) {
    return repaired;
  }

  for (const imagePath of BEAUTY_IMAGE_PATHS) {
    const value = getByPath(repaired, imagePath);
    if (!isTemporaryImageUrl(value)) {
      continue;
    }

    const indexSeed = `${slug}:${imagePath.join(".")}`;
    const replacement = fallbackPool[hashString(indexSeed) % fallbackPool.length];
    setByPath(repaired as unknown as Record<string, unknown>, imagePath, replacement);
  }

  return repaired;
}

export async function evaluateBeautyDeepDiveQuality(
  data: DeepDiveBeautyData,
  trendName: string
): Promise<BeautyQualityReport> {
  const issues: string[] = [];
  const tokens = extractTrendTokens(trendName);
  const approvedSourceNames = await getApprovedSourceNames("beauty");

  const imageUrls = collectBeautyImageUrls(data);
  const placeholderCount = imageUrls.filter((url) => isTemporaryImageUrl(url)).length;
  if (placeholderCount > 0) {
    issues.push(`contains ${placeholderCount} temporary/placeholder image URLs`);
  }

  const majorSections: Array<{ key: string; text: string }> = [
    {
      key: "hero",
      text: `${data.title} ${data.heroDescription} ${data.heroQuote}`,
    },
  ];

  if (data.stats?.items?.length || data.marketDynamics?.metrics?.length) {
    majorSections.push({
      key: "stats",
      text: `${data.stats?.title || data.marketDynamics?.title || ""} ${(
        data.stats?.items ||
        data.marketDynamics?.metrics ||
        []
      )
        .map((item) => `${item.label} ${item.value} ${"description" in item ? item.description || "" : ""}`)
        .join(" ")}`,
    });
  }

  if (data.intelligence?.reports?.length || data.industryIntelligence?.items?.length) {
    majorSections.push({
      key: "intelligence",
      text: `${data.intelligence?.title || data.industryIntelligence?.title || ""} ${(
        data.intelligence?.reports ||
        data.industryIntelligence?.items ||
        []
      )
        .map((report) =>
          "source" in report
            ? `${report.source} ${report.title} ${report.description}`
            : `${report.sourceLabel} ${report.title} ${report.summary}`
        )
        .join(" ")}`,
    });
  }

  if (data.ingredients?.data?.rows?.length || data.ingredientTrends?.items?.length) {
    majorSections.push({
      key: "ingredients",
      text: `${data.ingredients?.data?.title || data.ingredientTrends?.title || ""} ${(
        data.ingredients?.data?.rows ||
        data.ingredientTrends?.items ||
        []
      )
        .map((row) =>
          "ingredient" in row
            ? `${row.ingredient} ${row.summary}`
            : `${row.label} ${row.value}`
        )
        .join(" ")}`,
    });
  }

  if (data.pressPulse?.items?.length || data.pressNews?.items?.length) {
    majorSections.push({
      key: "pressPulse",
      text: `${data.pressPulse?.title || data.pressNews?.title || ""} ${(
        data.pressPulse?.items ||
        data.pressNews?.items ||
        []
      )
        .map((item) =>
          "publication" in item
            ? `${item.publication} ${item.headline}`
            : `${item.sourceLabel} ${item.title} ${item.summary}`
        )
        .join(" ")}`,
    });
  }

  if (data.socialPulse) {
    majorSections.push({
      key: "socialPulse",
      text: `${data.socialPulse.title} ${data.socialPulse.subtitle} ${data.socialPulse.reddit.threads
        .map((thread) => thread.title)
        .join(" ")}`,
    });
  }

  if (data.retailAudit?.cards?.length || data.productImpacts?.items?.length) {
    majorSections.push({
      key: "retailAudit",
      text: `${data.retailAudit?.title || data.productImpacts?.title || ""} ${
        data.retailAudit?.subtitle || data.productImpacts?.subtitle || ""
      } ${(data.retailAudit?.cards || data.productImpacts?.items || [])
        .map((card) => ("label" in card ? card.label : `${card.title} ${card.summary}`))
        .join(" ")}`,
    });
  }

  if (data.strategicSoWhat) {
    majorSections.push({
      key: "strategicSoWhat",
      text: `${data.strategicSoWhat.title} ${data.strategicSoWhat.description} ${data.strategicSoWhat.takeaways
        .map((item) => item.text)
        .join(" ")}`,
    });
  }

  const irrelevantSections = majorSections
    .filter((section) => !textContainsTrendSignal(section.text, tokens))
    .map((section) => section.key);
  if (irrelevantSections.length > 2) {
    issues.push(
      `sections missing trend-specific signal: ${irrelevantSections.join(", ")}`
    );
  }

  const intelligenceSources = (
    data.intelligence?.reports?.map((report) => report.source) ||
    data.industryIntelligence?.items?.map((item) => item.sourceLabel) ||
    []
  )
    .map((source) => normalizeSourceName(source))
    .filter(Boolean);
  if (intelligenceSources.length > 0 && new Set(intelligenceSources).size < 3) {
    issues.push("intelligence section must include 3 distinct source agencies");
  }
  const unknownIntelligenceSources = intelligenceSources.filter(
    (source) =>
      !approvedSourceNames.has(source) && !EXTRA_ALLOWED_BEAUTY_SOURCES.has(source)
  );
  if (unknownIntelligenceSources.length > 0) {
    issues.push(
      `intelligence contains non-approved sources: ${[
        ...new Set(unknownIntelligenceSources),
      ].join(", ")}`
    );
  }

  const pressSources = (
    data.pressPulse?.items?.map((item) => item.publication) ||
    data.pressNews?.items?.map((item) => item.sourceLabel) ||
    []
  )
    .map((source) => normalizeSourceName(source))
    .filter(Boolean);
  if (pressSources.length > 0 && new Set(pressSources).size < 3) {
    issues.push("press pulse must include 3 distinct publication sources");
  }
  const unknownPressSources = pressSources.filter(
    (source) =>
      !approvedSourceNames.has(source) && !EXTRA_ALLOWED_BEAUTY_SOURCES.has(source)
  );
  if (unknownPressSources.length > 0) {
    issues.push(
      `press pulse contains non-approved publications: ${[
        ...new Set(unknownPressSources),
      ].join(", ")}`
    );
  }
  const pressArticleUrls = (
    data.pressPulse?.items?.map((item) => item.articleUrl || item.citationUrls?.[0] || "") ||
    data.pressNews?.items?.map((item) => item.citationUrls?.[0] || "") ||
    []
  )
    .filter(Boolean);
  const invalidPressUrls = pressArticleUrls.filter(
    (url) => !isApprovedSourceUrl("beauty", url)
  );
  if (pressSources.length > 0 && invalidPressUrls.length > 0) {
    issues.push(
      `press pulse contains non-approved article URLs: ${invalidPressUrls
        .slice(0, 3)
        .join(", ")}`
    );
  }
  const pressItemCount =
    data.pressPulse?.items?.length || data.pressNews?.items?.length || 0;
  if (
    pressSources.length > 0 &&
    pressArticleUrls.length < Math.max(2, pressItemCount - 1)
  ) {
    issues.push("press pulse must include article URLs for source traceability");
  }

  const journalSources = (
    data.academicReportsLegacy?.entries?.map((entry) => entry.journal) ||
    data.academicReports?.items?.map((entry) => entry.sourceLabel) ||
    []
  )
    .map((journal) => normalizeText(journal || ""))
    .filter(Boolean);
  if (journalSources.length > 0 && new Set(journalSources).size < 2) {
    issues.push("academic reports must include at least 2 distinct journals");
  }

  return {
    issues,
    placeholderCount,
    metricsTuple: getMetricsTuple(data),
    pressTuple: getPressTuple(data),
  };
}

async function readActiveBeautyData(
  slug: string
): Promise<DeepDiveBeautyData | null> {
  const dir = path.join(CACHE_DIR, slug);
  const activePath = path.join(dir, "active.txt");
  if (!existsSync(activePath)) {
    return null;
  }

  const activeVersion = (await readFile(activePath, "utf-8")).trim();
  if (!activeVersion || activeVersion === "seed") {
    return null;
  }

  const versionPath = path.join(dir, `${activeVersion}.json`);
  if (!existsSync(versionPath)) {
    return null;
  }

  const content = await readFile(versionPath, "utf-8");
  const parsed = JSON.parse(content) as { data?: DeepDiveBeautyData };
  return parsed.data || null;
}

export async function getBeautyCrossSlugDuplicateIssues(
  current: DeepDiveBeautyData,
  slug: string
): Promise<string[]> {
  if (!existsSync(CACHE_DIR)) {
    return [];
  }

  const slugs = await readdir(CACHE_DIR);
  const currentMetrics = getMetricsTuple(current);
  const currentPress = getPressTuple(current);
  const currentTakeaways = (current.strategicSoWhat?.takeaways || [])
    .map((item) => normalizeText(item.text || ""))
    .join("||");

  const issues: string[] = [];

  for (const otherSlug of slugs) {
    if (otherSlug === slug) {
      continue;
    }

    const otherData = await readActiveBeautyData(otherSlug);
    if (!otherData) {
      continue;
    }

    if (currentMetrics && getMetricsTuple(otherData) === currentMetrics) {
      issues.push(`stats metrics tuple duplicates slug ${otherSlug}`);
    }

    if (currentPress && getPressTuple(otherData) === currentPress) {
      issues.push(`press headline tuple duplicates slug ${otherSlug}`);
    }

    const otherTakeaways = (otherData.strategicSoWhat?.takeaways || [])
      .map((item) => normalizeText(item.text || ""))
      .join("||");
    if (currentTakeaways && otherTakeaways === currentTakeaways) {
      issues.push(`strategic takeaways duplicate slug ${otherSlug}`);
    }
  }

  return issues;
}
