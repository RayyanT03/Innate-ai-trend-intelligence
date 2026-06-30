import "server-only";

import {
  getActiveVersion,
  getCardPool,
  getCardPoolSignature,
  getDeepDiveData,
  getSectionActiveVersion,
  getSectionData,
  SEED_MAP,
} from "@/lib/data";
import { applyUserOverlaysToSections } from "@/lib/hub-state/overlays";
import { BEAUTY_AGENT_SDK_SECTION_IDS } from "@/lib/beauty-agent-sdk-categories";
import { HOME_AGENT_SDK_SECTION_IDS } from "@/lib/home-agent-sdk-categories";
import type {
  CardPool,
  HomeData,
  HomeTrend,
  HomeTrendSection,
} from "@/types/home";
import type {
  HubSearchCategory,
  HubSearchResponse,
  HubSearchResult,
  HubSearchScope,
} from "@/types/hub-search";

type SearchFieldName =
  | "title"
  | "description"
  | "source"
  | "section"
  | "hubContext"
  | "deepDive";

export interface SearchField {
  name: SearchFieldName;
  label: string;
  weight: number;
  text: string;
}

export interface HubSearchDocument {
  category: HubSearchCategory;
  categoryLabel: string;
  sectionId: string;
  sectionTitle: string;
  sectionSubtitle?: string;
  variant: HomeTrendSection["variant"];
  themeTag?: "Sustained" | "Emerging";
  href: string;
  trend: HomeTrend;
  fields: SearchField[];
  order: number;
}

interface PreparedQuery {
  raw: string;
  normalized: string;
  terms: string[];
  inferredScope?: HubSearchCategory;
}

interface ScoredDocument {
  document: HubSearchDocument;
  score: number;
  matchedFields: string[];
  matchedTerms: Set<string>;
  phraseMatched: boolean;
  bestField?: SearchField;
}

interface SearchIndex {
  signature: string;
  documents: HubSearchDocument[];
  expiresAt: number;
}

export interface HubSearchOptions {
  query: string;
  scope?: HubSearchScope | string | null;
  limit?: number;
  userId?: string | null;
}

const THEME_SECTION_IDS = new Set(["sustained-themes", "emerging-themes"]);
const HOME_RENDERED_SECTION_IDS = new Set<string>([
  ...THEME_SECTION_IDS,
  ...HOME_AGENT_SDK_SECTION_IDS,
]);
const BEAUTY_RENDERED_SECTION_IDS = new Set<string>([
  ...THEME_SECTION_IDS,
  ...BEAUTY_AGENT_SDK_SECTION_IDS,
]);
const SEARCH_CACHE_TTL_MS = 5 * 60_000;
const DEFAULT_LIMIT = 60;
const MAX_QUERY_LENGTH = 120;
const DEEP_DIVE_FIELD_WEIGHT = 10;
const BROAD_RESULT_COUNT_THRESHOLD = 24;
const BROAD_RESULT_RELATIVE_SCORE_CUTOFF = 0.35;
const HOME_SEARCH_SECTION_IDS = [
  "sustained-themes",
  "emerging-themes",
  ...HOME_AGENT_SDK_SECTION_IDS,
] as const;
const BEAUTY_SEARCH_SECTION_IDS = [
  "sustained-themes",
  "emerging-themes",
  ...BEAUTY_AGENT_SDK_SECTION_IDS,
] as const;

// "home" and "beauty" are intentionally NOT stopwords — exact single-word
// hub-name queries browse that hub, and multi-word hub-name queries use the
// hub token as a scope hint instead of scoring every card for the hub label.
const STOPWORDS = new Set([
  "and",
  "are",
  "brand",
  "brands",
  "card",
  "cards",
  "for",
  "from",
  "hub",
  "into",
  "source",
  "sources",
  "that",
  "the",
  "this",
  "trend",
  "trends",
  "with",
]);

const HUB_NAME_QUERIES: Record<string, HubSearchCategory> = {
  home: "home",
  beauty: "beauty",
};

const SHORT_QUERY_TERMS = new Set(["ai", "ar", "uv", "vr", "spf"]);

const EXCLUDED_TEXT_KEYS = [
  "url",
  "href",
  "image",
  "icon",
  "metadata",
  "timestamp",
  "generated",
  "class",
  "css",
  "variant",
  "color",
  "hex",
  "provider",
  "version",
  "slug",
  "hash",
  "status",
  "width",
  "height",
] as const;

let cachedIndex: SearchIndex | null = null;

export function normalizeHubSearchScope(
  value: string | null | undefined
): HubSearchScope {
  return value === "home" || value === "beauty" ? value : "all";
}

export function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function uniq<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function compactText(values: Array<string | undefined | null>): string {
  return values
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter(Boolean)
    .join(" ");
}

function prepareQuery(query: string): PreparedQuery {
  const raw = query.replace(/\s+/g, " ").trim().slice(0, MAX_QUERY_LENGTH);
  const normalized = normalizeSearchText(raw);
  const terms = uniq(
    normalized
      .split(" ")
      .map((term) => term.trim())
      .filter((term) => {
        if (!term) return false;
        if (/^\d+$/.test(term)) return term.length >= 4;
        if (SHORT_QUERY_TERMS.has(term)) return true;
        return term.length >= 3 && !STOPWORDS.has(term);
      })
  );

  return { raw, normalized, terms };
}

function applyHubScopeHint(query: PreparedQuery): PreparedQuery {
  if (query.terms.length <= 1) {
    return query;
  }

  const hubTerms = uniq(
    query.terms.filter((term) => HUB_NAME_QUERIES[term])
  );
  if (hubTerms.length !== 1) {
    return query;
  }

  const inferredScope = HUB_NAME_QUERIES[hubTerms[0]];
  const terms = query.terms.filter((term) => term !== hubTerms[0]);
  if (terms.length === 0) {
    return query;
  }

  return {
    raw: query.raw,
    normalized: terms.join(" "),
    terms,
    inferredScope,
  };
}

function sectionIdsForCategory(category: HubSearchCategory): Set<string> {
  return category === "home" ? HOME_RENDERED_SECTION_IDS : BEAUTY_RENDERED_SECTION_IDS;
}

function orderedSectionIdsForCategory(category: HubSearchCategory): readonly string[] {
  return category === "home" ? HOME_SEARCH_SECTION_IDS : BEAUTY_SEARCH_SECTION_IDS;
}

function dashboardCategoryForSearch(
  category: HubSearchCategory
): "home-overview" | "beauty-overview" {
  return category === "home" ? "home-overview" : "beauty-overview";
}

function filterRenderedSections(
  category: HubSearchCategory,
  sections: HomeData
): HomeTrendSection[] {
  const allowed = sectionIdsForCategory(category);
  return sections.filter((section) => allowed.has(section.id));
}

function themeTagForSection(
  sectionId: string
): HubSearchResult["themeTag"] | undefined {
  if (sectionId === "sustained-themes") return "Sustained";
  if (sectionId === "emerging-themes") return "Emerging";
  return undefined;
}

function shouldExcludeKey(key: string): boolean {
  const normalized = key.toLowerCase();
  return EXCLUDED_TEXT_KEYS.some((part) => normalized.includes(part));
}

export function collectSearchableStrings(value: unknown): string[] {
  const out: string[] = [];

  function walk(item: unknown, key = ""): void {
    if (item == null || shouldExcludeKey(key)) {
      return;
    }
    if (typeof item === "string") {
      const trimmed = item.replace(/\s+/g, " ").trim();
      if (trimmed.length >= 3 && !/^https?:\/\//i.test(trimmed)) {
        out.push(trimmed);
      }
      return;
    }
    if (typeof item === "number" || typeof item === "boolean") {
      return;
    }
    if (Array.isArray(item)) {
      for (const child of item) {
        walk(child, key);
      }
      return;
    }
    if (typeof item === "object") {
      for (const [childKey, childValue] of Object.entries(
        item as Record<string, unknown>
      )) {
        walk(childValue, childKey);
      }
    }
  }

  walk(value);
  return uniq(out);
}

function hubContextText(trend: HomeTrend): string {
  const proofText = (trend.proofSummary || [])
    .map((proof) => compactText([proof.type, proof.claim, proof.source]))
    .join(" ");
  const retailerText = (trend.retailerLens || [])
    .map((item) => compactText([item.retailer, item.angle]))
    .join(" ");

  return compactText([
    trend.badge,
    trend.quote,
    trend.status,
    trend.whyItMatters,
    retailerText,
    trend.horizon,
    trend.confidence,
    proofText,
    trend.notesForDeepDive,
  ]);
}

async function loadDeepDivePayload(
  category: HubSearchCategory,
  slug: string
): Promise<unknown | null> {
  try {
    const result = await getDeepDiveData<unknown>(
      category,
      slug,
      SEED_MAP[category]?.[slug]
    );
    return result?.data ?? null;
  } catch (error) {
    console.warn(
      `[hub-search] Skipping malformed deep-dive payload for ${category}/${slug}:`,
      error instanceof Error ? error.message : error
    );
    return null;
  }
}

/**
 * INVARIANT: search MUST only index promoted cards (status === "promoted").
 *
 * We intentionally keep this filter local to the read/search path instead of
 * importing generation/runtime helpers. The fallback `getSectionData` branch
 * returns pre-rendered section snapshots that were themselves built through the
 * same promoted-only filter.
 *
 * Do NOT bypass this filter. Any new code path that pulls cards into the
 * search index must go through this equivalent promoted-only filter, otherwise
 * unaccepted/pending/queued/hidden cards will leak into search results.
 */
async function loadSearchSection(
  sectionId: string,
  dashboardCategory: "home-overview" | "beauty-overview"
): Promise<HomeTrendSection | null> {
  const pool = await getCardPool(sectionId, dashboardCategory);
  if (pool) {
    return buildSearchSectionFromPool(pool);
  }

  const cached = await getSectionData<HomeTrendSection>(
    sectionId,
    dashboardCategory
  );
  return cached?.data || null;
}

function buildSearchSectionFromPool(pool: CardPool): HomeTrendSection {
  const promoted = pool.cards
    .filter((card) => card.status === "promoted")
    .sort(
      (a, b) => new Date(a.addedAt).getTime() - new Date(b.addedAt).getTime()
    );

  return {
    id: pool.sectionMeta.id,
    title: pool.sectionMeta.title,
    subtitle: pool.sectionMeta.subtitle,
    variant: pool.sectionMeta.variant,
    trends: promoted,
  };
}

async function loadSearchSections(
  category: HubSearchCategory,
  userId?: string | null
): Promise<HomeData> {
  const dashboardCategory = dashboardCategoryForSearch(category);
  const sections = (
    await Promise.all(
      orderedSectionIdsForCategory(category).map((sectionId) =>
        loadSearchSection(sectionId, dashboardCategory)
      )
    )
  ).filter((section): section is HomeTrendSection => Boolean(section));

  if (sections.length > 0) {
    return applyUserOverlaysToSections(userId, category, sections);
  }

  // Do not import the full hub render path here. It pulls image/evidence
  // normalization into the search API and can make keyword search dependent on
  // a warm SQLite evidence cache. Seed fallback keeps bootstrap environments
  // searchable without touching generation/image code.
  const seedData =
    category === "home"
      ? await import("@/data/seed/home-trends.json").then((mod) => mod.default)
      : await import("@/data/seed/beauty-trends.json").then((mod) => mod.default);
  return filterRenderedSections(category, seedData as HomeData);
}

async function buildSectionSignature(
  category: HubSearchCategory
): Promise<string> {
  const dashboardCategory = dashboardCategoryForSearch(category);
  const entries = await Promise.all(
    orderedSectionIdsForCategory(category).map(async (sectionId) => {
      const [activeVersion, poolSignature] = await Promise.all([
        getSectionActiveVersion(sectionId, dashboardCategory),
        getCardPoolSignature(sectionId, dashboardCategory),
      ]);
      return `${category}:${sectionId}:${activeVersion}:${poolSignature}`;
    })
  );
  return entries.join("|");
}

async function buildDocumentsForCategory(
  category: HubSearchCategory,
  sections: HomeData,
  startingOrder: number
): Promise<HubSearchDocument[]> {
  const renderedSections = filterRenderedSections(category, sections);
  const entries = renderedSections.flatMap((section) =>
    section.trends.map((trend) => ({ section, trend }))
  );
  const deepDivePayloads = await Promise.all(
    entries.map(({ trend }) => loadDeepDivePayload(category, trend.slug))
  );

  return entries.map(({ section, trend }, index) => {
      const deepDivePayload = deepDivePayloads[index];
      const deepDiveText = collectSearchableStrings(deepDivePayload).join(" ");
      const sourceText = compactText([trend.source]);
      const fields = ([
        {
          name: "title",
          label: "Title",
          weight: 90,
          text: trend.title,
        },
        {
          name: "description",
          label: "Description",
          weight: 48,
          text: trend.description,
        },
        {
          name: "source",
          label: "Source",
          weight: 42,
          text: sourceText,
        },
        {
          name: "section",
          label: "Section",
          weight: 28,
          text: compactText([section.title, section.subtitle, themeTagForSection(section.id)]),
        },
        {
          name: "hubContext",
          label: "Hub context",
          weight: 30,
          text: hubContextText(trend),
        },
        {
          name: "deepDive",
          label: "Deep dive",
          weight: DEEP_DIVE_FIELD_WEIGHT,
          text: deepDiveText,
        },
      ] satisfies SearchField[]).filter((field) => field.text.trim().length > 0);

      return {
        category,
        categoryLabel: category === "home" ? "Home" : "Beauty",
        sectionId: section.id,
        sectionTitle: section.title,
        sectionSubtitle: section.subtitle,
        variant: section.variant,
        themeTag: themeTagForSection(section.id),
        href: `/deep-dive/${category}/${trend.slug}`,
        trend,
        fields,
        order: startingOrder + index,
      };
    });
}

async function buildDeepDiveSignature(
  category: HubSearchCategory,
  sections: HomeData
): Promise<string> {
  const slugs = uniq(
    filterRenderedSections(category, sections)
      .flatMap((section) => section.trends.map((trend) => trend.slug))
      .filter(Boolean)
  ).sort();

  const versions = await Promise.all(
    slugs.map(async (slug) => {
      try {
        return `${category}:${slug}:${await getActiveVersion(category, slug)}`;
      } catch {
        return `${category}:${slug}:unknown`;
      }
    })
  );
  return versions.join("|");
}

async function buildSearchIndex(): Promise<SearchIndex> {
  if (cachedIndex && Date.now() < cachedIndex.expiresAt) {
    return cachedIndex;
  }

  const [homeSectionSignature, beautySectionSignature, homeSections, beautySections] = await Promise.all([
    buildSectionSignature("home"),
    buildSectionSignature("beauty"),
    loadSearchSections("home"),
    loadSearchSections("beauty"),
  ]);
  const [homeDeepDiveSignature, beautyDeepDiveSignature] = await Promise.all([
    buildDeepDiveSignature("home", homeSections),
    buildDeepDiveSignature("beauty", beautySections),
  ]);
  const signature = [
    homeSectionSignature,
    beautySectionSignature,
    homeDeepDiveSignature,
    beautyDeepDiveSignature,
  ].join("::");

  if (
    cachedIndex &&
    cachedIndex.signature === signature &&
    Date.now() < cachedIndex.expiresAt
  ) {
    return cachedIndex;
  }

  const homeDocuments = await buildDocumentsForCategory("home", homeSections, 0);
  const beautyDocuments = await buildDocumentsForCategory(
    "beauty",
    beautySections,
    homeDocuments.length
  );

  cachedIndex = {
    signature,
    documents: [...homeDocuments, ...beautyDocuments],
    expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
  };
  return cachedIndex;
}

async function buildPersonalSearchIndex(userId: string): Promise<SearchIndex> {
  const [homeSections, beautySections] = await Promise.all([
    loadSearchSections("home", userId),
    loadSearchSections("beauty", userId),
  ]);
  const homeDocuments = await buildDocumentsForCategory("home", homeSections, 0);
  const beautyDocuments = await buildDocumentsForCategory(
    "beauty",
    beautySections,
    homeDocuments.length
  );

  return {
    signature: `personal:${userId}`,
    documents: [...homeDocuments, ...beautyDocuments],
    expiresAt: Date.now(),
  };
}

function includesNormalizedTerm(text: string, term: string): boolean {
  return new RegExp(`(^|\\s)${escapeRegExp(term)}(\\s|$)`).test(text);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function scoreDocument(
  document: HubSearchDocument,
  query: PreparedQuery
): ScoredDocument | null {
  if (!query.normalized || query.terms.length === 0) {
    return null;
  }

  let score = 0;
  let bestField: SearchField | undefined;
  let bestFieldScore = 0;
  let phraseMatched = false;
  let strongFieldMatched = false;
  const matchedTerms = new Set<string>();
  const matchedLabels: string[] = [];

  for (const field of document.fields) {
    const normalizedField = normalizeSearchText(field.text);
    if (!normalizedField) continue;

    const fieldPhraseMatched =
      query.normalized.length >= 3 && normalizedField.includes(query.normalized);
    const fieldMatchedTerms = query.terms.filter((term) =>
      includesNormalizedTerm(normalizedField, term)
    );

    if (!fieldPhraseMatched && fieldMatchedTerms.length === 0) {
      continue;
    }

    let fieldScore = fieldMatchedTerms.length * field.weight;
    if (fieldMatchedTerms.length === query.terms.length) {
      fieldScore += field.weight * 1.5;
    }
    if (fieldPhraseMatched) {
      fieldScore += field.weight * (field.name === "title" ? 3.5 : 2);
      phraseMatched = true;
    }
    if (field.name === "title" || field.name === "source" || field.name === "section") {
      strongFieldMatched = true;
    }

    for (const term of fieldMatchedTerms) {
      matchedTerms.add(term);
    }
    matchedLabels.push(field.label);
    score += fieldScore;
    if (fieldScore > bestFieldScore) {
      bestFieldScore = fieldScore;
      bestField = field;
    }
  }

  if (score <= 0) {
    return null;
  }

  const hasAllTerms = matchedTerms.size === query.terms.length;
  if (query.terms.length > 1 && !hasAllTerms && !phraseMatched) {
    const meaningfulPartial =
      matchedTerms.size >= Math.min(2, query.terms.length) || strongFieldMatched;
    if (!meaningfulPartial || score < 60) {
      return null;
    }
  }

  if (query.terms.length === 1 && score < 30) {
    return null;
  }

  return {
    document,
    score,
    matchedFields: uniq(matchedLabels),
    matchedTerms,
    phraseMatched,
    bestField,
  };
}

function extractSnippet(text: string, query: PreparedQuery): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return "";
  }

  const lowered = cleaned.toLowerCase();
  const phraseIndex = query.raw ? lowered.indexOf(query.raw.toLowerCase()) : -1;
  const termIndex = query.terms
    .map((term) => lowered.indexOf(term))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0];
  const index = phraseIndex >= 0 ? phraseIndex : termIndex ?? 0;
  const start = Math.max(0, index - 70);
  const end = Math.min(cleaned.length, index + 170);
  const prefix = start > 0 ? "..." : "";
  const suffix = end < cleaned.length ? "..." : "";
  return `${prefix}${cleaned.slice(start, end).trim()}${suffix}`;
}

function toResult(scored: ScoredDocument): HubSearchResult {
  const { document } = scored;
  return {
    id: `${document.category}:${document.trend.slug}`,
    category: document.category,
    categoryLabel: document.categoryLabel,
    sectionId: document.sectionId,
    sectionTitle: document.sectionTitle,
    sectionSubtitle: document.sectionSubtitle,
    variant: document.variant,
    themeTag: document.themeTag,
    href: document.href,
    trend: document.trend,
    score: Math.round(scored.score),
    matchedFields: scored.matchedFields,
    snippet: extractSnippet(
      scored.bestField?.text || document.trend.description || document.trend.title,
      prepareQuery(scored.matchedTerms.size ? [...scored.matchedTerms].join(" ") : "")
    ),
    order: document.order,
  };
}

export function searchHubDocuments(
  documents: HubSearchDocument[],
  query: string,
  scope: HubSearchScope = "all",
  limit = DEFAULT_LIMIT
): HubSearchResponse {
  const prepared = prepareQuery(query);
  const scopedDocuments =
    scope === "all"
      ? documents
      : documents.filter((document) => document.category === scope);

  // Tier 1: exact hub-name query → "browse all" listing in document order.
  // Triggered when the entire query (after normalization) is a single token
  // matching a hub category. Honors the active scope so a "home" query while
  // scoped to beauty still respects the scope filter.
  const exactHubCategory = HUB_NAME_QUERIES[prepared.normalized];
  if (exactHubCategory && prepared.normalized.split(" ").length === 1) {
    const browseDocuments = scopedDocuments
      .filter((document) => document.category === exactHubCategory)
      .sort((a, b) => a.order - b.order);
    return {
      query: prepared.raw,
      scope,
      total: browseDocuments.length,
      results: browseDocuments.slice(0, limit).map((document) =>
        toResult({
          document,
          score: 0,
          matchedFields: ["Hub"],
          matchedTerms: new Set([prepared.normalized]),
          phraseMatched: false,
        })
      ),
      isExactHubBrowse: true,
    };
  }

  const scoringQuery = applyHubScopeHint(prepared);
  const searchableDocuments = scoringQuery.inferredScope
    ? scopedDocuments.filter(
        (document) => document.category === scoringQuery.inferredScope
      )
    : scopedDocuments;

  if (!scoringQuery.normalized || scoringQuery.terms.length === 0) {
    return {
      query: prepared.raw,
      scope,
      total: 0,
      results: [],
    };
  }

  const deduped = new Map<string, ScoredDocument>();
  for (const document of searchableDocuments) {
    const scored = scoreDocument(document, scoringQuery);
    if (!scored) continue;
    const key = `${document.category}:${document.trend.slug}`;
    const existing = deduped.get(key);
    if (
      !existing ||
      scored.score > existing.score ||
      (scored.score === existing.score && document.order < existing.document.order)
    ) {
      deduped.set(key, scored);
    }
  }

  let ranked = [...deduped.values()].sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    return a.document.order - b.document.order;
  });

  if (ranked.length > BROAD_RESULT_COUNT_THRESHOLD) {
    const cutoff = ranked[0].score * BROAD_RESULT_RELATIVE_SCORE_CUTOFF;
    ranked = ranked.filter((scored) => scored.score >= cutoff);
  }

  return {
    query: prepared.raw,
    scope,
    total: ranked.length,
    results: ranked.slice(0, limit).map((scored) => {
      const result = toResult(scored);
      result.snippet = extractSnippet(
        scored.bestField?.text || scored.document.trend.description,
        scoringQuery
      );
      return result;
    }),
  };
}

export async function searchHubs(
  options: HubSearchOptions
): Promise<HubSearchResponse> {
  const scope = normalizeHubSearchScope(options.scope || "all");
  const index = options.userId
    ? await buildPersonalSearchIndex(options.userId)
    : await buildSearchIndex();
  return searchHubDocuments(index.documents, options.query, scope, options.limit);
}

export function __buildHubSearchDocumentForTest(
  document: HubSearchDocument
): HubSearchDocument {
  return document;
}
