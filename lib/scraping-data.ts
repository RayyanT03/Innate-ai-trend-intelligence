import { promises as fs } from "fs";
import path from "path";
import type {
  RegistrySource,
  AuditRecord,
  CollectionRun,
  CollectionRunResult,
  ValidationRun,
  ValidationSourceReport,
  ProbeRun,
  ProbeResult,
  CommerceRun,
  CommerceResult,
  ProductBatchRun,
  ProductBatchResult,
  ArticleSnippet,
  ProductSnippet,
  AggregatedSource,
  SourceDetail,
  RunSummaryStats,
  ScrapeJobRecord,
  ScrapeJobSummarySnapshot,
} from "@/types/scraping";

const DATA_ROOT = process.env.SCRAPING_DATA_ROOT
  ? path.resolve(process.env.SCRAPING_DATA_ROOT)
  : path.join(process.cwd(), "data-collection");
const AGGREGATED_CACHE_TTL_MS = 60_000;

let aggregatedSourcesCache:
  | { expires_at: number; value: { sources: AggregatedSource[]; stats: RunSummaryStats } }
  | null = null;

interface PriorityRegistryRow {
  source_name: string;
  priority_track: string;
  priority_level: string;
  playwright_required: string;
  canonical_target: string;
  notes: string;
  active: string;
}

interface PriorityStatusRow {
  source_name: string;
  source_slug: string;
  priority_track: string;
  priority_level: string;
  article_status: string;
  article_count: number;
  last_run_id: string;
  recent_articles_12m: number;
  probe_status: string;
  quarantined: string;
  canonical_targets: string;
  notes: string;
}

interface PriorityStatusSnapshot {
  generated_at_utc: string;
  summary?: Record<string, number>;
  rows: PriorityStatusRow[];
}

interface SweepStatusRow {
  source_name: string;
  source_slug: string;
  collection_tier: string;
  recent_articles_12m: number;
  last_run_id: string;
  last_run_completed_at_utc: string;
  last_run_successful_articles: number;
  last_run_candidate_urls_found: number;
  probe_run_id: string;
  coverage_assessment: string;
  source_mode: string;
  next_action: string;
  source_usage_policy_count?: number;
  source_usage_max_weight?: number;
  source_usage_required_sections?: string;
  source_usage_excluded_sections?: string;
  health_status?: string;
  repair_strategy?: string;
}

interface SweepStatusSummary {
  sources_total: number;
  high_confidence_full_12m: number;
  high_confidence_no_recent_12m: number;
  partial_confidence: number;
  not_article_source: number;
  blocked: number;
}

interface SweepStatusSnapshot {
  generated_at_utc: string;
  summary?: SweepStatusSummary;
  rows: SweepStatusRow[];
}

interface PriorityMetadata {
  is_priority_source: boolean;
  priority_level: string;
  priority_tracks: string[];
  priority_playwright_required: boolean;
  priority_article_status: "collected" | "covered_existing" | "zero_yield" | "failed" | "not_run" | "unknown";
  priority_recent_articles_12m: number;
  priority_probe_status: string;
  priority_quarantined: "yes" | "no" | "unknown";
  priority_last_run_id: string;
  priority_notes: string[];
  priority_canonical_targets: string[];
}

interface SourceTargetsConfig {
  version: number;
  sources: Array<{
    source_name: string;
    targets: Array<{
      id: string;
      fetch_mode?: string;
      active?: boolean;
    }>;
  }>;
}

interface SourceUsagePolicyConfig {
  version: number;
  policies: Array<{
    source_name: string;
    surface: string;
    section: string;
    weight: number;
  }>;
}

interface SourceTargetMetadata {
  configured_target_ids: string[];
  configured_fetch_modes: string[];
}

interface SourceUsageMetadata {
  source_usage_policy_count: number;
  source_usage_max_weight: number;
  source_usage_required_sections: string[];
  source_usage_excluded_sections: string[];
}

// ── Slug generation ──
export function toSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// ── CSV Parser (simple, no embedded quotes) ──
function parseCSV(content: string): Record<string, string>[] {
  const lines = content.trim().split("\n");
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const values = line.split(",").map((v) => v.trim());
    const record: Record<string, string> = {};
    headers.forEach((h, i) => {
      record[h] = values[i] || "";
    });
    return record;
  });
}

// ── File helpers ──
async function readJSON<T>(filePath: string): Promise<T> {
  const content = await fs.readFile(filePath, "utf-8");
  return JSON.parse(content) as T;
}

async function globFiles(dir: string, prefix: string, ext = ".json"): Promise<string[]> {
  try {
    const files = await fs.readdir(dir);
    return files
      .filter((f) => f.startsWith(prefix) && f.endsWith(ext))
      .sort()
      .map((f) => path.join(dir, f));
  } catch {
    return [];
  }
}

async function readJSONLSnippets<T>(filePath: string, limit = 5): Promise<T[]> {
  try {
    const content = await fs.readFile(filePath, "utf-8");
    const lines = content.trim().split("\n").slice(0, limit);
    return lines.map((line) => JSON.parse(line) as T);
  } catch {
    return [];
  }
}

// ── Data loaders ──

export async function loadRegistry(): Promise<RegistrySource[]> {
  const csvPath = path.join(DATA_ROOT, "sources", "sources_registry.csv");
  const content = await fs.readFile(csvPath, "utf-8");
  const records = parseCSV(content);
  return records.map((r) => ({
    source_name: r.source_name || "",
    in_home_sources: r.in_home_sources === "yes",
    in_beauty_sources: r.in_beauty_sources === "yes",
    home_groups: r.home_groups ? r.home_groups.split("|").filter(Boolean) : [],
    beauty_groups: r.beauty_groups ? r.beauty_groups.split("|").filter(Boolean) : [],
    requires_login: r.requires_login || "unknown",
    canonical_url: r.canonical_url || "",
    last_reviewed_utc: r.last_reviewed_utc || "",
    last_content_update_utc: r.last_content_update_utc || "",
    notes: r.notes || "",
  }));
}

export async function loadLatestAudit(): Promise<AuditRecord[]> {
  const auditDir = path.join(DATA_ROOT, "sources", "audit");
  const files = await globFiles(auditDir, "source_access_audit_", ".json");
  const preferredSuffixes = [
    "-fullwindow.json",
    "-fullcycle.json",
    "-full-extended.json",
    "-full.json",
  ];

  for (const suffix of preferredSuffixes) {
    const matches = files.filter((f) => f.endsWith(suffix));
    if (matches.length > 0) {
      return readJSON<AuditRecord[]>(matches[matches.length - 1]);
    }
  }

  const fallback = files.filter(
    (f) => !f.includes("-smoke") && !f.includes("-nonpriority")
  );
  if (fallback.length === 0) return [];
  return readJSON<AuditRecord[]>(fallback[fallback.length - 1]);
}

function normalizeSourceName(value: string): string {
  return value.toLowerCase().trim().replace(/\s+/g, " ");
}

function dedupeStrings(values: string[]): string[] {
  return [...new Set(values.map((v) => v.trim()).filter(Boolean))];
}

async function loadPriorityRegistryRows(): Promise<PriorityRegistryRow[]> {
  const csvPath = path.join(DATA_ROOT, "sources", "high_priority_sources.csv");
  try {
    const content = await fs.readFile(csvPath, "utf-8");
    const records = parseCSV(content);
    return records.map((r) => ({
      source_name: r.source_name || "",
      priority_track: r.priority_track || "",
      priority_level: r.priority_level || "",
      playwright_required: r.playwright_required || "",
      canonical_target: r.canonical_target || "",
      notes: r.notes || "",
      active: r.active || "",
    }));
  } catch {
    return [];
  }
}

async function loadPriorityStatusSnapshot(): Promise<PriorityStatusSnapshot | null> {
  const jsonPath = path.join(DATA_ROOT, "tracking", "priority-source-status-latest.json");
  try {
    const parsed = await readJSON<PriorityStatusSnapshot>(jsonPath);
    if (!Array.isArray(parsed.rows)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function loadSweepStatusSnapshot(): Promise<SweepStatusSnapshot | null> {
  const jsonPath = path.join(DATA_ROOT, "tracking", "source-sweep-status-latest.json");
  try {
    const parsed = await readJSON<SweepStatusSnapshot>(jsonPath);
    if (!Array.isArray(parsed.rows)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function loadSourceTargetMetadataMap(): Promise<Map<string, SourceTargetMetadata>> {
  const filePath = path.join(DATA_ROOT, "config", "source-targets.json");
  try {
    const parsed = await readJSON<SourceTargetsConfig>(filePath);
    const map = new Map<string, SourceTargetMetadata>();
    for (const source of parsed.sources || []) {
      const activeTargets = (source.targets || []).filter((target) => target.active !== false);
      map.set(normalizeSourceName(source.source_name), {
        configured_target_ids: activeTargets.map((target) => target.id),
        configured_fetch_modes: dedupeStrings(
          activeTargets.map((target) => target.fetch_mode || "http_preferred")
        ),
      });
    }
    return map;
  } catch {
    return new Map();
  }
}

function deriveDefaultWeight({
  inSurface,
  priorityMatch,
  priorityLevel,
}: {
  inSurface: boolean;
  priorityMatch: boolean;
  priorityLevel: string;
}): number | null {
  if (!inSurface) return null;
  if (priorityMatch && priorityLevel === "P0") return 5;
  if (priorityMatch && priorityLevel === "P1") return 4;
  if (priorityMatch) return 4;
  return 3;
}

async function loadSourceUsageMetadataMap(
  registry: RegistrySource[],
  priorityMap: Map<string, PriorityMetadata>
): Promise<Map<string, SourceUsageMetadata>> {
  const filePath = path.join(DATA_ROOT, "config", "source-usage-policy.json");
  let explicitPolicies: SourceUsagePolicyConfig["policies"] = [];
  try {
    const parsed = await readJSON<SourceUsagePolicyConfig>(filePath);
    explicitPolicies = parsed.policies || [];
  } catch {
    explicitPolicies = [];
  }

  const merged = new Map<string, Array<{ surface: string; section: string; weight: number }>>();

  const pushPolicy = (sourceName: string, surface: string, section: string, weight: number) => {
    const key = normalizeSourceName(sourceName);
    const list = merged.get(key) || [];
    const deduped = list.filter((entry) => !(entry.surface === surface && entry.section === section));
    deduped.push({ surface, section, weight });
    merged.set(key, deduped);
  };

  for (const source of registry) {
    const priority = priorityMap.get(normalizeSourceName(source.source_name));
    const homeWeight = deriveDefaultWeight({
      inSurface: source.in_home_sources,
      priorityMatch: Boolean(priority?.priority_tracks.includes("home")),
      priorityLevel: priority?.priority_level || "",
    });
    if (homeWeight !== null) {
      pushPolicy(source.source_name, "home", "*", homeWeight);
    }
    const beautyWeight = deriveDefaultWeight({
      inSurface: source.in_beauty_sources,
      priorityMatch: Boolean(priority?.priority_tracks.includes("beauty")),
      priorityLevel: priority?.priority_level || "",
    });
    if (beautyWeight !== null) {
      pushPolicy(source.source_name, "beauty", "*", beautyWeight);
    }
  }

  for (const policy of explicitPolicies) {
    pushPolicy(policy.source_name, policy.surface, policy.section, Number(policy.weight || 0));
  }

  const out = new Map<string, SourceUsageMetadata>();
  for (const [key, list] of merged.entries()) {
    out.set(key, {
      source_usage_policy_count: list.length,
      source_usage_max_weight: list.reduce((max, item) => Math.max(max, item.weight), 0),
      source_usage_required_sections: list
        .filter((item) => item.weight === 5)
        .map((item) => `${item.surface}:${item.section}`),
      source_usage_excluded_sections: list
        .filter((item) => item.weight === 0)
        .map((item) => `${item.surface}:${item.section}`),
    });
  }
  return out;
}

async function loadPriorityMetadataMap(): Promise<Map<string, PriorityMetadata>> {
  const [priorityRows, prioritySnapshot] = await Promise.all([
    loadPriorityRegistryRows(),
    loadPriorityStatusSnapshot(),
  ]);

  const map = new Map<string, PriorityMetadata>();
  for (const row of priorityRows) {
    if (row.active.toLowerCase() === "no") continue;
    const key = normalizeSourceName(row.source_name);
    const existing = map.get(key);
    const playwrightRequired = row.playwright_required.toLowerCase() === "yes";
    if (!existing) {
      map.set(key, {
        is_priority_source: true,
        priority_level: row.priority_level || "",
        priority_tracks: dedupeStrings([row.priority_track]),
        priority_playwright_required: playwrightRequired,
        priority_article_status: "unknown",
        priority_recent_articles_12m: 0,
        priority_probe_status: "not_run",
        priority_quarantined: "unknown",
        priority_last_run_id: "",
        priority_notes: dedupeStrings([row.notes]),
        priority_canonical_targets: dedupeStrings([row.canonical_target]),
      });
      continue;
    }

    const mergedLevel = dedupeStrings([existing.priority_level, row.priority_level]).join("|");
    map.set(key, {
      ...existing,
      priority_level: mergedLevel || existing.priority_level,
      priority_tracks: dedupeStrings([...existing.priority_tracks, row.priority_track]),
      priority_playwright_required:
        existing.priority_playwright_required || playwrightRequired,
      priority_notes: dedupeStrings([...existing.priority_notes, row.notes]),
      priority_canonical_targets: dedupeStrings([
        ...existing.priority_canonical_targets,
        row.canonical_target,
      ]),
    });
  }

  for (const row of prioritySnapshot?.rows || []) {
    const key = normalizeSourceName(row.source_name);
    const existing = map.get(key);
    const normalizedStatus = row.article_status as PriorityMetadata["priority_article_status"];
    const articleStatus: PriorityMetadata["priority_article_status"] = [
      "collected",
      "covered_existing",
      "zero_yield",
      "failed",
      "not_run",
    ].includes(normalizedStatus)
      ? normalizedStatus
      : "unknown";
    const quarantined: PriorityMetadata["priority_quarantined"] =
      row.quarantined === "yes" || row.quarantined === "no" ? row.quarantined : "unknown";

    const patch: PriorityMetadata = {
      is_priority_source: true,
      priority_level: row.priority_level || "",
      priority_tracks: dedupeStrings((row.priority_track || "").split("|")),
      priority_playwright_required: existing?.priority_playwright_required || false,
      priority_article_status: articleStatus,
      priority_recent_articles_12m: Number(row.recent_articles_12m || 0),
      priority_probe_status: row.probe_status || "not_run",
      priority_quarantined: quarantined,
      priority_last_run_id: row.last_run_id || "",
      priority_notes: dedupeStrings((row.notes || "").split("|")),
      priority_canonical_targets: dedupeStrings((row.canonical_targets || "").split("|")),
    };

    if (!existing) {
      map.set(key, patch);
      continue;
    }

    map.set(key, {
      ...existing,
      priority_level: patch.priority_level || existing.priority_level,
      priority_tracks: dedupeStrings([...existing.priority_tracks, ...patch.priority_tracks]),
      priority_article_status: patch.priority_article_status,
      priority_recent_articles_12m: patch.priority_recent_articles_12m,
      priority_probe_status: patch.priority_probe_status,
      priority_quarantined: patch.priority_quarantined,
      priority_last_run_id: patch.priority_last_run_id || existing.priority_last_run_id,
      priority_notes: dedupeStrings([...existing.priority_notes, ...patch.priority_notes]),
      priority_canonical_targets: dedupeStrings([
        ...existing.priority_canonical_targets,
        ...patch.priority_canonical_targets,
      ]),
    });
  }

  return map;
}

export async function loadCollectionRuns(): Promise<CollectionRun[]> {
  const trackingDir = path.join(DATA_ROOT, "tracking");
  const files = await globFiles(trackingDir, "tier-collection-");
  const runs: CollectionRun[] = [];
  for (const f of files) {
    try {
      runs.push(await readJSON<CollectionRun>(f));
    } catch { /* skip corrupt files */ }
  }
  return runs;
}

export async function loadValidationRuns(): Promise<ValidationRun[]> {
  const trackingDir = path.join(DATA_ROOT, "tracking");
  const files = await globFiles(trackingDir, "tier-validation-");
  const runs: ValidationRun[] = [];
  for (const f of files) {
    try {
      runs.push(await readJSON<ValidationRun>(f));
    } catch { /* skip corrupt files */ }
  }
  return runs;
}

export async function loadProbeRuns(): Promise<ProbeRun[]> {
  const trackingDir = path.join(DATA_ROOT, "tracking");
  const files = await globFiles(trackingDir, "playwright-probe-");
  const runs: ProbeRun[] = [];
  for (const f of files) {
    try {
      runs.push(await readJSON<ProbeRun>(f));
    } catch { /* skip corrupt files */ }
  }
  return runs;
}

export async function loadCommerceRuns(): Promise<CommerceRun[]> {
  const trackingDir = path.join(DATA_ROOT, "tracking");
  const files = await globFiles(trackingDir, "commerce-discovery-");
  const runs: CommerceRun[] = [];
  for (const f of files) {
    try {
      runs.push(await readJSON<CommerceRun>(f));
    } catch { /* skip corrupt files */ }
  }
  return runs;
}

export async function loadProductBatchRuns(): Promise<ProductBatchRun[]> {
  const trackingDir = path.join(DATA_ROOT, "tracking");
  const files = await globFiles(trackingDir, "product-batch-");
  const runs: ProductBatchRun[] = [];
  for (const f of files) {
    try {
      runs.push(await readJSON<ProductBatchRun>(f));
    } catch { /* skip corrupt files */ }
  }
  return runs;
}

// ── Article snippets for a source ──
async function loadArticleSnippets(
  slug: string,
  limit = 50
): Promise<ArticleSnippet[]> {
  const collectedDir = path.join(DATA_ROOT, "collected", slug);
  try {
    const runsDir = path.join(collectedDir, "runs");
    const runDirs = await fs.readdir(runsDir);
    const sorted = runDirs.sort().reverse();
    if (sorted.length === 0) return [];

    const snippets: ArticleSnippet[] = [];
    const seen = new Set<string>();

    // Walk runs newest-first, collecting unique snippets up to `limit`. Latest run may contain
    // only dedupe/no-op rows, so we keep walking older runs until the cap is reached.
    for (const run of sorted) {
      if (snippets.length >= limit) break;
      const jsonlPath = path.join(runsDir, run, "articles.jsonl");
      try {
        const content = await fs.readFile(jsonlPath, "utf-8");
        const lines = content.split("\n").filter(Boolean);
        for (const line of lines) {
          let parsed: ArticleSnippet;
          try {
            parsed = JSON.parse(line) as ArticleSnippet;
          } catch {
            continue;
          }
          const key = parsed.url || parsed.article_url || "";
          if (!key || seen.has(key)) continue;
          seen.add(key);
          snippets.push(parsed);
          if (snippets.length >= limit) break;
        }
      } catch {
        // ignore missing/invalid run file and continue
      }
    }

    snippets.sort((a, b) => {
      const aTs = articleTimestamp(a);
      const bTs = articleTimestamp(b);
      return bTs - aTs;
    });

    return snippets;
  } catch {
    return [];
  }
}

function articleTimestamp(article: ArticleSnippet): number {
  const sources = [
    article.published_at,
    (article as ArticleSnippet & { scraped_at_utc?: string }).scraped_at_utc,
    (article as ArticleSnippet & { date?: string }).date,
  ];
  for (const candidate of sources) {
    if (!candidate) continue;
    const value = new Date(candidate).getTime();
    if (Number.isFinite(value) && value > 0) return value;
  }
  return 0;
}

// ── Product snippets for a source ──
async function loadProductSnippets(slug: string): Promise<ProductSnippet[]> {
  const productsDir = path.join(DATA_ROOT, "collected-products", slug);
  try {
    const runsDir = path.join(productsDir, "runs");
    const runDirs = await fs.readdir(runsDir);
    const sorted = runDirs.sort();
    if (sorted.length === 0) return [];
    const latestRun = sorted[sorted.length - 1];
    const jsonlPath = path.join(runsDir, latestRun, "products.jsonl");
    return readJSONLSnippets<ProductSnippet>(jsonlPath, 5);
  } catch {
    return [];
  }
}

// ── Count articles in collected dir ──
async function countCollectedArticles(slug: string): Promise<number> {
  const collectedDir = path.join(DATA_ROOT, "collected", slug, "runs");
  try {
    const runDirs = await fs.readdir(collectedDir);
    let total = 0;
    for (const run of runDirs) {
      try {
        const content = await fs.readFile(
          path.join(collectedDir, run, "articles.jsonl"),
          "utf-8"
        );
        total += content.trim().split("\n").filter(Boolean).length;
      } catch { /* no articles file */ }
    }
    return total;
  } catch {
    return 0;
  }
}

// ── Scheduled scrape jobs (current daily pipeline) ──
async function loadScrapeJobSummary(): Promise<ScrapeJobSummarySnapshot | null> {
  const jsonPath = path.join(
    DATA_ROOT,
    "tracking",
    "scrape-jobs",
    "scrape-job-summary-latest.json"
  );
  try {
    const parsed = await readJSON<ScrapeJobSummarySnapshot>(jsonPath);
    if (!parsed.generated_at_utc) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Derive the dashboard's collection/job-health stats from the scheduled
 * scrape pipeline's summary snapshot. Pure for unit testing.
 *
 * Note: snapshot.counts.completed/failed are LIFETIME job-record totals;
 * health must come from the recent_jobs window so months-old failures
 * don't read as current problems.
 */
export function deriveScrapeJobStats(snapshot: ScrapeJobSummarySnapshot | null): {
  last_collection: RunSummaryStats["last_collection"];
  scrape_jobs: RunSummaryStats["scrape_jobs"];
} {
  if (!snapshot) {
    return { last_collection: null, scrape_jobs: null };
  }

  // The same job can appear in both arrays; keep the record that carries
  // result_summary (latest_schedule_jobs) over the slimmer recent_jobs copy.
  const jobsById = new Map<string, ScrapeJobRecord>();
  for (const job of [
    ...(Array.isArray(snapshot.recent_jobs) ? snapshot.recent_jobs : []),
    ...(Array.isArray(snapshot.latest_schedule_jobs) ? snapshot.latest_schedule_jobs : []),
  ]) {
    const existing = jobsById.get(job.job_id);
    if (!existing || (job.result_summary && !existing.result_summary)) {
      jobsById.set(job.job_id, job);
    }
  }
  const completedJobs = [...jobsById.values()]
    .filter((job) => job.status === "completed" && job.completed_at_utc)
    .sort((a, b) => (a.completed_at_utc || "").localeCompare(b.completed_at_utc || ""));
  const newest = completedJobs.length > 0 ? completedJobs[completedJobs.length - 1] : null;

  const recentJobs = Array.isArray(snapshot.recent_jobs) ? snapshot.recent_jobs : [];
  const completedSchedules = (
    Array.isArray(snapshot.latest_schedule_jobs) ? snapshot.latest_schedule_jobs : []
  ).filter((job) => job.status === "completed");
  const weekly = completedSchedules.find((job) => job.schedule_id === "all-active-weekly");

  return {
    last_collection: newest
      ? {
          run_id: newest.job_id,
          label: newest.label || newest.schedule_id || "Scheduled scrape",
          completed_at: newest.completed_at_utc || "",
          sources: Number(newest.source_count || 0),
          total_tasks: Number(newest.result_summary?.total_tasks || newest.task_count || 0),
          succeeded_tasks: Number(newest.result_summary?.succeeded_tasks || 0),
          failed_tasks: Number(newest.result_summary?.failed_tasks || 0),
        }
      : null,
    scrape_jobs: {
      generated_at: snapshot.generated_at_utc,
      recent_total: recentJobs.length,
      recent_completed: recentJobs.filter((job) => job.status === "completed").length,
      recent_failed: recentJobs.filter((job) => job.status === "failed").length,
      needs_repair: Number(snapshot.counts?.needs_repair || 0),
      running: Number(snapshot.counts?.running || 0),
      verification_enabled: completedSchedules.reduce(
        (sum, job) => sum + Number(job.result_summary?.verification_enabled_tasks || 0),
        0
      ),
      verification_failed: completedSchedules.reduce(
        (sum, job) => sum + Number(job.result_summary?.verification_failed_tasks || 0),
        0
      ),
      weekly_refresh: weekly
        ? {
            label: weekly.label || "All active sources weekly refresh",
            completed_at: weekly.completed_at_utc || "",
            sources: Number(weekly.source_count || 0),
            succeeded_tasks: Number(weekly.result_summary?.succeeded_tasks || 0),
            total_tasks: Number(weekly.result_summary?.total_tasks || weekly.task_count || 0),
          }
        : null,
    },
  };
}

/** Parse a collected run directory name like 2026-06-10T01-21-43-594Z into ISO time. */
export function parseRunDirTimestamp(name: string): string | null {
  const match = name.match(
    /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})(?:-(\d{3}))?Z?$/
  );
  if (!match) return null;
  const iso = `${match[1]}T${match[2]}:${match[3]}:${match[4]}.${match[5] || "000"}Z`;
  return Number.isNaN(Date.parse(iso)) ? null : iso;
}

interface LatestCollectedRun {
  run_id: string;
  completed_at_utc: string;
  articles: number;
}

/** Newest collected run dir for a source + its article line count. */
async function loadLatestCollectedRun(slug: string): Promise<LatestCollectedRun | null> {
  const runsDir = path.join(DATA_ROOT, "collected", slug, "runs");
  try {
    const runDirs = await fs.readdir(runsDir);
    const dated = runDirs
      .map((name) => ({ name, iso: parseRunDirTimestamp(name) }))
      .filter((entry): entry is { name: string; iso: string } => Boolean(entry.iso))
      .sort((a, b) => a.iso.localeCompare(b.iso));
    if (dated.length === 0) return null;
    const newest = dated[dated.length - 1];
    let articles = 0;
    try {
      const content = await fs.readFile(
        path.join(runsDir, newest.name, "articles.jsonl"),
        "utf-8"
      );
      articles = content.trim().split("\n").filter(Boolean).length;
    } catch {
      // Append-mode runs that found nothing new have no articles.jsonl.
    }
    return { run_id: newest.name, completed_at_utc: newest.iso, articles };
  } catch {
    return null;
  }
}

/** Map of slug -> newest collected run across all source dirs. */
async function loadLatestCollectedRunMap(): Promise<Map<string, LatestCollectedRun>> {
  const map = new Map<string, LatestCollectedRun>();
  try {
    const slugs = await fs.readdir(path.join(DATA_ROOT, "collected"));
    const entries = await Promise.all(
      slugs.map(async (slug) => ({ slug, run: await loadLatestCollectedRun(slug) }))
    );
    for (const entry of entries) {
      if (entry.run) map.set(entry.slug, entry.run);
    }
  } catch {
    // No collected dir in this environment.
  }
  return map;
}

// ── Count products in collected-products dir ──
async function countCollectedProducts(slug: string): Promise<number> {
  const productsDir = path.join(DATA_ROOT, "collected-products", slug, "runs");
  try {
    const runDirs = await fs.readdir(productsDir);
    let total = 0;
    for (const run of runDirs) {
      try {
        const content = await fs.readFile(
          path.join(productsDir, run, "products.jsonl"),
          "utf-8"
        );
        total += content.trim().split("\n").filter(Boolean).length;
      } catch { /* no products file */ }
    }
    return total;
  } catch {
    return 0;
  }
}

// ── Aggregated sources list ──
export async function getAggregatedSources(): Promise<{
  sources: AggregatedSource[];
  stats: RunSummaryStats;
}> {
  if (aggregatedSourcesCache && aggregatedSourcesCache.expires_at > Date.now()) {
    return aggregatedSourcesCache.value;
  }

  const [
    registry,
    audit,
    sweepSnapshot,
    prioritySnapshot,
    collectionRuns,
    validationRuns,
    probeRuns,
    productBatchRuns,
    priorityMetadataMap,
    scrapeJobSummary,
    latestCollectedRunMap,
  ] =
    await Promise.all([
      loadRegistry(),
      loadLatestAudit(),
      loadSweepStatusSnapshot(),
      loadPriorityStatusSnapshot(),
      loadCollectionRuns(),
      loadValidationRuns(),
      loadProbeRuns(),
      loadProductBatchRuns(),
      loadPriorityMetadataMap(),
      loadScrapeJobSummary(),
      loadLatestCollectedRunMap(),
    ]);
  const [sourceTargetMetadataMap, sourceUsageMetadataMap] = await Promise.all([
    loadSourceTargetMetadataMap(),
    loadSourceUsageMetadataMap(registry, priorityMetadataMap),
  ]);

  // Build audit lookup by source_name
  const auditMap = new Map<string, AuditRecord>();
  for (const a of audit) {
    auditMap.set(normalizeSourceName(a.source_name), a);
  }

  const sweepMap = new Map<string, SweepStatusRow>();
  for (const row of sweepSnapshot?.rows || []) {
    sweepMap.set(normalizeSourceName(row.source_name), row);
  }

  // Find latest validation statuses per source
  const validationMap = new Map<string, ValidationSourceReport>();
  const validationRunMap = new Map<string, string>();
  for (const run of validationRuns) {
    for (const report of run.source_reports) {
      const key = normalizeSourceName(report.source_name);
      validationMap.set(key, report);
      validationRunMap.set(key, run.aggregate.run_id);
    }
  }

  // Find latest collection result per source
  const collectionMap = new Map<string, { result: CollectionRunResult; run_id: string }>();
  for (const run of collectionRuns) {
    for (const result of run.results) {
      collectionMap.set(normalizeSourceName(result.source_name), {
        result,
        run_id: run.summary.run_id,
      });
    }
  }

  // Find latest probe result per source
  const probeMap = new Map<string, { result: ProbeResult; run_id: string }>();
  for (const run of probeRuns) {
    for (const result of run.results) {
      probeMap.set(normalizeSourceName(result.source_name), {
        result,
        run_id: run.summary.run_id,
      });
    }
  }

  const productBatchMap = new Map<string, { products: number; run_id: string }>();
  for (const run of productBatchRuns) {
    for (const result of run.results) {
      productBatchMap.set(normalizeSourceName(result.source_name), {
        products: Number(result.successful_products || 0),
        run_id: run.aggregate.run_id,
      });
    }
  }

  // Build sources
  const sources: AggregatedSource[] = registry.map((reg) => {
    const sourceKey = normalizeSourceName(reg.source_name);
    const slug = toSlug(reg.source_name);
    const auditRec = auditMap.get(sourceKey);
    const sweepRow = sweepMap.get(sourceKey);
    const validation = validationMap.get(sourceKey);
    const collection = collectionMap.get(sourceKey);
    const probe = probeMap.get(sourceKey);
    const latestProductBatch = productBatchMap.get(sourceKey);
    const priority = priorityMetadataMap.get(sourceKey);
    const targetMetadata = sourceTargetMetadataMap.get(sourceKey) || {
      configured_target_ids: [],
      configured_fetch_modes: [],
    };
    const usageMetadata = sourceUsageMetadataMap.get(sourceKey) || {
      source_usage_policy_count: 0,
      source_usage_max_weight: 0,
      source_usage_required_sections: [],
      source_usage_excluded_sections: [],
    };
    const mergedPriority: PriorityMetadata = priority || {
      is_priority_source: false,
      priority_level: "",
      priority_tracks: [],
      priority_playwright_required: false,
      priority_article_status: "unknown",
      priority_recent_articles_12m: 0,
      priority_probe_status: "not_priority",
      priority_quarantined: "unknown",
      priority_last_run_id: "",
      priority_notes: [],
      priority_canonical_targets: [],
    };
    const healthStatus =
      sweepRow?.health_status ||
      (sweepRow?.coverage_assessment === "high_confidence_full_12m" ||
      sweepRow?.coverage_assessment === "high_confidence_no_recent_12m"
        ? "healthy"
        : sweepRow?.coverage_assessment === "blocked"
          ? "blocked"
          : sweepRow?.coverage_assessment === "not_article_source"
            ? "alt_mode_only"
            : "needs_review");
    const repairStrategy = sweepRow?.repair_strategy || sweepRow?.next_action || "";
    const latestCollectedRun = latestCollectedRunMap.get(slug) || null;
    const latestRunIsNewer = Boolean(
      latestCollectedRun &&
        latestCollectedRun.completed_at_utc >
          (sweepRow?.last_run_completed_at_utc || "")
    );

    return {
      slug,
      source_name: reg.source_name,
      in_home: reg.in_home_sources,
      in_beauty: reg.in_beauty_sources,
      home_groups: reg.home_groups,
      beauty_groups: reg.beauty_groups,
      requires_login: reg.requires_login,
      canonical_url: reg.canonical_url,
      collection_tier: sweepRow?.collection_tier || auditRec?.collection_tier || "unknown",
      rationale: auditRec?.rationale || "",
      http_status: auditRec?.http_status || 0,
      total_articles_collected: Number(sweepRow?.recent_articles_12m || 0),
      total_products_collected: Number(latestProductBatch?.products || 0),
      recent_articles_12m: Number(sweepRow?.recent_articles_12m || 0),
      coverage_assessment: sweepRow?.coverage_assessment || "unknown",
      source_mode: sweepRow?.source_mode || "unknown",
      next_action: sweepRow?.next_action || "",
      // The daily snapshot carries last_run_* forward from the retired tier
      // pipeline; prefer the source's actual newest collected run when newer.
      last_run_completed_at_utc: latestRunIsNewer
        ? latestCollectedRun!.completed_at_utc
        : sweepRow?.last_run_completed_at_utc || "",
      last_run_successful_articles: latestRunIsNewer
        ? latestCollectedRun!.articles
        : Number(sweepRow?.last_run_successful_articles || 0),
      // Candidate counts aren't tracked per scheduled run; mirror the article
      // count so "kept/candidates" stays truthful rather than mixing eras.
      last_run_candidate_urls_found: latestRunIsNewer
        ? latestCollectedRun!.articles
        : Number(sweepRow?.last_run_candidate_urls_found || 0),
      validation_status: validation?.status || "none",
      last_collection_run: latestRunIsNewer
        ? latestCollectedRun!.run_id
        : sweepRow?.last_run_id || collection?.run_id || "",
      last_probe_run: sweepRow?.probe_run_id || probe?.run_id || "",
      last_validation_run: validationRunMap.get(sourceKey) || "",
      ...mergedPriority,
      ...targetMetadata,
      ...usageMetadata,
      health_status: healthStatus,
      repair_strategy: repairStrategy,
    };
  });

  // Build stats: scheduled scrape jobs are the live pipeline; tier runs are legacy.
  const scrapeJobStats = deriveScrapeJobStats(scrapeJobSummary);
  const latestCollection = collectionRuns.length > 0 ? collectionRuns[collectionRuns.length - 1] : null;
  const latestProbe = probeRuns.length > 0 ? probeRuns[probeRuns.length - 1] : null;
  const latestValidation = validationRuns.length > 0 ? validationRuns[validationRuns.length - 1] : null;
  const latestProductBatch = productBatchRuns.length > 0 ? productBatchRuns[productBatchRuns.length - 1] : null;

  const stats: RunSummaryStats = {
    last_status_tracker: sweepSnapshot
      ? {
          generated_at: sweepSnapshot.generated_at_utc,
          sources: Number(sweepSnapshot.summary?.sources_total || sweepSnapshot.rows.length || 0),
          high_confidence_full_12m: Number(
            sweepSnapshot.summary?.high_confidence_full_12m || 0
          ),
          high_confidence_no_recent_12m: Number(
            sweepSnapshot.summary?.high_confidence_no_recent_12m || 0
          ),
          partial_confidence: Number(sweepSnapshot.summary?.partial_confidence || 0),
          not_article_source: Number(sweepSnapshot.summary?.not_article_source || 0),
          blocked: Number(sweepSnapshot.summary?.blocked || 0),
          // Newer tracker buckets aren't in the summary block; count rows.
          insufficient_evidence: sweepSnapshot.rows.filter(
            (row) => row.coverage_assessment === "insufficient_evidence"
          ).length,
          zero_yield: sweepSnapshot.rows.filter(
            (row) => row.coverage_assessment === "zero_yield"
          ).length,
        }
      : null,
    priority_status_tracker: prioritySnapshot
      ? {
          generated_at: prioritySnapshot.generated_at_utc,
          priority_sources_total: Number(
            prioritySnapshot.summary?.priority_sources_total || prioritySnapshot.rows.length || 0
          ),
          with_recent_articles_12m: Number(
            prioritySnapshot.summary?.with_recent_articles_12m || 0
          ),
          article_collected: Number(prioritySnapshot.summary?.article_collected || 0),
          article_covered_existing: Number(
            prioritySnapshot.summary?.article_covered_existing || 0
          ),
          article_zero_yield: Number(prioritySnapshot.summary?.article_zero_yield || 0),
          article_failed: Number(prioritySnapshot.summary?.article_failed || 0),
        }
      : null,
    last_collection: scrapeJobStats.last_collection
      ? scrapeJobStats.last_collection
      : latestCollection
        ? {
            // Fallback to the retired tier pipeline only when the scheduled
            // job summary is missing in this environment.
            run_id: latestCollection.summary.run_id,
            label: "Tier collection (manual)",
            completed_at: latestCollection.summary.completed_at_utc,
            sources: latestCollection.summary.source_count,
            total_tasks: latestCollection.summary.source_count,
            succeeded_tasks: latestCollection.summary.total_successful_articles > 0
              ? latestCollection.summary.source_count
              : 0,
            failed_tasks: 0,
          }
        : null,
    scrape_jobs: scrapeJobStats.scrape_jobs,
    last_probe: latestProbe
      ? {
          run_id: latestProbe.summary.run_id,
          completed_at: latestProbe.summary.completed_at_utc,
          sources: latestProbe.summary.sources_total,
          with_candidates: latestProbe.summary.with_candidate_urls,
        }
      : null,
    last_validation: latestValidation
      ? {
          run_id: latestValidation.aggregate.run_id,
          validated_at: latestValidation.aggregate.validated_at_utc,
          pass: latestValidation.aggregate.pass,
          warn: latestValidation.aggregate.warn,
          fail: latestValidation.aggregate.fail,
        }
      : null,
    last_product_batch: latestProductBatch
      ? {
          run_id: latestProductBatch.aggregate.run_id,
          created_at: latestProductBatch.aggregate.created_at_utc,
          sources: latestProductBatch.aggregate.sources_total,
          products: latestProductBatch.aggregate.total_products_collected,
        }
      : null,
  };

  const value = { sources, stats };
  aggregatedSourcesCache = {
    value,
    expires_at: Date.now() + AGGREGATED_CACHE_TTL_MS,
  };
  return value;
}

// ── Source detail ──
export async function getSourceDetail(
  slug: string,
  options?: { articleLimit?: number }
): Promise<SourceDetail | null> {
  const articleLimit = Math.max(1, Math.min(options?.articleLimit ?? 24, 200));
  const registry = await loadRegistry();
  const reg = registry.find((r) => toSlug(r.source_name) === slug);
  if (!reg) return null;

  const [
    audit,
    sweepSnapshot,
    collectionRuns,
    validationRuns,
    probeRuns,
    commerceRuns,
    productBatchRuns,
    priorityMetadataMap,
  ] =
    await Promise.all([
      loadLatestAudit(),
      loadSweepStatusSnapshot(),
      loadCollectionRuns(),
      loadValidationRuns(),
      loadProbeRuns(),
      loadCommerceRuns(),
      loadProductBatchRuns(),
      loadPriorityMetadataMap(),
    ]);
  const [sourceTargetMetadataMap, sourceUsageMetadataMap] = await Promise.all([
    loadSourceTargetMetadataMap(),
    loadSourceUsageMetadataMap([reg], priorityMetadataMap),
  ]);

  const sourceName = reg.source_name;
  const sourceKey = normalizeSourceName(sourceName);
  const detailLatestRun = await loadLatestCollectedRun(slug);
  const auditRec = audit.find((a) => a.source_name === sourceName) || null;
  const sweepRow =
    sweepSnapshot?.rows.find(
      (row) => normalizeSourceName(row.source_name) === sourceKey
    ) || null;
  const detailLatestRunIsNewer = Boolean(
    detailLatestRun &&
      detailLatestRun.completed_at_utc > (sweepRow?.last_run_completed_at_utc || "")
  );

  // Collect all run results for this source
  const collectionHistory: CollectionRunResult[] = [];
  let lastCollectionRun = "";
  for (const run of collectionRuns) {
    const result = run.results.find(
      (r) => normalizeSourceName(r.source_name) === sourceKey
    );
    if (result) {
      collectionHistory.push(result);
      lastCollectionRun = run.summary.run_id;
    }
  }

  const validationReports: ValidationSourceReport[] = [];
  let lastValidationRun = "";
  for (const run of validationRuns) {
    const report = run.source_reports.find(
      (r) => normalizeSourceName(r.source_name) === sourceKey
    );
    if (report) {
      validationReports.push(report);
      lastValidationRun = run.aggregate.run_id;
    }
  }

  const probeResults: ProbeResult[] = [];
  let lastProbeRun = "";
  for (const run of probeRuns) {
    const result = run.results.find(
      (r) => normalizeSourceName(r.source_name) === sourceKey
    );
    if (result) {
      probeResults.push(result);
      lastProbeRun = run.summary.run_id;
    }
  }

  const commerceResults: CommerceResult[] = [];
  for (const run of commerceRuns) {
    const result = run.results.find(
      (r) => normalizeSourceName(r.source_name) === sourceKey
    );
    if (result) commerceResults.push(result);
  }

  const productBatchResults: ProductBatchResult[] = [];
  for (const run of productBatchRuns) {
    const result = run.results.find(
      (r) => normalizeSourceName(r.source_name) === sourceKey
    );
    if (result) productBatchResults.push(result);
  }

  const [articleSnippets, productSnippets, totalArticles, totalProducts] = await Promise.all([
    loadArticleSnippets(slug, articleLimit),
    loadProductSnippets(slug),
    countCollectedArticles(slug),
    countCollectedProducts(slug),
  ]);

  const latestValidation = validationReports[validationReports.length - 1];
  const fallbackRecentArticles = Number(sweepRow?.recent_articles_12m || 0);
  const effectiveTotalArticles = Math.max(totalArticles, fallbackRecentArticles);
  const effectiveLastCollectionRun = detailLatestRunIsNewer
    ? detailLatestRun!.run_id
    : lastCollectionRun || sweepRow?.last_run_id || "";
  const effectiveLastProbeRun = lastProbeRun || sweepRow?.probe_run_id || "";
  const priority = priorityMetadataMap.get(normalizeSourceName(sourceName));
  const targetMetadata = sourceTargetMetadataMap.get(sourceKey) || {
    configured_target_ids: [],
    configured_fetch_modes: [],
  };
  const usageMetadata = sourceUsageMetadataMap.get(sourceKey) || {
    source_usage_policy_count: 0,
    source_usage_max_weight: 0,
    source_usage_required_sections: [],
    source_usage_excluded_sections: [],
  };
  const mergedPriority: PriorityMetadata = priority || {
    is_priority_source: false,
    priority_level: "",
    priority_tracks: [],
    priority_playwright_required: false,
    priority_article_status: "unknown",
    priority_recent_articles_12m: 0,
    priority_probe_status: "not_priority",
    priority_quarantined: "unknown",
    priority_last_run_id: "",
    priority_notes: [],
    priority_canonical_targets: [],
  };
  const healthStatus =
    sweepRow?.health_status ||
    (sweepRow?.coverage_assessment === "high_confidence_full_12m" ||
    sweepRow?.coverage_assessment === "high_confidence_no_recent_12m"
      ? "healthy"
      : sweepRow?.coverage_assessment === "blocked"
        ? "blocked"
        : sweepRow?.coverage_assessment === "not_article_source"
          ? "alt_mode_only"
          : "needs_review");
  const repairStrategy = sweepRow?.repair_strategy || sweepRow?.next_action || "";

  return {
    slug,
    source_name: sourceName,
    in_home: reg.in_home_sources,
    in_beauty: reg.in_beauty_sources,
    home_groups: reg.home_groups,
    beauty_groups: reg.beauty_groups,
    requires_login: reg.requires_login,
    canonical_url: reg.canonical_url,
    collection_tier: auditRec?.collection_tier || "unknown",
    rationale: auditRec?.rationale || "",
    http_status: auditRec?.http_status || 0,
    total_articles_collected: effectiveTotalArticles,
    total_products_collected: totalProducts,
    recent_articles_12m: fallbackRecentArticles,
    coverage_assessment: sweepRow?.coverage_assessment || "unknown",
    source_mode: sweepRow?.source_mode || "unknown",
    next_action: sweepRow?.next_action || "",
    last_run_completed_at_utc: detailLatestRunIsNewer
      ? detailLatestRun!.completed_at_utc
      : sweepRow?.last_run_completed_at_utc || "",
    last_run_successful_articles: detailLatestRunIsNewer
      ? detailLatestRun!.articles
      : Number(sweepRow?.last_run_successful_articles || 0),
    last_run_candidate_urls_found: detailLatestRunIsNewer
      ? detailLatestRun!.articles
      : Number(sweepRow?.last_run_candidate_urls_found || 0),
    validation_status: latestValidation?.status || "none",
    last_collection_run: effectiveLastCollectionRun,
    last_probe_run: effectiveLastProbeRun,
    last_validation_run: lastValidationRun,
    ...mergedPriority,
    ...targetMetadata,
    ...usageMetadata,
    health_status: healthStatus,
    repair_strategy: repairStrategy,
    audit: auditRec,
    collection_history: collectionHistory,
    validation_reports: validationReports,
    probe_results: probeResults,
    commerce_results: commerceResults,
    product_batch_results: productBatchResults,
    article_snippets: articleSnippets,
    product_snippets: productSnippets,
  };
}
