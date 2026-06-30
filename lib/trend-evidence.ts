import "server-only";

import Database from "better-sqlite3";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "fs";
import path from "path";
import { spawnSync } from "child_process";
import {
  getAllowedSourceNamesForPolicy,
  getPolicyRefreshProfile,
  getRequiredSourceNamesForPolicy,
  getWeightedSourcesForPolicy,
  type TrendGenerationPolicy,
} from "@/lib/trend-policies";
import { normalizeSourceName } from "@/lib/sources";

const INDEX_VERSION = 1;

type SqliteDb = InstanceType<typeof Database>;

interface CorpusSignature {
  fileCount: number;
  maxMtimeMs: number;
  totalBytes: number;
}

interface RawArticleRecord {
  source?: string;
  url?: string;
  article_url?: string;
  text?: string;
  date?: string;
  source_url?: string;
  source_category?: string;
  source_name?: string;
  listing_url?: string;
  title?: string;
  description?: string;
  published_at?: string;
  image_urls?: string[];
  raw_html_path?: string;
  scraped_at_utc?: string;
  run_id?: string;
}

interface IndexedArticleRecord {
  articleUrl: string;
  sourceName: string;
  normalizedSourceName: string;
  sourceSlug: string;
  sourceCategory: string;
  title: string;
  description: string;
  body: string;
  publishedAt: string;
  effectiveDate: string;
  effectiveDateUnix: number;
  scrapedAtUtc: string;
  scrapedAtUnix: number;
  sourceUrl: string;
  listingUrl: string;
  imageUrls: string[];
  rawHtmlPath: string;
  runId: string;
}

export interface EvidenceArticleMetadata {
  id: number;
  articleUrl: string;
  sourceName: string;
  title: string;
  description: string;
  effectiveDate: string;
  effectiveDateUnix: number;
  weight: number;
  relevanceScore: number;
}

export interface EvidenceArticleRecord extends EvidenceArticleMetadata {
  body: string;
  imageUrls: string[];
  sourceUrl: string;
  listingUrl: string;
  rawHtmlPath: string;
  runId: string;
}

interface FilteredArticleMetadataOptions {
  balanceLimit?: number;
  selectionLimit?: number;
}

interface SearchArticlesByTermsOptions {
  matchMode?: "or" | "and";
  allowWeakFallback?: boolean;
}

export interface EvidenceSourceCoverage {
  sourceName: string;
  normalizedSourceName: string;
  weight: number;
  required: boolean;
  articleCount: number;
  latestDate: string | null;
}

export interface EvidencePreflightResult {
  sufficient: boolean;
  articleCount: number;
  distinctSourceCount: number;
  latestArticleDate: string | null;
  missingRequiredSources: string[];
  sourceCoverage: EvidenceSourceCoverage[];
  refreshSourceNames: string[];
  reasons: string[];
}

export interface ScrapeRefreshResult {
  requestId: string;
  requestFile: string;
  success: boolean;
  stdout: string;
  stderr: string;
}

let cachedDb: SqliteDb | null = null;
let cachedDbPath = "";
let cachedSignatureKey = "";

function sortMetadataRowsForSelection(
  rows: EvidenceArticleMetadata[]
): EvidenceArticleMetadata[] {
  return [...rows].sort((a, b) => {
    if (a.relevanceScore !== b.relevanceScore) {
      return b.relevanceScore - a.relevanceScore;
    }
    if (a.weight !== b.weight) {
      return b.weight - a.weight;
    }
    return b.effectiveDateUnix - a.effectiveDateUnix;
  });
}

function balanceMetadataUniverse(
  rows: EvidenceArticleMetadata[],
  limit: number
): EvidenceArticleMetadata[] {
  const grouped = new Map<string, EvidenceArticleMetadata[]>();
  for (const row of sortMetadataRowsForSelection(rows)) {
    const key = normalizeSourceName(row.sourceName);
    const existing = grouped.get(key);
    if (existing) {
      existing.push(row);
    } else {
      grouped.set(key, [row]);
    }
  }

  const groupCount = grouped.size;
  if (rows.length <= limit && groupCount <= 4) {
    return rows;
  }
  const effectiveLimit = Math.min(limit, rows.length);
  const perSourceCap =
    groupCount <= 4
      ? limit
      : Math.max(
          4,
          Math.ceil(effectiveLimit / Math.max(6, Math.min(groupCount, 18))) + 1
        );

  const selected: EvidenceArticleMetadata[] = [];
  const groups = [...grouped.entries()]
    .map(([sourceKey, sourceRows]) => ({
      sourceKey,
      // Cap dominant publishers in the discovery universe so the LLM sees a broader
      // cross-source slice of the corpus instead of dozens of near-duplicate rows
      // from the same publication.
      rows: sourceRows.slice(0, perSourceCap),
      cursor: 0,
      weight: sourceRows[0]?.weight || 0,
      topScore: sourceRows[0]?.relevanceScore || 0,
      topDate: sourceRows[0]?.effectiveDateUnix || 0,
    }))
    .sort((a, b) => {
      if (a.weight !== b.weight) {
        return b.weight - a.weight;
      }
      if (a.topScore !== b.topScore) {
        return b.topScore - a.topScore;
      }
      if (a.rows.length !== b.rows.length) {
        return b.rows.length - a.rows.length;
      }
      return b.topDate - a.topDate;
    });

  while (selected.length < limit) {
    let addedThisRound = false;
    for (const group of groups) {
      const next = group.rows[group.cursor];
      if (!next) {
        continue;
      }
      selected.push(next);
      group.cursor += 1;
      addedThisRound = true;
      if (selected.length >= limit) {
        break;
      }
    }

    if (!addedThisRound) {
      break;
    }
  }

  return sortMetadataRowsForSelection(selected);
}

interface TrendEvidencePaths {
  cacheRoot: string;
  requestRoot: string;
  dbPath: string;
  collectedRoot: string;
  scrapeRequestRunner: string;
}

function ensureDir(dirPath: string): void {
  mkdirSync(dirPath, { recursive: true });
}

function getTrendEvidencePaths(): TrendEvidencePaths {
  const dataRoot = path.join(process.cwd(), "data");
  const cacheRoot = process.env.TREND_EVIDENCE_CACHE_ROOT
    ? path.resolve(process.env.TREND_EVIDENCE_CACHE_ROOT)
    : path.join(dataRoot, "cache");

  return {
    cacheRoot,
    requestRoot: process.env.TREND_EVIDENCE_REQUEST_ROOT
      ? path.resolve(process.env.TREND_EVIDENCE_REQUEST_ROOT)
      : path.join(cacheRoot, "trend-refresh-requests"),
    dbPath: process.env.TREND_EVIDENCE_DB_PATH
      ? path.resolve(process.env.TREND_EVIDENCE_DB_PATH)
      : path.join(cacheRoot, "trend-evidence.sqlite"),
    collectedRoot: process.env.TREND_EVIDENCE_COLLECTED_ROOT
      ? path.resolve(process.env.TREND_EVIDENCE_COLLECTED_ROOT)
      : path.join(process.cwd(), "data-collection", "collected"),
    scrapeRequestRunner: path.resolve(
      process.cwd(),
      "data-collection",
      "scrapers",
      "run_scrape_request.cjs"
    ),
  };
}

function getDb(): SqliteDb {
  const { cacheRoot, dbPath } = getTrendEvidencePaths();
  if (cachedDb && cachedDbPath !== dbPath) {
    closeDb();
  }
  if (!cachedDb) {
    ensureDir(cacheRoot);
    cachedDb = new Database(dbPath);
    cachedDbPath = dbPath;
    cachedDb.pragma("journal_mode = WAL");
    cachedDb.pragma("foreign_keys = ON");
    initializeSchema(cachedDb);
  }
  return cachedDb;
}

function closeDb(): void {
  if (cachedDb) {
    cachedDb.close();
    cachedDb = null;
  }
  cachedDbPath = "";
}

function initializeSchema(db: SqliteDb): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS metadata (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS articles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      article_url TEXT NOT NULL UNIQUE,
      source_name TEXT NOT NULL,
      normalized_source_name TEXT NOT NULL,
      source_slug TEXT NOT NULL,
      source_category TEXT,
      title TEXT,
      description TEXT,
      body TEXT,
      published_at TEXT,
      effective_date TEXT,
      effective_date_unix INTEGER NOT NULL,
      scraped_at_utc TEXT,
      scraped_at_unix INTEGER NOT NULL,
      source_url TEXT,
      listing_url TEXT,
      image_urls_json TEXT,
      raw_html_path TEXT,
      run_id TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_articles_source_date
      ON articles(normalized_source_name, effective_date_unix DESC);

    CREATE INDEX IF NOT EXISTS idx_articles_date
      ON articles(effective_date_unix DESC);

    CREATE VIRTUAL TABLE IF NOT EXISTS article_fts USING fts5(
      article_id UNINDEXED,
      title,
      description,
      body
    );
  `);
}

function walkArticleFiles(rootDir: string): string[] {
  if (!existsSync(rootDir)) {
    return [];
  }

  const out: string[] = [];
  const stack = [rootDir];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
        continue;
      }
      if (entry.isFile() && entry.name === "articles.jsonl") {
        out.push(fullPath);
      }
    }
  }

  return out.sort();
}

function computeCorpusSignature(files: string[]): CorpusSignature {
  let maxMtimeMs = 0;
  let totalBytes = 0;

  for (const filePath of files) {
    const stats = statSync(filePath);
    totalBytes += stats.size;
    maxMtimeMs = Math.max(maxMtimeMs, stats.mtimeMs);
  }

  return {
    fileCount: files.length,
    maxMtimeMs,
    totalBytes,
  };
}

function signatureKey(signature: CorpusSignature): string {
  return [
    INDEX_VERSION,
    signature.fileCount,
    signature.maxMtimeMs,
    signature.totalBytes,
  ].join(":");
}

function getStoredSignature(db: SqliteDb): string {
  const row = db
    .prepare("SELECT value FROM metadata WHERE key = 'corpus_signature'")
    .get() as { value?: string } | undefined;
  return row?.value || "";
}

function setMetadata(db: SqliteDb, key: string, value: string): void {
  db.prepare(
    `
      INSERT INTO metadata(key, value)
      VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `
  ).run(key, value);
}

function safeIsoDate(value: string | undefined): string {
  if (!value) {
    return "";
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function toUnix(value: string): number {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

function uniq(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function normalizeRecord(record: RawArticleRecord, filePath: string): IndexedArticleRecord | null {
  const articleUrl = String(record.article_url || record.url || "").trim();
  const sourceName = String(record.source_name || record.source || "").trim();
  if (!articleUrl || !sourceName) {
    return null;
  }

  const publishedAt = safeIsoDate(record.published_at || record.date);
  const scrapedAtUtc = safeIsoDate(record.scraped_at_utc) || publishedAt;
  const effectiveDate = publishedAt || scrapedAtUtc;
  if (!effectiveDate) {
    return null;
  }

  return {
    articleUrl,
    sourceName,
    normalizedSourceName: normalizeSourceName(sourceName),
    sourceSlug:
      filePath.split(path.sep).includes("collected")
        ? filePath.split(path.sep)[filePath.split(path.sep).indexOf("collected") + 1] || ""
        : "",
    sourceCategory: String(record.source_category || "").trim(),
    title: String(record.title || "").trim(),
    description: String(record.description || "").trim(),
    body: String(record.text || "").trim(),
    publishedAt,
    effectiveDate,
    effectiveDateUnix: toUnix(effectiveDate),
    scrapedAtUtc,
    scrapedAtUnix: toUnix(scrapedAtUtc || effectiveDate),
    sourceUrl: String(record.source_url || "").trim(),
    listingUrl: String(record.listing_url || "").trim(),
    imageUrls: uniq(Array.isArray(record.image_urls) ? record.image_urls : []),
    rawHtmlPath: String(record.raw_html_path || "").trim(),
    runId: String(record.run_id || "").trim(),
  };
}

function buildIndexedArticleMap(files: string[]): Map<string, IndexedArticleRecord> {
  const map = new Map<string, IndexedArticleRecord>();

  for (const filePath of files) {
    const lines = readFileSync(filePath, "utf8")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    for (const line of lines) {
      let parsed: RawArticleRecord;
      try {
        parsed = JSON.parse(line) as RawArticleRecord;
      } catch {
        continue;
      }

      const normalized = normalizeRecord(parsed, filePath);
      if (!normalized) {
        continue;
      }

      const existing = map.get(normalized.articleUrl);
      if (!existing) {
        map.set(normalized.articleUrl, normalized);
        continue;
      }

      const keepExisting = existing.scrapedAtUnix >= normalized.scrapedAtUnix;
      const mergedImages = uniq([...existing.imageUrls, ...normalized.imageUrls]);
      const next = keepExisting
        ? { ...existing, imageUrls: mergedImages }
        : {
            ...normalized,
            imageUrls: mergedImages,
          };
      map.set(normalized.articleUrl, next);
    }
  }

  return map;
}

export async function ensureTrendEvidenceIndex(
  options?: { force?: boolean }
): Promise<{ articleCount: number; dbPath: string; rebuilt: boolean }> {
  const { collectedRoot, dbPath } = getTrendEvidencePaths();
  const files = walkArticleFiles(collectedRoot);
  const signature = computeCorpusSignature(files);
  const nextSignatureKey = signatureKey(signature);

  if (
    !options?.force &&
    existsSync(dbPath)
  ) {
    const db = getDb();
    const stored = getStoredSignature(db);
    if (stored === nextSignatureKey && cachedSignatureKey === nextSignatureKey) {
      const row = db
        .prepare("SELECT COUNT(*) AS count FROM articles")
        .get() as { count: number };
      return { articleCount: row.count, dbPath, rebuilt: false };
    }
    if (stored === nextSignatureKey) {
      cachedSignatureKey = nextSignatureKey;
      const row = db
        .prepare("SELECT COUNT(*) AS count FROM articles")
        .get() as { count: number };
      return { articleCount: row.count, dbPath, rebuilt: false };
    }
  }

  closeDb();
  if (existsSync(dbPath)) {
    rmSync(dbPath, { force: true });
  }
  cachedSignatureKey = "";

  const db = getDb();
  const articles = [...buildIndexedArticleMap(files).values()];
  const insertArticle = db.prepare(`
    INSERT INTO articles (
      article_url,
      source_name,
      normalized_source_name,
      source_slug,
      source_category,
      title,
      description,
      body,
      published_at,
      effective_date,
      effective_date_unix,
      scraped_at_utc,
      scraped_at_unix,
      source_url,
      listing_url,
      image_urls_json,
      raw_html_path,
      run_id
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertFts = db.prepare(`
    INSERT INTO article_fts(article_id, title, description, body)
    VALUES (?, ?, ?, ?)
  `);

  const transaction = db.transaction((records: IndexedArticleRecord[]) => {
    for (const record of records) {
      const info = insertArticle.run(
        record.articleUrl,
        record.sourceName,
        record.normalizedSourceName,
        record.sourceSlug,
        record.sourceCategory,
        record.title,
        record.description,
        record.body,
        record.publishedAt,
        record.effectiveDate,
        record.effectiveDateUnix,
        record.scrapedAtUtc,
        record.scrapedAtUnix,
        record.sourceUrl,
        record.listingUrl,
        JSON.stringify(record.imageUrls),
        record.rawHtmlPath,
        record.runId
      );

      insertFts.run(
        String(info.lastInsertRowid),
        record.title,
        record.description,
        record.body
      );
    }
  });

  transaction(articles);
  setMetadata(db, "corpus_signature", nextSignatureKey);
  setMetadata(db, "built_at_utc", new Date().toISOString());
  setMetadata(db, "article_count", String(articles.length));
  setMetadata(db, "index_version", String(INDEX_VERSION));
  cachedSignatureKey = nextSignatureKey;

  return { articleCount: articles.length, dbPath, rebuilt: true };
}

function cutoffUnix(policy: TrendGenerationPolicy): number {
  const now = Date.now();
  const multiplier =
    policy.lookback.unit === "day"
      ? policy.lookback.value * 24 * 60 * 60 * 1000
      : policy.lookback.value * 30 * 24 * 60 * 60 * 1000;
  return now - multiplier;
}

function currentUnix(): number {
  return Date.now();
}

function placeholders(count: number): string {
  return new Array(count).fill("?").join(", ");
}

function parseImageUrls(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function countSubstringHits(text: string, rawTerms: string[]): number {
  const normalizedText = text.toLowerCase();
  return rawTerms
    .map((term) => term.trim().toLowerCase())
    .filter(Boolean)
    .reduce((count, term) => count + (normalizedText.includes(term) ? 1 : 0), 0);
}

function getCanonicalUrlKey(url: string): string {
  if (!url) {
    return "";
  }

  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.replace(/^www\./, "").toLowerCase();
    const pathname = parsed.pathname.replace(/\/+$/, "").toLowerCase();
    const search = parsed.search ? parsed.search.toLowerCase() : "";
    return `${hostname}${pathname}${search}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

function dedupeByCanonicalUrl<T extends { articleUrl: string; relevanceScore: number; weight?: number }>(
  rows: T[]
): T[] {
  const bestByUrl = new Map<string, T>();

  for (const row of rows) {
    const key = getCanonicalUrlKey(row.articleUrl);
    const existing = bestByUrl.get(key);
    if (!existing) {
      bestByUrl.set(key, row);
      continue;
    }
    if (row.relevanceScore > existing.relevanceScore) {
      bestByUrl.set(key, row);
      continue;
    }
    if (
      row.relevanceScore === existing.relevanceScore &&
      (row.weight || 0) > (existing.weight || 0)
    ) {
      bestByUrl.set(key, row);
    }
  }

  return [...bestByUrl.values()];
}

function getSourceRule(
  policy: TrendGenerationPolicy,
  sourceName: string
): NonNullable<TrendGenerationPolicy["sourceRules"]>[number] | null {
  const normalized = normalizeSourceName(sourceName);
  return (
    policy.sourceRules?.find(
      (rule) => normalizeSourceName(rule.sourceName) === normalized
    ) || null
  );
}

// Strong call-to-action phrases that mark a gated/promotional download page rather than an
// article. Kept specific so genuine editorial pieces (which merely mention "report") survive.
const GATED_DOWNLOAD_CTA_PHRASES = [
  "download it now",
  "download now",
  "download our",
  "download your",
  "download the report",
  "download the full",
  "download this report",
  "free ebook",
  "free e-book",
  "free report",
  "free download",
  "free guide",
  "get the report",
  "request the report",
  "register to download",
  "register for",
  "claim your",
];

// Path segments that indicate a gated landing / asset page rather than editorial content.
const GATED_DOWNLOAD_PATH_FRAGMENTS = [
  "/download",
  "/downloads",
  "/ebook",
  "/e-book",
  "/whitepaper",
  "/white-paper",
  "/gated",
  "/lead-magnet",
];

function hasGatedDownloadSignal(
  titleLower: string,
  descriptionLower: string,
  urlLower: string
): boolean {
  if (
    GATED_DOWNLOAD_CTA_PHRASES.some(
      (phrase) => titleLower.includes(phrase) || descriptionLower.includes(phrase)
    )
  ) {
    return true;
  }
  return GATED_DOWNLOAD_PATH_FRAGMENTS.some((fragment) => urlLower.includes(fragment));
}

function scoreArticleRelevance(
  policy: TrendGenerationPolicy,
  article: {
    articleUrl: string;
    sourceName: string;
    title: string;
    description: string;
    effectiveDateUnix: number;
  },
  weight: number
): number {
  const title = article.title || "";
  const description = article.description || "";
  const url = article.articleUrl || "";
  const titleLower = title.toLowerCase();
  const descriptionLower = description.toLowerCase();
  const urlLower = url.toLowerCase();

  let score = weight * 2;

  try {
    const parsedUrl = new URL(url);
    const pathname = parsedUrl.pathname.toLowerCase();
    const search = parsedUrl.search.toLowerCase();
    if (pathname === "/" || pathname === "") {
      score -= 30;
    }
    if (
      ["/products/", "/product/", "/shop/", "/collections/", "/category/", "/categories/"].some(
        (fragment) => pathname.includes(fragment)
      )
    ) {
      score -= 18;
    }
    if (
      ["/pages/", "/tag/", "/tags/", "/search", "/account", "/cart"].some(
        (fragment) => pathname.includes(fragment)
      )
    ) {
      score -= 22;
    }
    if (
      ["/subscribe", "/subscription", "/membership"].some((fragment) =>
        pathname.includes(fragment)
      )
    ) {
      score -= 28;
    }
    if (search.includes("cds_tracking_code")) {
      score -= 24;
    }
  } catch {
    score -= 8;
  }

  if (!title && !description) {
    score -= 12;
  } else if (title.length < 12) {
    score -= 6;
  }
  if (
    titleLower.includes("subscribe") ||
    titleLower.includes("all access") ||
    titleLower.includes("membership")
  ) {
    score -= 24;
  }

  // Gated / promotional "download our report / ebook" landing pages give no real insight
  // (e.g. "Annual Fragrance Trends Report - Download it now"). Heavily penalise so they only
  // ever surface as a last resort when nothing substantive qualifies. Keyed on specific CTA
  // phrases + gated path segments to avoid penalising genuine editorial "reports".
  if (hasGatedDownloadSignal(titleLower, descriptionLower, urlLower)) {
    score -= 50;
  }

  const ageDays = Math.max(
    0,
    (Date.now() - article.effectiveDateUnix) / (24 * 60 * 60 * 1000)
  );
  score += Math.max(0, 4 - ageDays / 30);

  const includeTerms = policy.relevanceIncludeTerms || [];
  const excludeTerms = policy.relevanceExcludeTerms || [];
  score += countSubstringHits(titleLower, includeTerms) * 5;
  score += countSubstringHits(descriptionLower, includeTerms) * 3;
  score += countSubstringHits(urlLower, includeTerms) * 2;
  score -= countSubstringHits(titleLower, excludeTerms) * 7;
  score -= countSubstringHits(descriptionLower, excludeTerms) * 4;
  score -= countSubstringHits(urlLower, excludeTerms) * 3;

  const sourceRule = getSourceRule(policy, article.sourceName);
  if (sourceRule) {
    if (
      sourceRule.includeUrlPatterns &&
      sourceRule.includeUrlPatterns.length > 0 &&
      !sourceRule.includeUrlPatterns.some((pattern) =>
        urlLower.includes(pattern.toLowerCase())
      )
    ) {
      return Number.NEGATIVE_INFINITY;
    }
    if (
      sourceRule.excludeUrlPatterns &&
      sourceRule.excludeUrlPatterns.some((pattern) =>
        urlLower.includes(pattern.toLowerCase())
      )
    ) {
      return Number.NEGATIVE_INFINITY;
    }
    score += countSubstringHits(titleLower, sourceRule.includeTerms || []) * 5;
    score += countSubstringHits(descriptionLower, sourceRule.includeTerms || []) * 3;
    score -= countSubstringHits(titleLower, sourceRule.excludeTerms || []) * 7;
    score -= countSubstringHits(descriptionLower, sourceRule.excludeTerms || []) * 4;
  }

  return score;
}

export async function getEvidencePreflight(
  policy: TrendGenerationPolicy
): Promise<EvidencePreflightResult> {
  await ensureTrendEvidenceIndex();
  const db = getDb();
  const allowedSourceNames = await getAllowedSourceNamesForPolicy(policy);
  const weighted = await getWeightedSourcesForPolicy(policy);
  const requiredSourceNames = new Set(
    (await getRequiredSourceNamesForPolicy(policy)).map((name) =>
      normalizeSourceName(name)
    )
  );
  const allowedNormalized = allowedSourceNames
    .map((name) => normalizeSourceName(name))
    .filter((name) => (weighted.get(name) || 0) > 0);

  if (allowedNormalized.length === 0) {
    return {
      sufficient: false,
      articleCount: 0,
      distinctSourceCount: 0,
      latestArticleDate: null,
      missingRequiredSources: [],
      sourceCoverage: [],
      refreshSourceNames: [],
      reasons: ["no allowed sources resolved for the section policy"],
    };
  }

  const sql = `
    SELECT
      normalized_source_name AS normalizedSourceName,
      MIN(source_name) AS sourceName,
      COUNT(*) AS articleCount,
      MAX(effective_date) AS latestDate
    FROM articles
    WHERE normalized_source_name IN (${placeholders(allowedNormalized.length)})
      AND effective_date_unix >= ?
      AND effective_date_unix <= ?
    GROUP BY normalized_source_name
  `;

  const rows = db
    .prepare(sql)
    .all(...allowedNormalized, cutoffUnix(policy), currentUnix()) as Array<{
      normalizedSourceName: string;
      sourceName: string;
      articleCount: number;
      latestDate: string | null;
    }>;

  const rowMap = new Map(rows.map((row) => [row.normalizedSourceName, row]));
  const sourceCoverage: EvidenceSourceCoverage[] = allowedNormalized.map((normalized) => {
    const row = rowMap.get(normalized);
    return {
      sourceName: row?.sourceName || allowedSourceNames.find((name) => normalizeSourceName(name) === normalized) || normalized,
      normalizedSourceName: normalized,
      weight: weighted.get(normalized) || 0,
      required: requiredSourceNames.has(normalized),
      articleCount: row?.articleCount || 0,
      latestDate: row?.latestDate || null,
    };
  });

  const articleCount = sourceCoverage.reduce((sum, item) => sum + item.articleCount, 0);
  const distinctSourceCount = sourceCoverage.filter((item) => item.articleCount > 0).length;
  const latestArticleDate = sourceCoverage.reduce<string | null>((latest, item) => {
    if (!item.latestDate) {
      return latest;
    }
    if (!latest) {
      return item.latestDate;
    }
    return new Date(item.latestDate).getTime() > new Date(latest).getTime()
      ? item.latestDate
      : latest;
  }, null);
  const missingRequiredSources = sourceCoverage
    .filter((item) => item.required && item.articleCount === 0)
    .map((item) => item.sourceName);

  const reasons: string[] = [];
  if (articleCount < policy.minArticleCount) {
    reasons.push(
      `insufficient articles in lookback window (${articleCount}/${policy.minArticleCount})`
    );
  }
  if (distinctSourceCount < policy.minDistinctSources) {
    reasons.push(
      `insufficient source diversity (${distinctSourceCount}/${policy.minDistinctSources})`
    );
  }
  if (missingRequiredSources.length > 0) {
    reasons.push(`missing required sources: ${missingRequiredSources.join(", ")}`);
  }
  if (latestArticleDate) {
    const freshnessAgeDays =
      (Date.now() - new Date(latestArticleDate).getTime()) / (24 * 60 * 60 * 1000);
    if (freshnessAgeDays > policy.freshnessMaxAgeDays) {
      reasons.push(
        `latest article is older than freshness threshold (${Math.floor(
          freshnessAgeDays
        )}d > ${policy.freshnessMaxAgeDays}d)`
      );
    }
  } else {
    reasons.push("no articles found in the requested lookback window");
  }

  const refreshSourceNames = sourceCoverage
    .filter((item) => item.required || item.articleCount === 0)
    .sort((a, b) => {
      if (a.required !== b.required) {
        return a.required ? -1 : 1;
      }
      if (a.weight !== b.weight) {
        return b.weight - a.weight;
      }
      return a.articleCount - b.articleCount;
    })
    .slice(0, policy.refreshMaxSources || 8)
    .map((item) => item.sourceName);

  return {
    sufficient: reasons.length === 0,
    articleCount,
    distinctSourceCount,
    latestArticleDate,
    missingRequiredSources,
    sourceCoverage,
    refreshSourceNames,
    reasons,
  };
}

export async function getFilteredArticleMetadata(
  policy: TrendGenerationPolicy,
  options: FilteredArticleMetadataOptions = {}
): Promise<EvidenceArticleMetadata[]> {
  await ensureTrendEvidenceIndex();
  const db = getDb();
  const allowedSourceNames = await getAllowedSourceNamesForPolicy(policy);
  const weighted = await getWeightedSourcesForPolicy(policy);
  const allowedNormalized = allowedSourceNames
    .map((name) => normalizeSourceName(name))
    .filter((name) => (weighted.get(name) || 0) > 0);
  if (allowedNormalized.length === 0) {
    return [];
  }

  const rows = db
    .prepare(
      `
        SELECT
          id,
          article_url AS articleUrl,
          source_name AS sourceName,
          title,
          description,
          effective_date AS effectiveDate,
          effective_date_unix AS effectiveDateUnix
        FROM articles
        WHERE normalized_source_name IN (${placeholders(allowedNormalized.length)})
          AND effective_date_unix >= ?
          AND effective_date_unix <= ?
      `
    )
    .all(...allowedNormalized, cutoffUnix(policy), currentUnix()) as Array<{
      id: number;
      articleUrl: string;
      sourceName: string;
      title: string;
      description: string;
      effectiveDate: string;
      effectiveDateUnix: number;
    }>;

  const scoredRows = sortMetadataRowsForSelection(
    rows.map((row) => {
      const weight = weighted.get(normalizeSourceName(row.sourceName)) || 0;
      return {
        ...row,
        weight,
        relevanceScore: scoreArticleRelevance(policy, row, weight),
      };
    })
  );
  const minRelevanceScore = policy.minimumRelevanceScore;
  const qualifyingCount =
    minRelevanceScore === undefined
      ? scoredRows.length
      : scoredRows.filter(
          (candidate) => candidate.relevanceScore >= minRelevanceScore
        ).length;
  const filteredRows = scoredRows.filter((row) => {
    if (!Number.isFinite(row.relevanceScore)) {
      return false;
    }
    if (minRelevanceScore === undefined) {
      return true;
    }
    if (qualifyingCount < policy.minArticleCount) {
      return true;
    }
    return row.relevanceScore >= minRelevanceScore;
  });

  const selectionLimit = options.selectionLimit ?? policy.articleSelectionLimit;
  const balanceLimit = options.balanceLimit ?? selectionLimit;
  const dedupedRows = dedupeByCanonicalUrl(filteredRows);
  const balancedRows =
    balanceLimit > 0
      ? balanceMetadataUniverse(dedupedRows, balanceLimit)
      : dedupedRows;

  if (selectionLimit > 0 && balancedRows.length > selectionLimit) {
    return balancedRows.slice(0, selectionLimit);
  }

  return balancedRows;
}

export async function getArticlesByIds(
  ids: number[]
): Promise<EvidenceArticleRecord[]> {
  await ensureTrendEvidenceIndex();
  if (ids.length === 0) {
    return [];
  }

  const db = getDb();
  const rows = db
    .prepare(
      `
        SELECT
          id,
          article_url AS articleUrl,
          source_name AS sourceName,
          title,
          description,
          body,
          effective_date AS effectiveDate,
          effective_date_unix AS effectiveDateUnix,
          image_urls_json AS imageUrlsJson,
          source_url AS sourceUrl,
          listing_url AS listingUrl,
          raw_html_path AS rawHtmlPath,
          run_id AS runId
        FROM articles
        WHERE id IN (${placeholders(ids.length)})
      `
    )
    .all(...ids) as Array<{
      id: number;
      articleUrl: string;
      sourceName: string;
      title: string;
      description: string;
      body: string;
      effectiveDate: string;
      effectiveDateUnix: number;
      imageUrlsJson: string;
      sourceUrl: string;
      listingUrl: string;
      rawHtmlPath: string;
      runId: string;
    }>;

  return rows.map((row) => ({
    id: row.id,
    articleUrl: row.articleUrl,
    sourceName: row.sourceName,
    title: row.title,
    description: row.description,
    body: row.body,
    effectiveDate: row.effectiveDate,
    effectiveDateUnix: row.effectiveDateUnix,
    weight: 0,
    relevanceScore: 0,
    imageUrls: parseImageUrls(row.imageUrlsJson),
    sourceUrl: row.sourceUrl,
    listingUrl: row.listingUrl,
    rawHtmlPath: row.rawHtmlPath,
    runId: row.runId,
  }));
}

export async function getArticlesByUrls(
  urls: string[]
): Promise<EvidenceArticleRecord[]> {
  await ensureTrendEvidenceIndex();
  const normalized = uniq(
    urls
      .map((value) => value.trim())
      .filter(Boolean)
  );
  if (normalized.length === 0) {
    return [];
  }

  const db = getDb();
  const rows = db
    .prepare(
      `
        SELECT
          id,
          article_url AS articleUrl,
          source_name AS sourceName,
          title,
          description,
          body,
          effective_date AS effectiveDate,
          effective_date_unix AS effectiveDateUnix,
          image_urls_json AS imageUrlsJson,
          source_url AS sourceUrl,
          listing_url AS listingUrl,
          raw_html_path AS rawHtmlPath,
          run_id AS runId
        FROM articles
        WHERE article_url IN (${placeholders(normalized.length)})
      `
    )
    .all(...normalized) as Array<{
      id: number;
      articleUrl: string;
      sourceName: string;
      title: string;
      description: string;
      body: string;
      effectiveDate: string;
      effectiveDateUnix: number;
      imageUrlsJson: string;
      sourceUrl: string;
      listingUrl: string;
      rawHtmlPath: string;
      runId: string;
    }>;

  return rows.map((row) => ({
    id: row.id,
    articleUrl: row.articleUrl,
    sourceName: row.sourceName,
    title: row.title,
    description: row.description,
    body: row.body,
    effectiveDate: row.effectiveDate,
    effectiveDateUnix: row.effectiveDateUnix,
    weight: 0,
    relevanceScore: 0,
    imageUrls: parseImageUrls(row.imageUrlsJson),
    sourceUrl: row.sourceUrl,
    listingUrl: row.listingUrl,
    rawHtmlPath: row.rawHtmlPath,
    runId: row.runId,
  }));
}

function toFtsTerms(rawTerms: string[]): string[] {
  return uniq(
    rawTerms
      .flatMap((term) => term.split(/\s+/))
      .map((term) => term.replace(/[^a-z0-9]/gi, "").trim().toLowerCase())
      .filter((term) => term.length >= 3)
  ).slice(0, 8);
}

function toFtsQuery(
  rawTerms: string[],
  matchMode: SearchArticlesByTermsOptions["matchMode"] = "or"
): string {
  const terms = toFtsTerms(rawTerms);
  if (terms.length === 0) {
    return "";
  }
  return matchMode === "and" ? terms.join(" ") : terms.join(" OR ");
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\"'\"'`)}'`;
}

export async function searchArticlesByTerms(
  policy: TrendGenerationPolicy,
  terms: string[],
  limit = 12,
  options: SearchArticlesByTermsOptions = {}
): Promise<EvidenceArticleRecord[]> {
  const query = toFtsQuery(terms, options.matchMode);
  if (!query) {
    return [];
  }

  await ensureTrendEvidenceIndex();
  const db = getDb();
  const allowedSourceNames = await getAllowedSourceNamesForPolicy(policy);
  const weighted = await getWeightedSourcesForPolicy(policy);
  const allowedNormalized = allowedSourceNames
    .map((name) => normalizeSourceName(name))
    .filter((name) => (weighted.get(name) || 0) > 0);
  if (allowedNormalized.length === 0) {
    return [];
  }

  const rows = db
    .prepare(
      `
        SELECT
          a.id AS id,
          a.article_url AS articleUrl,
          a.source_name AS sourceName,
          a.title AS title,
          a.description AS description,
          a.body AS body,
          a.effective_date AS effectiveDate,
          a.effective_date_unix AS effectiveDateUnix,
          a.image_urls_json AS imageUrlsJson,
          a.source_url AS sourceUrl,
          a.listing_url AS listingUrl,
          a.raw_html_path AS rawHtmlPath,
          a.run_id AS runId,
          bm25(article_fts) AS score
        FROM article_fts
        JOIN articles a
          ON a.id = CAST(article_fts.article_id AS INTEGER)
        WHERE article_fts MATCH ?
          AND a.normalized_source_name IN (${placeholders(allowedNormalized.length)})
          AND a.effective_date_unix >= ?
          AND a.effective_date_unix <= ?
        ORDER BY score
        LIMIT ?
      `
    )
    .all(
      query,
      ...allowedNormalized,
      cutoffUnix(policy),
      currentUnix(),
      limit
    ) as Array<{
      id: number;
      articleUrl: string;
      sourceName: string;
      title: string;
      description: string;
      body: string;
      effectiveDate: string;
      effectiveDateUnix: number;
      imageUrlsJson: string;
      sourceUrl: string;
      listingUrl: string;
      rawHtmlPath: string;
      runId: string;
    }>;

  const mapped = dedupeByCanonicalUrl(rows.map((row) => {
    const weight = weighted.get(normalizeSourceName(row.sourceName)) || 0;
    return {
      id: row.id,
      articleUrl: row.articleUrl,
      sourceName: row.sourceName,
      title: row.title,
      description: row.description,
      body: row.body,
      effectiveDate: row.effectiveDate,
      effectiveDateUnix: row.effectiveDateUnix,
      weight,
      relevanceScore: scoreArticleRelevance(policy, row, weight),
      imageUrls: parseImageUrls(row.imageUrlsJson),
      sourceUrl: row.sourceUrl,
      listingUrl: row.listingUrl,
      rawHtmlPath: row.rawHtmlPath,
      runId: row.runId,
    };
  }));

  const minRelevanceScore = policy.minimumRelevanceScore;
  if (minRelevanceScore === undefined) {
    return mapped;
  }

  const filtered = mapped.filter(
    (row) => row.relevanceScore >= minRelevanceScore
  );
  if (options.allowWeakFallback === false) {
    return filtered;
  }
  return filtered.length >= Math.min(limit, policy.minArticleCount)
    ? filtered
    : mapped;
}

export function extractRelevantSnippet(
  article: Pick<EvidenceArticleRecord, "body" | "description" | "title">,
  terms: string[]
): string {
  const content = article.body || article.description || article.title;
  if (!content) {
    return article.title;
  }

  const lowered = content.toLowerCase();
  const queryTerms = toFtsTerms(terms);

  for (const term of queryTerms) {
    const index = lowered.indexOf(term.toLowerCase());
    if (index >= 0) {
      const start = Math.max(0, index - 160);
      const end = Math.min(content.length, index + 260);
      return content.slice(start, end).trim();
    }
  }

  return content.slice(0, 320).trim();
}

export async function runPolicyScrapeRefresh(
  policy: TrendGenerationPolicy,
  sourceNames: string[]
): Promise<ScrapeRefreshResult | null> {
  if (!policy.autoRefreshOnInsufficient || sourceNames.length === 0) {
    return null;
  }

  const { requestRoot, scrapeRequestRunner } = getTrendEvidencePaths();
  ensureDir(requestRoot);
  const requestId = `trend-refresh-${policy.category}-${policy.sectionKey}-${Date.now()}`;
  const requestFile = path.join(requestRoot, `${requestId}.json`);
  const requestBody = {
    request_id: requestId,
    label: `Trend refresh ${policy.category}/${policy.sectionKey}`,
    sources: uniq(sourceNames).slice(0, policy.refreshMaxSources || 8),
    profile: getPolicyRefreshProfile(policy),
    until_date: new Date().toISOString().slice(0, 10),
  };
  writeFileSync(requestFile, `${JSON.stringify(requestBody, null, 2)}\n`, "utf8");

  const command = [
    shellQuote(process.execPath),
    shellQuote(scrapeRequestRunner),
    "--request-file",
    shellQuote(requestFile),
  ].join(" ");
  const result = spawnSync(
    "bash",
    ["-lc", command],
    {
      cwd: process.cwd(),
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
    }
  );

  return {
    requestId,
    requestFile,
    success: result.status === 0,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
  };
}
