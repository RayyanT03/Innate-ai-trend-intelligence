import fs from "node:fs";
import path from "node:path";

import {
  extractVisibleDeepDiveSourceItems,
  normalizeDeepDiveSourceUrl,
} from "@/lib/deep-dive-source-quality";
import {
  clientContentExclusionReasonForNotificationSource,
  isClientContentExcludedNotificationMatch,
  isClientContentExcludedTrendLike,
} from "@/lib/client-content-policy";
import type {
  DeepDiveRefreshNotificationLedger,
  DeepDiveRefreshNotificationOutcome,
  DeepDiveRefreshNotificationRun,
  DeepDiveRefreshNotificationSource,
  DeepDiveRefreshNotificationStats,
} from "@/lib/deep-dive-refresh-notifications";

export type DeepDiveTargetSafetyCategory = "home" | "beauty";

export interface HubDeepDiveTargetEntry {
  category: DeepDiveTargetSafetyCategory;
  slug: string;
  key: string;
  title?: string;
  statuses: string[];
  promoted: boolean;
  ready: boolean;
  linked: boolean;
  cardPoolPaths: string[];
}

export interface CurrentHubDeepDiveTargetIndex {
  entriesByKey: Map<string, HubDeepDiveTargetEntry>;
  promotedKeys: Set<string>;
  readyPromotedKeys: Set<string>;
  linkedKeys: Set<string>;
}

export interface DeepDiveTargetPayloadSafety {
  safe: boolean;
  key: string;
  category: DeepDiveTargetSafetyCategory;
  slug: string;
  promoted: boolean;
  ready: boolean;
  realVisibleSourceUrlCount: number;
  strongTemplateMarkers: string[];
  reasons: string[];
}

export interface DeepDiveTargetSafetyOptions {
  cacheRoot?: string;
  index?: CurrentHubDeepDiveTargetIndex;
  requirePromoted?: boolean;
  requireReady?: boolean;
  requireRealVisibleSources?: boolean;
  blockStrongTemplateMarkers?: boolean;
}

export interface HubSectionDeepDiveLinkSafety {
  safe: boolean;
  category: DeepDiveTargetSafetyCategory;
  slugs: string[];
  unsafeTargets: Array<{
    category: DeepDiveTargetSafetyCategory;
    slug: string;
    key: string;
    reasons: string[];
  }>;
}

const CATEGORY_ROOTS: Record<DeepDiveTargetSafetyCategory, string> = {
  home: "home-overview",
  beauty: "beauty-overview",
};

const TARGET_INDEX_CACHE_TTL_MS = 5_000;
const targetIndexCache = new Map<
  string,
  { expiresAt: number; value: CurrentHubDeepDiveTargetIndex }
>();

const STRONG_TEMPLATE_MARKERS: Array<{ id: string; pattern: RegExp }> = [
  {
    id: "example-placeholder-image",
    pattern:
      /https?:\/\/(?:www\.)?example\.com\/(?:temp-image|missing-image|placeholder|[^"'\s)]*\.(?:jpe?g|png|webp|gif|svg))/i,
  },
  {
    id: "template-gen-z-adoption-rate",
    pattern: /\bGen Z Adoption Rate\b/i,
  },
  {
    id: "template-mar-04-2026-timestamp",
    pattern: /\bMar 04, 2026 02:12 AM\b/i,
  },
  {
    id: "template-festival-beauty-frontier-copy",
    pattern: /\bFestival Beauty: The New Frontier\b/i,
  },
  {
    id: "template-glitter-and-glam-copy",
    pattern: /\bGlitter and Glam: Why Festival Beauty is Here to Stay\b/i,
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function deepDiveTargetKey(
  category: DeepDiveTargetSafetyCategory,
  slug: string
): string {
  return `${category}/${slug}`;
}

function getActiveVersionPath(cacheRoot: string, category: string, slug: string): string {
  return path.join(cacheRoot, category, slug, "active.txt");
}

function getVersionPayloadPath(
  cacheRoot: string,
  category: string,
  slug: string,
  version: string
): string {
  return path.join(cacheRoot, category, slug, `${version}.json`);
}

async function readJsonIfExists<T>(filePath: string): Promise<T | null> {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(await fs.promises.readFile(filePath, "utf8")) as T;
  } catch {
    return null;
  }
}

async function activeVersionFor(
  cacheRoot: string,
  category: DeepDiveTargetSafetyCategory,
  slug: string
): Promise<string | undefined> {
  const activePath = getActiveVersionPath(cacheRoot, category, slug);
  if (!fs.existsSync(activePath)) return undefined;
  const version = (await fs.promises.readFile(activePath, "utf8")).trim();
  if (!/^v\d+$/.test(version)) return undefined;
  if (!fs.existsSync(getVersionPayloadPath(cacheRoot, category, slug, version))) {
    return undefined;
  }
  return version;
}

async function collectCardPoolFiles(root: string): Promise<string[]> {
  if (!fs.existsSync(root)) return [];
  const files: string[] = [];
  async function visit(dir: string): Promise<void> {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const entryPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await visit(entryPath);
      } else if (entry.isFile() && entry.name === "card-pool.json") {
        files.push(entryPath);
      }
    }
  }
  await visit(root);
  return files.sort();
}

async function collectActiveSectionVersionFiles(root: string): Promise<string[]> {
  if (!fs.existsSync(root)) return [];
  const files: string[] = [];

  async function visit(dir: string): Promise<void> {
    const activePath = path.join(dir, "active.txt");
    if (fs.existsSync(activePath)) {
      const version = (await fs.promises.readFile(activePath, "utf8")).trim();
      const versionPath = path.join(dir, `${version}.json`);
      if (/^v\d+$/.test(version) && fs.existsSync(versionPath)) {
        files.push(versionPath);
      }
    }

    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) await visit(path.join(dir, entry.name));
    }
  }

  await visit(root);
  return files.sort();
}

function collectCardObjects(payload: unknown): Array<Record<string, unknown>> {
  const cards: Array<Record<string, unknown>> = [];
  function visit(value: unknown): void {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (!isRecord(value)) return;
    if (typeof value.slug === "string" && value.slug.trim()) {
      cards.push(value);
    }
    for (const child of Object.values(value)) visit(child);
  }
  visit(payload);
  return cards;
}

function hubSectionPayloadRoot(payload: unknown): unknown {
  return isRecord(payload) && "data" in payload
    ? (payload as { data?: unknown }).data
    : payload;
}

function collectHubSectionTrendObjects(payload: unknown): Array<Record<string, unknown>> {
  const root = hubSectionPayloadRoot(payload);
  const trends: Array<Record<string, unknown>> = [];

  function visitSection(section: unknown): void {
    if (!isRecord(section) || !Array.isArray(section.trends)) return;
    for (const trend of section.trends) {
      if (isRecord(trend)) trends.push(trend);
    }
  }

  if (Array.isArray(root)) {
    for (const section of root) visitSection(section);
  } else {
    visitSection(root);
  }

  return trends;
}

function upsertHubEntry(
  entriesByKey: Map<string, HubDeepDiveTargetEntry>,
  input: {
    category: DeepDiveTargetSafetyCategory;
    slug: string;
    title?: string;
    status?: string;
    ready: boolean;
    promoted?: boolean;
    cardPoolPath: string;
  }
): HubDeepDiveTargetEntry {
  const key = deepDiveTargetKey(input.category, input.slug);
  const existing =
    entriesByKey.get(key) ||
    ({
      category: input.category,
      slug: input.slug,
      key,
      statuses: [],
      promoted: false,
      ready: false,
      linked: false,
      cardPoolPaths: [],
    } satisfies HubDeepDiveTargetEntry);

  if (input.title && !existing.title) existing.title = input.title;
  if (input.status && !existing.statuses.includes(input.status)) {
    existing.statuses.push(input.status);
  }
  existing.promoted = existing.promoted || input.promoted === true || input.status === "promoted";
  existing.ready = existing.ready || input.ready;
  existing.linked = true;
  if (!existing.cardPoolPaths.includes(input.cardPoolPath)) {
    existing.cardPoolPaths.push(input.cardPoolPath);
  }
  entriesByKey.set(key, existing);
  return existing;
}

export async function loadCurrentHubDeepDiveTargetIndex(
  cacheRoot = path.join(process.cwd(), "data", "cache")
): Promise<CurrentHubDeepDiveTargetIndex> {
  const cacheKey = path.resolve(cacheRoot);
  const cached = targetIndexCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const entriesByKey = new Map<string, HubDeepDiveTargetEntry>();

  for (const category of Object.keys(CATEGORY_ROOTS) as DeepDiveTargetSafetyCategory[]) {
    const overviewRoot = path.join(cacheRoot, CATEGORY_ROOTS[category], "sections");
    for (const cardPoolPath of await collectCardPoolFiles(overviewRoot)) {
      const payload = await readJsonIfExists<unknown>(cardPoolPath);
      for (const card of collectCardObjects(payload)) {
        if (isClientContentExcludedTrendLike(card)) continue;
        const slug = stringValue(card.slug);
        if (!slug) continue;
        const activeVersion = await activeVersionFor(cacheRoot, category, slug);
        upsertHubEntry(entriesByKey, {
          category,
          slug,
          title: stringValue(card.title) || stringValue(card.trendName),
          status: stringValue(card.status),
          ready:
            Boolean(activeVersion) ||
            card.deepDiveStatus === "ready" ||
            card.hasGeneratedDeepDive === true,
          cardPoolPath,
        });
      }
    }

    for (const sectionVersionPath of await collectActiveSectionVersionFiles(overviewRoot)) {
      const payload = await readJsonIfExists<unknown>(sectionVersionPath);
      for (const trend of collectHubSectionTrendObjects(payload)) {
        if (isClientContentExcludedTrendLike(trend)) continue;
        const slug = stringValue(trend.slug);
        if (!slug) continue;
        const activeVersion = await activeVersionFor(cacheRoot, category, slug);
        upsertHubEntry(entriesByKey, {
          category,
          slug,
          title: stringValue(trend.title) || stringValue(trend.trendName),
          status: stringValue(trend.status) || "active-section",
          ready:
            Boolean(activeVersion) ||
            trend.deepDiveStatus === "ready" ||
            trend.hasGeneratedDeepDive === true,
          promoted: true,
          cardPoolPath: sectionVersionPath,
        });
      }
    }
  }

  const promotedKeys = new Set<string>();
  const readyPromotedKeys = new Set<string>();
  const linkedKeys = new Set<string>();
  for (const entry of entriesByKey.values()) {
    linkedKeys.add(entry.key);
    if (entry.promoted) promotedKeys.add(entry.key);
    if (entry.promoted && entry.ready) readyPromotedKeys.add(entry.key);
  }

  const value = {
    entriesByKey,
    promotedKeys,
    readyPromotedKeys,
    linkedKeys,
  };
  targetIndexCache.set(cacheKey, {
    expiresAt: Date.now() + TARGET_INDEX_CACHE_TTL_MS,
    value,
  });
  return value;
}

export function detectStrongDeepDiveTemplateMarkers(payload: unknown): string[] {
  let text = "";
  try {
    text = JSON.stringify(payload);
  } catch {
    text = String(payload ?? "");
  }
  return STRONG_TEMPLATE_MARKERS
    .filter((marker) => marker.pattern.test(text))
    .map((marker) => marker.id);
}

function isPlaceholderEvidenceUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    return (
      host === "example.com" ||
      host === "placeholder.co" ||
      host === "placehold.co" ||
      parsed.pathname.toLowerCase().includes("missing-image")
    );
  } catch {
    return true;
  }
}

export function countRealVisibleDeepDiveSourceUrls(payload: unknown): number {
  const urls = new Set<string>();
  for (const item of extractVisibleDeepDiveSourceItems(payload)) {
    for (const rawUrl of item.urls) {
      const normalized = normalizeDeepDiveSourceUrl(rawUrl);
      if (normalized && !isPlaceholderEvidenceUrl(normalized)) {
        urls.add(normalized);
      }
    }
  }
  return urls.size;
}

export function assessDeepDiveTargetPayloadSafetySync(input: {
  category: DeepDiveTargetSafetyCategory;
  slug: string;
  data: unknown;
  index: CurrentHubDeepDiveTargetIndex;
  requirePromoted?: boolean;
  requireReady?: boolean;
  requireRealVisibleSources?: boolean;
  blockStrongTemplateMarkers?: boolean;
}): DeepDiveTargetPayloadSafety {
  const key = deepDiveTargetKey(input.category, input.slug);
  const promoted = input.index.promotedKeys.has(key);
  const ready = input.index.readyPromotedKeys.has(key);
  const requirePromoted = input.requirePromoted ?? true;
  const requireReady = input.requireReady ?? true;
  const requireRealVisibleSources = input.requireRealVisibleSources ?? true;
  const blockStrongTemplateMarkers = input.blockStrongTemplateMarkers ?? true;
  const strongTemplateMarkers = blockStrongTemplateMarkers
    ? detectStrongDeepDiveTemplateMarkers(input.data)
    : [];
  const realVisibleSourceUrlCount = requireRealVisibleSources
    ? countRealVisibleDeepDiveSourceUrls(input.data)
    : 0;
  const reasons: string[] = [];

  if (requirePromoted && !promoted) reasons.push("not-current-hub-promoted");
  if (requireReady && !ready) reasons.push("not-current-hub-ready");
  for (const marker of strongTemplateMarkers) {
    reasons.push(`template-marker:${marker}`);
  }
  if (requireRealVisibleSources && realVisibleSourceUrlCount === 0) {
    reasons.push("no-real-visible-sources");
  }

  return {
    safe: reasons.length === 0,
    key,
    category: input.category,
    slug: input.slug,
    promoted,
    ready,
    realVisibleSourceUrlCount,
    strongTemplateMarkers,
    reasons,
  };
}

export function collectHubSectionTrendSlugs(payload: unknown): string[] {
  const slugs = new Set<string>();
  for (const trend of collectHubSectionTrendObjects(payload)) {
    const slug = stringValue(trend.slug);
    if (slug) slugs.add(slug);
  }
  return [...slugs].sort();
}

export function assessHubSectionDeepDiveLinkSafetySync(input: {
  category: DeepDiveTargetSafetyCategory;
  data: unknown;
  index: CurrentHubDeepDiveTargetIndex;
  requirePromoted?: boolean;
  requireReady?: boolean;
}): HubSectionDeepDiveLinkSafety {
  const requirePromoted = input.requirePromoted ?? true;
  const requireReady = input.requireReady ?? true;
  const slugs = collectHubSectionTrendSlugs(input.data);
  const unsafeTargets: HubSectionDeepDiveLinkSafety["unsafeTargets"] = [];

  for (const slug of slugs) {
    const key = deepDiveTargetKey(input.category, slug);
    const reasons: string[] = [];
    if (requirePromoted && !input.index.promotedKeys.has(key)) {
      reasons.push("not-current-hub-promoted");
    }
    if (requireReady && !input.index.readyPromotedKeys.has(key)) {
      reasons.push("not-current-hub-ready");
    }
    if (reasons.length > 0) {
      unsafeTargets.push({
        category: input.category,
        slug,
        key,
        reasons,
      });
    }
  }

  return {
    safe: unsafeTargets.length === 0,
    category: input.category,
    slugs,
    unsafeTargets,
  };
}

export async function assessHubSectionDeepDiveLinkSafety(input: {
  category: DeepDiveTargetSafetyCategory;
  data: unknown;
  cacheRoot?: string;
  index?: CurrentHubDeepDiveTargetIndex;
  requirePromoted?: boolean;
  requireReady?: boolean;
}): Promise<HubSectionDeepDiveLinkSafety> {
  const index =
    input.index || (await loadCurrentHubDeepDiveTargetIndex(input.cacheRoot));
  return assessHubSectionDeepDiveLinkSafetySync({
    category: input.category,
    data: input.data,
    index,
    requirePromoted: input.requirePromoted,
    requireReady: input.requireReady,
  });
}

export async function assessDeepDiveTargetPayloadSafety(input: {
  category: DeepDiveTargetSafetyCategory;
  slug: string;
  data: unknown;
} & DeepDiveTargetSafetyOptions): Promise<DeepDiveTargetPayloadSafety> {
  const index =
    input.index || (await loadCurrentHubDeepDiveTargetIndex(input.cacheRoot));
  return assessDeepDiveTargetPayloadSafetySync({
    category: input.category,
    slug: input.slug,
    data: input.data,
    index,
    requirePromoted: input.requirePromoted,
    requireReady: input.requireReady,
    requireRealVisibleSources: input.requireRealVisibleSources,
    blockStrongTemplateMarkers: input.blockStrongTemplateMarkers,
  });
}

export async function assessCachedDeepDiveTargetVersion(input: {
  category: DeepDiveTargetSafetyCategory;
  slug: string;
  version: string;
} & DeepDiveTargetSafetyOptions): Promise<DeepDiveTargetPayloadSafety> {
  const cacheRoot = input.cacheRoot || path.join(process.cwd(), "data", "cache");
  const index =
    input.index || (await loadCurrentHubDeepDiveTargetIndex(cacheRoot));
  const key = deepDiveTargetKey(input.category, input.slug);
  const versionPath = getVersionPayloadPath(
    cacheRoot,
    input.category,
    input.slug,
    input.version
  );
  const cached = await readJsonIfExists<{ data?: unknown }>(versionPath);
  if (!cached || !("data" in cached)) {
    return {
      safe: false,
      key,
      category: input.category,
      slug: input.slug,
      promoted: index.promotedKeys.has(key),
      ready: index.readyPromotedKeys.has(key),
      realVisibleSourceUrlCount: 0,
      strongTemplateMarkers: [],
      reasons: ["missing-version-payload"],
    };
  }
  return assessDeepDiveTargetPayloadSafetySync({
    category: input.category,
    slug: input.slug,
    data: cached.data,
    index,
    requirePromoted: input.requirePromoted,
    requireReady: input.requireReady,
    requireRealVisibleSources: input.requireRealVisibleSources,
    blockStrongTemplateMarkers: input.blockStrongTemplateMarkers,
  });
}

export async function isCurrentHubPromotedDeepDiveTarget(
  category: DeepDiveTargetSafetyCategory,
  slug: string,
  cacheRoot?: string
): Promise<boolean> {
  const index = await loadCurrentHubDeepDiveTargetIndex(cacheRoot);
  return index.promotedKeys.has(deepDiveTargetKey(category, slug));
}

function sourceOutcomeFromFilteredSource(
  source: DeepDiveRefreshNotificationSource
): DeepDiveRefreshNotificationOutcome {
  if (source.matches.length > 0) return "added";
  if (source.rejections.some((item) => item.reason.includes("error"))) return "error";
  if (source.rejections.some((item) => item.reason === "source-quality-rejected")) {
    return "quality_rejected";
  }
  if (source.rejections.some((item) => item.reason === "duplicate-existing-url")) {
    return "duplicate";
  }
  if (
    source.rejections.some((item) =>
      [
        "per-deep-dive-cap-reached",
        "global-addition-cap-reached",
        "candidate-cap-reached",
        "quality-check-cap-reached",
        "not-reviewed-candidate-budget",
        "not-reviewed-quality-budget",
        "quality-accepted-deferred-per-deep-dive-cap",
        "quality-accepted-deferred-global-cap",
      ].includes(item.reason)
    )
  ) {
    return "skipped_by_cap";
  }
  return "not_matched";
}

function hasQualityAcceptedDeferredRejection(
  source: DeepDiveRefreshNotificationSource
): boolean {
  return source.rejections.some((item) =>
    [
      "quality-accepted-deferred-per-deep-dive-cap",
      "quality-accepted-deferred-global-cap",
    ].includes(item.reason)
  );
}

function hasNotReviewedBudgetRejection(
  source: DeepDiveRefreshNotificationSource
): boolean {
  return source.rejections.some((item) =>
    ["not-reviewed-candidate-budget", "not-reviewed-quality-budget"].includes(item.reason)
  );
}

function summarizeFilteredNotificationSources(
  sources: DeepDiveRefreshNotificationSource[],
  newSourceCount = sources.length
): DeepDiveRefreshNotificationStats {
  const addedSourceCount = sources.filter((source) => source.outcome === "added").length;
  const duplicateSourceCount = sources.filter((source) => source.outcome === "duplicate").length;
  const qualityRejectedSourceCount = sources.filter((source) => source.outcome === "quality_rejected").length;
  const skippedByCapSourceCount = sources.filter((source) => source.outcome === "skipped_by_cap").length;
  const errorSourceCount = sources.filter((source) => source.outcome === "error").length;
  const classifiedSourceCount =
    addedSourceCount +
    duplicateSourceCount +
    qualityRejectedSourceCount +
    skippedByCapSourceCount +
    errorSourceCount;
  return {
    newSourceCount,
    addedSourceCount,
    addedMatchCount: sources.reduce((sum, source) => sum + source.matches.length, 0),
    unmatchedNewSourceCount: Math.max(0, newSourceCount - classifiedSourceCount),
    duplicateSourceCount,
    qualityRejectedSourceCount,
    skippedByCapSourceCount,
    errorSourceCount,
    warningCount: sources.reduce(
      (sum, source) =>
        sum +
        source.matches.filter((match) => Boolean(match.quality.warning)).length +
        source.rejections.filter((rejection) => Boolean(rejection.quality?.warning)).length,
      0
    ),
    deferredAcceptedSourceCount: sources.filter(hasQualityAcceptedDeferredRejection).length,
    notReviewedBudgetSourceCount: sources.filter(hasNotReviewedBudgetRejection).length,
  };
}

export async function filterDeepDiveRefreshNotificationLedgerForClient(
  ledger: DeepDiveRefreshNotificationLedger,
  options: { cacheRoot?: string } = {}
): Promise<DeepDiveRefreshNotificationLedger> {
  const cacheRoot = options.cacheRoot || path.join(process.cwd(), "data", "cache");
  const index = await loadCurrentHubDeepDiveTargetIndex(cacheRoot);
  const safetyByVersion = new Map<string, Promise<DeepDiveTargetPayloadSafety>>();

  const isSafeMatch = async (match: {
    category: DeepDiveTargetSafetyCategory;
    slug: string;
    appliedVersion?: string;
  }): Promise<boolean> => {
    if (!match.appliedVersion) return false;
    const key = `${match.category}/${match.slug}@${match.appliedVersion}`;
    let safetyPromise = safetyByVersion.get(key);
    if (!safetyPromise) {
      safetyPromise = assessCachedDeepDiveTargetVersion({
        category: match.category,
        slug: match.slug,
        version: match.appliedVersion,
        cacheRoot,
        index,
        requirePromoted: true,
        requireReady: true,
        requireRealVisibleSources: true,
        blockStrongTemplateMarkers: true,
      });
      safetyByVersion.set(key, safetyPromise);
    }
    return (await safetyPromise).safe;
  };

  const runs: DeepDiveRefreshNotificationRun[] = [];
  for (const run of ledger.runs) {
    const sources: DeepDiveRefreshNotificationSource[] = [];
    for (const source of run.sources) {
      if (clientContentExclusionReasonForNotificationSource(source)) {
        continue;
      }
      const matches = [];
      for (const match of source.matches) {
        if (
          !isClientContentExcludedNotificationMatch(match) &&
          (await isSafeMatch(match))
        ) {
          matches.push(match);
        }
      }
      const rejections = source.rejections.filter(
        (rejection) =>
          !isClientContentExcludedNotificationMatch(rejection) &&
          index.readyPromotedKeys.has(
            deepDiveTargetKey(rejection.category, rejection.slug)
          )
      );
      const nextSource: DeepDiveRefreshNotificationSource = {
        ...source,
        matches,
        rejections,
        outcome: "not_matched",
      };
      nextSource.outcome = sourceOutcomeFromFilteredSource(nextSource);
      if (
        nextSource.outcome !== "not_matched" ||
        nextSource.matches.length > 0 ||
        nextSource.rejections.length > 0
      ) {
        sources.push(nextSource);
      }
    }

    const targets = run.targets.filter((target) =>
      index.readyPromotedKeys.has(deepDiveTargetKey(target.category, target.slug))
    );
    const stats = summarizeFilteredNotificationSources(
      sources,
      run.stats?.newSourceCount ?? run.sources.length
    );
    runs.push({
      ...run,
      sources,
      targets,
      targetCount: targets.length,
      acceptedCount: stats.addedMatchCount,
      stats,
      status: stats.warningCount || stats.errorSourceCount ? "warning" : "success",
    });
  }

  return {
    ...ledger,
    runs,
  };
}
