import { readFile, writeFile, mkdir, readdir, unlink, rm, stat, rename } from "fs/promises";
import path from "path";
import { existsSync } from "fs";
import crypto from "crypto";
import {
  finalizeHubCardPoolSourceQuality,
  finalizeHubSectionPayloadSourceQuality,
  sanitizeHubSectionPayload,
} from "@/lib/hub-source-quality";

const DATA_DIR = path.join(process.cwd(), "data");
const CACHE_DIR = path.join(DATA_DIR, "cache");
const SEED_DIR = path.join(DATA_DIR, "seed");
const PROMPTS_DIR = path.join(DATA_DIR, "prompts");
const DEEP_DIVE_READY_CACHE_TTL_MS = 15_000;
const deepDiveReadyCache = new Map<
  string,
  { value: boolean; expiresAt: number }
>();

export type DeepDiveGenerationStatus =
  | "absent"
  | "pending"
  | "ready"
  | "failed";

export interface DeepDiveGenerationState {
  status: DeepDiveGenerationStatus;
  updatedAtUtc: string;
  queuedAtUtc?: string;
  startedAtUtc?: string;
  completedAtUtc?: string;
  version?: string;
  error?: string;
}

export type SectionGenerationMode = "full" | "incremental";
export type SectionGenerationStatus = "idle" | "pending" | "ready" | "failed";

export interface SectionGenerationState {
  status: SectionGenerationStatus;
  mode?: SectionGenerationMode;
  updatedAtUtc: string;
  queuedAtUtc?: string;
  startedAtUtc?: string;
  completedAtUtc?: string;
  version?: string;
  pendingCount?: number;
  message?: string;
  error?: string;
}

type HubInvalidationScope = "home" | "beauty";

function assertSafePathSegment(segment: string, label: string): void {
  if (
    !segment ||
    segment === "." ||
    segment === ".." ||
    segment.includes("..") ||
    segment.includes("/") ||
    segment.includes("\\") ||
    segment.includes("\0")
  ) {
    throw new Error(`Invalid ${label}`);
  }
}

function deepDiveReadyCacheKey(category: string, slug: string): string {
  return `${category}::${slug}`;
}

function isDeepDiveCategory(category: string): boolean {
  return category === "home" || category === "beauty";
}

function getDeepDiveStatusFilePath(category: string, slug: string): string {
  return path.join(getVersionDir(category, slug), "status.json");
}

async function writeDeepDiveGenerationState(
  category: string,
  slug: string,
  state: DeepDiveGenerationState
): Promise<void> {
  if (!isDeepDiveCategory(category)) {
    return;
  }
  await writeJSON(getDeepDiveStatusFilePath(category, slug), state);
}

function getHubInvalidationScope(category: string): HubInvalidationScope | null {
  if (category === "home" || category === "home-overview") {
    return "home";
  }
  if (
    category === "beauty" ||
    category === "beauty-overview" ||
    category === "beauty-skin-body"
  ) {
    return "beauty";
  }
  return null;
}

function shouldFinalizeHubPayload(category: string, data: unknown): boolean {
  if (
    category === "home-overview" ||
    category === "beauty-overview" ||
    category === "beauty-skin-body"
  ) {
    return true;
  }
  if (Array.isArray(data)) {
    return data.some(
      (item) =>
        item &&
        typeof item === "object" &&
        Array.isArray((item as { trends?: unknown }).trends)
    );
  }
  return Boolean(
    data &&
      typeof data === "object" &&
      !Array.isArray(data) &&
      Array.isArray((data as { trends?: unknown }).trends)
  );
}

async function invalidateRelatedHubCache(category: string): Promise<void> {
  const scope = getHubInvalidationScope(category);
  if (!scope) {
    return;
  }

  const { invalidateHubSectionsCache } = await import("@/lib/hub-data");
  invalidateHubSectionsCache(scope);
}

export async function readJSON<T>(filePath: string): Promise<T> {
  const content = await readFile(filePath, "utf-8");
  return JSON.parse(content) as T;
}

export async function writeTextAtomic(
  filePath: string,
  content: string
): Promise<void> {
  const dir = path.dirname(filePath);
  await mkdir(dir, { recursive: true });

  const tempPath = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.${crypto.randomUUID()}.tmp`
  );

  try {
    await writeFile(tempPath, content, "utf-8");
    await rename(tempPath, filePath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => {});
    throw error;
  }
}

export async function writeJSON<T>(filePath: string, data: T): Promise<void> {
  await writeTextAtomic(filePath, JSON.stringify(data, null, 2));
}

export function getSeedPath(filename: string): string {
  return path.join(SEED_DIR, filename);
}

export function getCachePath(category: string, slug: string): string {
  return path.join(CACHE_DIR, category, `${slug}.json`);
}

export function getPromptsPath(category: string): string {
  return path.join(PROMPTS_DIR, `${category}.json`);
}

export function hashPrompt(prompt: string): string {
  return crypto.createHash("sha256").update(prompt).digest("hex").slice(0, 12);
}

// --- Versioned cache system ---

export function getVersionDir(category: string, slug: string): string {
  assertSafePathSegment(category, "category");
  assertSafePathSegment(slug, "slug");
  return path.join(CACHE_DIR, category, slug);
}

function getActiveFilePath(category: string, slug: string): string {
  return path.join(getVersionDir(category, slug), "active.txt");
}

function getVersionFilePath(category: string, slug: string, version: string): string {
  assertSafePathSegment(version, "version");
  return path.join(getVersionDir(category, slug), `${version}.json`);
}

async function getLatestExistingVersion(
  category: string,
  slug: string
): Promise<string | null> {
  const dir = getVersionDir(category, slug);
  if (!existsSync(dir)) {
    return null;
  }
  const files = await readdir(dir);
  const versions = files
    .filter((file) => /^v\d+\.json$/.test(file))
    .map((file) => parseInt(file.match(/^v(\d+)\.json$/)![1], 10));
  if (versions.length === 0) {
    return null;
  }
  return `v${Math.max(...versions)}`;
}

export async function getActiveVersion(category: string, slug: string): Promise<string> {
  const activePath = getActiveFilePath(category, slug);
  if (!existsSync(activePath)) {
    return isDeepDiveCategory(category)
      ? (await getLatestExistingVersion(category, slug)) ?? "seed"
      : "seed";
  }
  const content = await readFile(activePath, "utf-8");
  const active = content.trim();
  return active || "seed";
}

export async function hasGeneratedDeepDive(
  category: string,
  slug: string
): Promise<boolean> {
  const cacheKey = deepDiveReadyCacheKey(category, slug);
  const now = Date.now();
  const cached = deepDiveReadyCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const value = (await getDeepDiveGenerationState(category, slug)).status === "ready";
  deepDiveReadyCache.set(cacheKey, {
    value,
    expiresAt: now + DEEP_DIVE_READY_CACHE_TTL_MS,
  });
  return value;
}

export async function getDeepDiveGenerationState(
  category: string,
  slug: string
): Promise<DeepDiveGenerationState> {
  const activeVersion = await getActiveVersion(category, slug);
  if (activeVersion !== "seed") {
    return {
      status: "ready",
      version: activeVersion,
      updatedAtUtc: new Date().toISOString(),
      completedAtUtc: new Date().toISOString(),
    };
  }

  if (!isDeepDiveCategory(category)) {
    return {
      status: "absent",
      updatedAtUtc: new Date().toISOString(),
    };
  }

  const statusPath = getDeepDiveStatusFilePath(category, slug);
  if (!existsSync(statusPath)) {
    return {
      status: "absent",
      updatedAtUtc: new Date().toISOString(),
    };
  }

  try {
    return await readJSON<DeepDiveGenerationState>(statusPath);
  } catch {
    return {
      status: "absent",
      updatedAtUtc: new Date().toISOString(),
    };
  }
}

export async function markDeepDiveGenerationPending(
  category: string,
  slug: string
): Promise<void> {
  const now = new Date().toISOString();
  await writeDeepDiveGenerationState(category, slug, {
    status: "pending",
    queuedAtUtc: now,
    startedAtUtc: now,
    updatedAtUtc: now,
  });
  deepDiveReadyCache.set(deepDiveReadyCacheKey(category, slug), {
    value: false,
    expiresAt: Date.now() + DEEP_DIVE_READY_CACHE_TTL_MS,
  });
  await invalidateRelatedHubCache(category);
}

export async function markDeepDiveGenerationFailed(
  category: string,
  slug: string,
  error: string
): Promise<void> {
  const now = new Date().toISOString();
  await writeDeepDiveGenerationState(category, slug, {
    status: "failed",
    error,
    updatedAtUtc: now,
  });
  deepDiveReadyCache.set(deepDiveReadyCacheKey(category, slug), {
    value: false,
    expiresAt: Date.now() + DEEP_DIVE_READY_CACHE_TTL_MS,
  });
  await invalidateRelatedHubCache(category);
}

export async function markDeepDiveGenerationReady(
  category: string,
  slug: string,
  version: string
): Promise<void> {
  const now = new Date().toISOString();
  await writeDeepDiveGenerationState(category, slug, {
    status: "ready",
    version,
    updatedAtUtc: now,
    completedAtUtc: now,
  });
  deepDiveReadyCache.set(deepDiveReadyCacheKey(category, slug), {
    value: version !== "seed",
    expiresAt: Date.now() + DEEP_DIVE_READY_CACHE_TTL_MS,
  });
  await invalidateRelatedHubCache(category);
}

export async function setActiveVersion(category: string, slug: string, version: string): Promise<void> {
  const dir = getVersionDir(category, slug);
  if (!existsSync(dir)) {
    await mkdir(dir, { recursive: true });
  }
  await writeTextAtomic(getActiveFilePath(category, slug), version);
  deepDiveReadyCache.set(deepDiveReadyCacheKey(category, slug), {
    value: version !== "seed",
    expiresAt: Date.now() + DEEP_DIVE_READY_CACHE_TTL_MS,
  });
  if (isDeepDiveCategory(category)) {
    if (version === "seed") {
      await writeDeepDiveGenerationState(category, slug, {
        status: "absent",
        updatedAtUtc: new Date().toISOString(),
      });
    } else {
      await markDeepDiveGenerationReady(category, slug, version);
    }
  }
  await invalidateRelatedHubCache(category);
}

async function getNextVersionNumber(category: string, slug: string): Promise<number> {
  const dir = getVersionDir(category, slug);
  if (!existsSync(dir)) {
    return 1;
  }
  const files = await readdir(dir);
  const versions = files
    .filter(f => /^v\d+\.json$/.test(f))
    .map(f => parseInt(f.match(/^v(\d+)\.json$/)![1], 10));
  return versions.length === 0 ? 1 : Math.max(...versions) + 1;
}

export interface VersionInfo {
  version: string;
  generatedAt: string;
  model: string;
  promptHash: string;
}

export async function listVersions(category: string, slug: string): Promise<{
  versions: VersionInfo[];
  active: string;
}> {
  const active = await getActiveVersion(category, slug);
  const dir = getVersionDir(category, slug);

  if (!existsSync(dir)) {
    return { versions: [], active };
  }

  const files = await readdir(dir);
  const versionFiles = files
    .filter(f => /^v\d+\.json$/.test(f))
    .sort((a, b) => {
      const numA = parseInt(a.match(/^v(\d+)\.json$/)![1], 10);
      const numB = parseInt(b.match(/^v(\d+)\.json$/)![1], 10);
      return numA - numB;
    });

  const versions: VersionInfo[] = [];
  for (const file of versionFiles) {
    const versionName = file.replace(".json", "");
    const filePath = path.join(dir, file);
    const cached = await readJSON<CachedResult<unknown>>(filePath);
    versions.push({
      version: versionName,
      generatedAt: cached.generatedAt,
      model: cached.model,
      promptHash: cached.promptHash,
    });
  }

  return { versions, active };
}

// --- Cache read/write (versioned) ---

export interface CachedResult<T> {
  data: T;
  generatedAt: string;
  promptHash: string;
  model: string;
}

export async function getCachedResult<T>(
  category: string,
  slug: string
): Promise<CachedResult<T> | null> {
  const active = await getActiveVersion(category, slug);
  if (active === "seed") {
    return null;
  }

  let versionPath = getVersionFilePath(category, slug, active);
  if (!existsSync(versionPath)) {
    const recovered = isDeepDiveCategory(category)
      ? await getLatestExistingVersion(category, slug)
      : null;
    if (!recovered) {
      return null;
    }
    versionPath = getVersionFilePath(category, slug, recovered);
  }
  return readJSON<CachedResult<T>>(versionPath);
}

export async function getCachedResultVersion<T>(
  category: string,
  slug: string,
  version: string
): Promise<CachedResult<T> | null> {
  if (!/^v\d+$/.test(version)) {
    return null;
  }
  const versionPath = getVersionFilePath(category, slug, version);
  if (!existsSync(versionPath)) {
    return null;
  }
  return readJSON<CachedResult<T>>(versionPath);
}

/**
 * Save a new generated version and set it as active.
 * Returns the version string (e.g., "v1", "v2").
 */
export async function setCachedResult<T>(
  category: string,
  slug: string,
  data: T,
  promptHash: string,
  model: string
): Promise<string> {
  const nextNum = await getNextVersionNumber(category, slug);
  const version = `v${nextNum}`;
  const finalizedData = shouldFinalizeHubPayload(category, data)
    ? await finalizeHubSectionPayloadSourceQuality(data, {
        dropEmptyTrends: true,
      })
    : data;

  const result: CachedResult<T> = {
    data: finalizedData,
    generatedAt: new Date().toISOString(),
    promptHash,
    model,
  };

  const versionPath = getVersionFilePath(category, slug, version);
  await writeJSON(versionPath, result);
  await setActiveVersion(category, slug, version);

  return version;
}

export async function loadSeedData<T>(filename: string): Promise<T> {
  return readJSON<T>(getSeedPath(filename));
}

// --- Seed mapping & image URL replacement ---

export const SEED_MAP: Record<string, Record<string, string>> = {
  home: {
    "biophilic-design": "deep-dive-home-biophilic.json",
  },
  beauty: {
    "matcha-deodorant": "deep-dive-beauty-matcha.json",
  },
};

function isTemporaryImageUrl(value: string): boolean {
  return (
    value.includes("placeholder.co") ||
    value.startsWith("https://example.com/") ||
    value.startsWith("http://example.com/")
  );
}

/**
 * Pass 1: Recursively replace temporary transport URLs by matching structural
 * position between generated and seed data trees.
 */
function structuralReplace(generated: unknown, seed: unknown): unknown {
  if (typeof generated === "string" && typeof seed === "string") {
    if (isTemporaryImageUrl(generated) && !isTemporaryImageUrl(seed)) {
      return seed;
    }
    return generated;
  }

  if (Array.isArray(generated) && Array.isArray(seed)) {
    return generated.map((item, i) =>
      i < seed.length ? structuralReplace(item, seed[i]) : item
    );
  }

  if (
    typeof generated === "object" && generated !== null &&
    typeof seed === "object" && seed !== null &&
    !Array.isArray(generated) && !Array.isArray(seed)
  ) {
    const result: Record<string, unknown> = {};
    const gen = generated as Record<string, unknown>;
    const s = seed as Record<string, unknown>;
    for (const key of Object.keys(gen)) {
      result[key] = key in s
        ? structuralReplace(gen[key], s[key])
        : gen[key];
    }
    return result;
  }

  return generated;
}

/** Collect all real image URLs from seed data (contains :// and is not a temp URL). */
export function collectImageUrls(data: unknown): string[] {
  const urls: string[] = [];

  function walk(node: unknown): void {
    if (typeof node === "string") {
      if (node.includes("://") && !isTemporaryImageUrl(node)) {
        urls.push(node);
      }
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node === "object" && node !== null) {
      Object.values(node as Record<string, unknown>).forEach(walk);
    }
  }

  walk(data);
  return urls;
}

/** Sweep any remaining temporary transport URLs with round-robin from pool. */
export function sweepPlaceholderUrls(data: unknown, pool: string[]): unknown {
  if (pool.length === 0) return data;
  let index = 0;

  function sweep(node: unknown): unknown {
    if (typeof node === "string") {
      if (isTemporaryImageUrl(node)) {
        const replacement = pool[index % pool.length];
        index++;
        return replacement;
      }
      return node;
    }
    if (Array.isArray(node)) {
      return node.map(sweep);
    }
    if (typeof node === "object" && node !== null) {
      const result: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
        result[key] = sweep(value);
      }
      return result;
    }
    return node;
  }

  return sweep(data);
}

/**
 * Replace temporary transport URLs in generated data with real URLs from seed data.
 * Two-pass: structural match first, then sweep any remaining temp URLs
 * with round-robin from seed's image URL pool.
 */
export function replaceImageUrls(generated: unknown, seed: unknown): unknown {
  const afterStructural = structuralReplace(generated, seed);
  const pool = collectImageUrls(seed);
  return sweepPlaceholderUrls(afterStructural, pool);
}

// --- Version deletion ---

/**
 * Delete a single generated version. Resets to "seed" if the deleted version was active.
 */
export async function deleteVersion(
  category: string,
  slug: string,
  version: string
): Promise<void> {
  const versionPath = getVersionFilePath(category, slug, version);
  if (existsSync(versionPath)) {
    await unlink(versionPath);
  }
  const active = await getActiveVersion(category, slug);
  if (active === version) {
    await setActiveVersion(category, slug, "seed");
  }
}

/**
 * Delete all generated versions for a category/slug. Resets active to "seed".
 */
export async function deleteAllVersions(
  category: string,
  slug: string
): Promise<void> {
  const dir = getVersionDir(category, slug);
  if (existsSync(dir)) {
    await rm(dir, { recursive: true, force: true });
  }
  deepDiveReadyCache.set(deepDiveReadyCacheKey(category, slug), {
    value: false,
    expiresAt: Date.now() + DEEP_DIVE_READY_CACHE_TTL_MS,
  });
  if (isDeepDiveCategory(category)) {
    await writeDeepDiveGenerationState(category, slug, {
      status: "absent",
      updatedAtUtc: new Date().toISOString(),
    });
    await invalidateRelatedHubCache(category);
  }
}

// --- Section-level cache (per-section versioning for dashboards) ---

const SECTIONS_SUBDIR = "sections";

function getSectionDir(sectionId: string, dashboardCategory = "home-overview"): string {
  assertSafePathSegment(dashboardCategory, "dashboard category");
  assertSafePathSegment(sectionId, "sectionId");
  return path.join(CACHE_DIR, dashboardCategory, SECTIONS_SUBDIR, sectionId);
}

function getSectionActiveFilePath(
  sectionId: string,
  dashboardCategory = "home-overview"
): string {
  return path.join(getSectionDir(sectionId, dashboardCategory), "active.txt");
}

function getSectionGenerationStatusFilePath(
  sectionId: string,
  dashboardCategory = "home-overview"
): string {
  return path.join(
    getSectionDir(sectionId, dashboardCategory),
    "generation-status.json"
  );
}

async function writeSectionGenerationState(
  sectionId: string,
  dashboardCategory: string,
  state: SectionGenerationState
): Promise<void> {
  await writeJSON(
    getSectionGenerationStatusFilePath(sectionId, dashboardCategory),
    state
  );
}

export async function getSectionGenerationState(
  sectionId: string,
  dashboardCategory = "home-overview"
): Promise<SectionGenerationState> {
  const statusPath = getSectionGenerationStatusFilePath(
    sectionId,
    dashboardCategory
  );
  if (!existsSync(statusPath)) {
    return {
      status: "idle",
      updatedAtUtc: new Date().toISOString(),
    };
  }

  try {
    return await readJSON<SectionGenerationState>(statusPath);
  } catch {
    return {
      status: "idle",
      updatedAtUtc: new Date().toISOString(),
    };
  }
}

export async function markSectionGenerationPending(
  sectionId: string,
  dashboardCategory: string,
  mode: SectionGenerationMode
): Promise<void> {
  const now = new Date().toISOString();
  await writeSectionGenerationState(sectionId, dashboardCategory, {
    status: "pending",
    mode,
    queuedAtUtc: now,
    startedAtUtc: now,
    updatedAtUtc: now,
  });
}

export async function markSectionGenerationFailed(
  sectionId: string,
  dashboardCategory: string,
  error: string,
  mode?: SectionGenerationMode
): Promise<void> {
  const now = new Date().toISOString();
  await writeSectionGenerationState(sectionId, dashboardCategory, {
    status: "failed",
    mode,
    error,
    updatedAtUtc: now,
    completedAtUtc: now,
  });
}

export async function markSectionGenerationReady(
  sectionId: string,
  dashboardCategory: string,
  details: {
    mode: SectionGenerationMode;
    version?: string;
    pendingCount?: number;
    message?: string;
  }
): Promise<void> {
  const now = new Date().toISOString();
  await writeSectionGenerationState(sectionId, dashboardCategory, {
    status: "ready",
    mode: details.mode,
    version: details.version,
    pendingCount: details.pendingCount,
    message: details.message,
    updatedAtUtc: now,
    completedAtUtc: now,
  });
}

/**
 * Get the active section data for a specific section.
 * Returns null if no section-level override exists.
 */
export async function getSectionData<T>(sectionId: string, dashboardCategory = "home-overview"): Promise<CachedResult<T> | null> {
  const dir = getSectionDir(sectionId, dashboardCategory);
  const activePath = getSectionActiveFilePath(sectionId, dashboardCategory);

  if (!existsSync(activePath)) return null;

  const active = (await readFile(activePath, "utf-8")).trim();
  if (active === "seed") return null;

  const versionPath = path.join(dir, `${active}.json`);
  if (!existsSync(versionPath)) return null;

  return readJSON<CachedResult<T>>(versionPath);
}

export async function getSectionDataVersion<T>(
  sectionId: string,
  version: string,
  dashboardCategory = "home-overview"
): Promise<CachedResult<T> | null> {
  const dir = getSectionDir(sectionId, dashboardCategory);
  if (version === "seed") {
    return null;
  }

  const versionPath = path.join(dir, `${version}.json`);
  if (!existsSync(versionPath)) {
    return null;
  }

  return readJSON<CachedResult<T>>(versionPath);
}

export async function getSectionActiveVersion(
  sectionId: string,
  dashboardCategory = "home-overview"
): Promise<string> {
  const activePath = getSectionActiveFilePath(sectionId, dashboardCategory);
  if (!existsSync(activePath)) {
    return "seed";
  }

  const active = await readFile(activePath, "utf-8");
  return active.trim() || "seed";
}

/**
 * Save section data with versioning. Creates a new version and sets it as active.
 */
export async function setSectionData<T>(
  sectionId: string,
  data: T,
  promptHash: string,
  model: string,
  dashboardCategory = "home-overview"
): Promise<string> {
  const dir = getSectionDir(sectionId, dashboardCategory);
  if (!existsSync(dir)) {
    await mkdir(dir, { recursive: true });
  }

  // Find next version number
  const files = existsSync(dir) ? await readdir(dir) : [];
  const versions = files
    .filter(f => /^v\d+\.json$/.test(f))
    .map(f => parseInt(f.match(/^v(\d+)\.json$/)![1], 10));
  const nextNum = versions.length === 0 ? 1 : Math.max(...versions) + 1;
  const version = `v${nextNum}`;
  const finalizedData = await finalizeHubSectionPayloadSourceQuality(data, {
    dropEmptyTrends: true,
  });

  const result: CachedResult<T> = {
    data: sanitizeHubSectionPayload(finalizedData),
    generatedAt: new Date().toISOString(),
    promptHash,
    model,
  };

  await writeJSON(path.join(dir, `${version}.json`), result);
  await writeTextAtomic(path.join(dir, "active.txt"), version);

  return version;
}

/**
 * List all versions for a section.
 */
export async function listSectionVersions(sectionId: string, dashboardCategory = "home-overview"): Promise<{
  versions: VersionInfo[];
  active: string;
}> {
  const dir = getSectionDir(sectionId, dashboardCategory);
  const activePath = path.join(dir, "active.txt");

  const active = existsSync(activePath)
    ? (await readFile(activePath, "utf-8")).trim()
    : "seed";

  if (!existsSync(dir)) {
    return { versions: [], active };
  }

  const files = await readdir(dir);
  const versionFiles = files
    .filter(f => /^v\d+\.json$/.test(f))
    .sort((a, b) => {
      const numA = parseInt(a.match(/^v(\d+)\.json$/)![1], 10);
      const numB = parseInt(b.match(/^v(\d+)\.json$/)![1], 10);
      return numA - numB;
    });

  const versions: VersionInfo[] = [];
  for (const file of versionFiles) {
    const versionName = file.replace(".json", "");
    const filePath = path.join(dir, file);
    const cached = await readJSON<CachedResult<unknown>>(filePath);
    versions.push({
      version: versionName,
      generatedAt: cached.generatedAt,
      model: cached.model,
      promptHash: cached.promptHash,
    });
  }

  return { versions, active };
}

/**
 * Set the active version for a section.
 */
export async function setSectionActiveVersion(
  sectionId: string,
  version: string,
  dashboardCategory = "home-overview"
): Promise<void> {
  const dir = getSectionDir(sectionId, dashboardCategory);
  if (!existsSync(dir)) {
    await mkdir(dir, { recursive: true });
  }
  await writeTextAtomic(path.join(dir, "active.txt"), version);
}

// --- Card pool storage (incremental refresh) ---

const CARD_POOL_FILE = "card-pool.json";

/**
 * Get the card pool for a section. Returns null if no pool exists.
 */
export async function getCardPool(
  sectionId: string,
  dashboardCategory = "home-overview"
): Promise<import("@/types/home").CardPool | null> {
  const dir = getSectionDir(sectionId, dashboardCategory);
  const poolPath = path.join(dir, CARD_POOL_FILE);
  if (!existsSync(poolPath)) return null;
  return readJSON<import("@/types/home").CardPool>(poolPath);
}

/**
 * Save the card pool for a section.
 */
export async function setCardPool(
  sectionId: string,
  pool: import("@/types/home").CardPool,
  dashboardCategory = "home-overview"
): Promise<void> {
  const dir = getSectionDir(sectionId, dashboardCategory);
  if (!existsSync(dir)) {
    await mkdir(dir, { recursive: true });
  }
  const finalized = await finalizeHubCardPoolSourceQuality(pool, {
    demoteEmptyCards: true,
  });
  await writeJSON(path.join(dir, CARD_POOL_FILE), finalized);
}

export async function getCardPoolSignature(
  sectionId: string,
  dashboardCategory = "home-overview"
): Promise<string> {
  const dir = getSectionDir(sectionId, dashboardCategory);
  const poolPath = path.join(dir, CARD_POOL_FILE);
  if (!existsSync(poolPath)) {
    return "none";
  }
  try {
    const [fileStat, content] = await Promise.all([
      stat(poolPath),
      readFile(poolPath),
    ]);
    const contentHash = crypto
      .createHash("sha256")
      .update(content)
      .digest("hex")
      .slice(0, 12);
    return `${Math.floor(fileStat.mtimeMs)}:${fileStat.size}:${contentHash}`;
  } catch {
    return "none";
  }
}

/**
 * Migrate the latest version file into a card pool.
 * Converts each trend in the active version to a ManagedCard with status "promoted".
 */
export async function migrateVersionToCardPool(
  sectionId: string,
  dashboardCategory = "home-overview"
): Promise<import("@/types/home").CardPool | null> {
  const existing = await getCardPool(sectionId, dashboardCategory);
  if (existing) return existing;

  const sectionData = await getSectionData<import("@/types/home").HomeTrendSection>(
    sectionId,
    dashboardCategory
  );
  if (!sectionData) return null;

  const section = sectionData.data;
  const batchId = `seed-${sectionData.generatedAt || new Date().toISOString()}`;
  const addedAt = sectionData.generatedAt || new Date().toISOString();

  const cards: import("@/types/home").ManagedCard[] = section.trends.map((trend) => ({
    ...trend,
    cardId: crypto.randomUUID(),
    status: "promoted" as const,
    addedAt,
    refreshBatchId: batchId,
    refreshType: "seed" as const,
  }));

  const pool: import("@/types/home").CardPool = {
    sectionMeta: {
      id: section.id,
      title: section.title,
      subtitle: section.subtitle,
      variant: section.variant,
    },
    cards,
    lastRefreshedAt: addedAt,
  };

  await setCardPool(sectionId, pool, dashboardCategory);
  return pool;
}

/**
 * Assemble full dashboard data by merging section-level overrides
 * on top of full-page base data.
 */
export async function assembleDashboardData(baseData: import("@/types/home").HomeData, dashboardCategory = "home-overview"): Promise<import("@/types/home").HomeData> {
  const sections = await Promise.all(
    baseData.map(async (section) => {
      const sectionCache = await getSectionData<import("@/types/home").HomeTrendSection>(
        section.id,
        dashboardCategory
      );
      return sectionCache ? sectionCache.data : section;
    })
  );

  return sections;
}

export async function assembleDashboardDataWithSectionVersions(
  baseData: import("@/types/home").HomeData,
  sectionVersions: Partial<Record<string, string>>,
  dashboardCategory = "home-overview"
): Promise<import("@/types/home").HomeData> {
  const sections = await Promise.all(
    baseData.map(async (section) => {
      const requestedVersion = sectionVersions[section.id];
      if (!requestedVersion || requestedVersion === "seed") {
        return section;
      }

      const sectionCache = await getSectionDataVersion<import("@/types/home").HomeTrendSection>(
        section.id,
        requestedVersion,
        dashboardCategory
      );
      return sectionCache ? sectionCache.data : section;
    })
  );

  return sections;
}

// --- Deep dive data loading ---

export async function getDeepDiveData<T>(
  category: string,
  slug: string,
  seedFilename?: string
): Promise<{ data: T; source: "cache" | "seed"; version: string } | null> {
  // Check active version pointer
  const active = await getActiveVersion(category, slug);

  if (active !== "seed") {
    const cached = await getCachedResult<T>(category, slug);
    if (cached) {
      return { data: cached.data, source: "cache", version: active };
    }
  }

  // Fall back to seed data if available
  if (seedFilename) {
    const seedPath = getSeedPath(seedFilename);
    if (existsSync(seedPath)) {
      const seed = await loadSeedData<T>(seedFilename);
      return { data: seed, source: "seed", version: "seed" };
    }
  }

  return null;
}

export async function getDeepDiveDataVersion<T>(
  category: string,
  slug: string,
  version: string
): Promise<{ data: T; source: "cache"; version: string } | null> {
  const cached = await getCachedResultVersion<T>(category, slug, version);
  if (!cached) return null;
  return { data: cached.data, source: "cache", version };
}
