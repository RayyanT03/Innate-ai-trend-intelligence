import "server-only";

import { z } from "zod";
import type { HomeTrend } from "@/types/home";
import { BEAUTY_AGENT_SDK_SECTION_IDS } from "@/lib/beauty-agent-sdk-categories";
import { HOME_AGENT_SDK_SECTION_IDS } from "@/lib/home-agent-sdk-categories";
import { getTrendGenerationPolicy, type TrendGenerationPolicy } from "@/lib/trend-policies";
import {
  DEFAULT_STRUCTURED_GENERATION_MODEL,
  generateStructuredJSON,
} from "@/lib/openai";
import {
  extractRelevantSnippet,
  getArticlesByIds,
  getFilteredArticleMetadata,
  searchArticlesByTerms,
  type EvidenceArticleRecord,
} from "@/lib/trend-evidence";
import { normalizeSourceName } from "@/lib/sources";

export interface CategoryTrendSupportQuery {
  category: "home" | "beauty";
  sectionId: string;
  trendTitle: string;
  trendDescription: string;
  titleTerms: string[];
  descriptionTerms: string[];
  notesTerms: string[];
  proofTerms: string[];
  whyTerms: string[];
  coreTerms: string[];
  anchorTerms: string[];
  strictTerms: string[];
  broadTerms: string[];
}

export interface CategoryTrendSupportCandidate {
  article: EvidenceArticleRecord;
  matchedPolicyKeys: string[];
  matchedTerms: string[];
  matchedCoreTerms: string[];
  score: number;
  matchScore: number;
  sourcePriority: number;
}

export interface TrendSupportBackfillManifest {
  discoveredCitationUrls: string[];
  mergedCitationUrls: string[];
  recommendedSourceUrl?: string;
}

export interface CategoryTrendSupportResult {
  methodId: CategoryTrendSupportMethodId;
  query: CategoryTrendSupportQuery;
  provider: string;
  refiner: string;
  candidates: CategoryTrendSupportCandidate[];
  selectedArticles: EvidenceArticleRecord[];
  selectedUrls: string[];
  hubBackfill: TrendSupportBackfillManifest;
  llmConfig?: {
    model: string;
    maxTokens: number;
    temperature: number;
    apiMode: "chat";
  } | null;
  rawDebug?: Record<string, unknown>;
}

export type CategoryTrendSupportMethodId =
  | "fts_v1"
  | "bounded_llm_curated_shortlist_v1";

const GENERIC_HOME_SEARCH_TERMS = new Set([
  "about",
  "after",
  "again",
  "aged",
  "also",
  "appearance",
  "around",
  "airy",
  "celebrated",
  "because",
  "before",
  "behind",
  "being",
  "between",
  "beyond",
  "confirm",
  "confirms",
  "decisively",
  "defining",
  "directly",
  "deliberately",
  "earlier",
  "evolution",
  "expression",
  "expressions",
  "from",
  "home",
  "identifies",
  "increase",
  "into",
  "interior",
  "interiors",
  "design",
  "designers",
  "decor",
  "direction",
  "trend",
  "trends",
  "topics",
  "topic",
  "style",
  "living",
  "space",
  "spaces",
  "look",
  "looks",
  "literal",
  "literally",
  "material",
  "moment",
  "moves",
  "most",
  "most-searched",
  "object",
  "objects",
  "pale",
  "pairing",
  "pairings",
  "principle",
  "raw",
  "reflecting",
  "reports",
  "replace",
  "replacing",
  "room",
  "rooms",
  "searched",
  "searches",
  "search",
  "shift",
  "sophisticated",
  "standout",
  "stone",
  "surge",
  "successor",
  "technique",
  "collection",
  "collections",
  "source",
  "sources",
  "article",
  "articles",
  "signal",
  "signals",
  "brands",
  "their",
  "there",
  "these",
  "this",
  "those",
  "through",
  "toward",
  "under",
  "with",
  "without",
  "ukrainian",
  "yoy",
]);

const LOW_SIGNAL_SUPPORT_TERMS = new Set([
  "aged",
  "airy",
  "away",
  "black",
  "dark",
  "deep",
  "design",
  "finish",
  "finishes",
  "home",
  "interior",
  "interiors",
  "irregular",
  "living",
  "moves",
  "pale",
  "room",
  "rooms",
  "smoked",
  "space",
  "spaces",
  "style",
  "styles",
  "trend",
  "trends",
  "wall",
  "walls",
]);

const SHORT_SEARCH_TERMS_BY_CATEGORY = {
  home: new Set<string>(),
  beauty: new Set(["lip", "spf"]),
} as const;
const CATEGORY_SHORT_SEARCH_TERMS = new Set([
  ...SHORT_SEARCH_TERMS_BY_CATEGORY.home,
  ...SHORT_SEARCH_TERMS_BY_CATEGORY.beauty,
]);

const BOUNDED_SUPPORT_LLM_CONFIG = {
  model: DEFAULT_STRUCTURED_GENERATION_MODEL,
  temperature: 0.1,
  maxTokens: 2200,
  apiMode: "chat" as const,
};

const HOME_BOUNDED_SUPPORT_SECTION_ROLLOUT = new Set<string>(HOME_AGENT_SDK_SECTION_IDS);
const BEAUTY_BOUNDED_SUPPORT_SECTION_ROLLOUT = new Set<string>(BEAUTY_AGENT_SDK_SECTION_IDS);
const CATEGORY_SUPPORT_POLICY_KEYS = {
  home: [
    "proofPoints",
    "designSignals",
    "newsMedia",
    "retailerObservations",
    "fragranceTrends",
  ],
  beauty: [
    "stats",
    "intelligence",
    "ingredients",
    "academicReports",
    "pressPulse",
    "retailAudit",
    "socialPulse",
  ],
} as const;

const BoundedCurationSchema = z.object({
  selectedArticleIds: z.array(z.number().int()).min(0).max(5),
  reasoning: z.string().min(1),
});

function uniq<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function interleaveTermGroups(groups: string[][], limit: number): string[] {
  const output: string[] = [];
  const seen = new Set<string>();
  const cursors = groups.map(() => 0);

  while (output.length < limit) {
    let addedThisRound = false;
    for (let groupIndex = 0; groupIndex < groups.length; groupIndex += 1) {
      const group = groups[groupIndex];
      while (cursors[groupIndex] < group.length) {
        const candidate = group[cursors[groupIndex]];
        cursors[groupIndex] += 1;
        if (!seen.has(candidate)) {
          output.push(candidate);
          seen.add(candidate);
          addedThisRound = true;
          break;
        }
      }
      if (output.length >= limit) {
        break;
      }
    }
    if (!addedThisRound) {
      break;
    }
  }

  return output;
}

function rankTerms(groups: Array<{ terms: string[]; weight: number }>, limit: number): string[] {
  const scores = new Map<string, number>();

  for (const group of groups) {
    const seenInGroup = new Set<string>();
    for (const term of group.terms) {
      if (seenInGroup.has(term)) {
        continue;
      }
      seenInGroup.add(term);
      scores.set(term, (scores.get(term) || 0) + group.weight + Math.min(term.length, 12) / 12);
    }
  }

  return [...scores.entries()]
    .sort((a, b) => {
      if (a[1] !== b[1]) {
        return b[1] - a[1];
      }
      if (a[0].length !== b[0].length) {
        return b[0].length - a[0].length;
      }
      return a[0].localeCompare(b[0]);
    })
    .slice(0, limit)
    .map(([term]) => term);
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/&[^;\s]+;/g, " ")
    .replace(/[^a-z0-9\s-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isSearchableToken(token: string, shortTerms: Set<string>): boolean {
  return token.length >= 4 || shortTerms.has(token);
}

function normalizedTermMatchesText(normalizedText: string, normalizedTerm: string): boolean {
  if (!normalizedTerm) {
    return false;
  }
  if (CATEGORY_SHORT_SEARCH_TERMS.has(normalizedTerm)) {
    return new RegExp(`(^|[\\s-])${escapeRegExp(normalizedTerm)}($|[\\s-])`).test(
      normalizedText
    );
  }
  return normalizedText.includes(normalizedTerm);
}

function tokenizeSearchTerms(value: string, category: "home" | "beauty"): string[] {
  const shortTerms = SHORT_SEARCH_TERMS_BY_CATEGORY[category];
  return uniq(
    normalizeText(value)
      .split(" ")
      .map((token) => token.trim())
      .filter(
        (token) =>
          isSearchableToken(token, shortTerms) &&
          !/^\d+$/.test(token) &&
          !GENERIC_HOME_SEARCH_TERMS.has(token)
      )
  );
}

function extractMatchedTerms(article: EvidenceArticleRecord, terms: string[]): string[] {
  const haystack = normalizeText(
    `${article.title} ${article.description} ${article.body.slice(0, 1200)}`
  );
  return terms.filter((term) => normalizedTermMatchesText(haystack, normalizeText(term)));
}

export function evaluateTrendSupportCandidateMatch(
  article: EvidenceArticleRecord,
  query: CategoryTrendSupportQuery
): {
  matchedTerms: string[];
  matchedCoreTerms: string[];
  relevant: boolean;
} {
  const matchedTerms = extractMatchedTerms(article, query.anchorTerms);
  const matchedCoreTerms = extractMatchedTerms(article, query.coreTerms);
  const matchedBroadTerms = extractMatchedTerms(article, query.broadTerms);
  const hasStrongAnchor = matchedCoreTerms.some((term) => !LOW_SIGNAL_SUPPORT_TERMS.has(term));
  const strongAnchorCount = matchedCoreTerms.filter(
    (term) => !LOW_SIGNAL_SUPPORT_TERMS.has(term)
  ).length;

  const relevant =
    strongAnchorCount >= 2 ||
    (hasStrongAnchor && matchedTerms.length >= 2) ||
    matchedBroadTerms.length >= 3;

  return {
    matchedTerms,
    matchedCoreTerms,
    relevant,
  };
}

export function buildCategoryTrendSupportQuery(
  category: "home" | "beauty",
  sectionId: string,
  trend: HomeTrend
): CategoryTrendSupportQuery {
  const titleTokenPool = tokenizeSearchTerms(trend.title, category);
  const descriptionTokenPool = tokenizeSearchTerms(trend.description, category);
  const notesTokenPool = tokenizeSearchTerms(trend.notesForDeepDive || "", category);
  const sourceTokenPool = tokenizeSearchTerms(
    [trend.source, ...(trend.proofSummary || []).map((item) => item.source)].join(" "),
    category
  );
  const proofTokenPool = tokenizeSearchTerms(
    (trend.proofSummary || []).map((item) => item.claim).join(" "),
    category
  ).filter((term) => !sourceTokenPool.includes(term));
  const whyTokenPool = tokenizeSearchTerms(trend.whyItMatters || "", category);
  const titleTerms = rankTerms([{ terms: titleTokenPool, weight: 6 }], 5);
  const descriptionTerms = rankTerms(
    [
      { terms: descriptionTokenPool, weight: 4 },
      { terms: whyTokenPool, weight: 2 },
    ],
    8
  );
  const notesTerms = rankTerms([{ terms: notesTokenPool, weight: 2 }], 6);
  const proofTerms = rankTerms([{ terms: proofTokenPool, weight: 5 }], 8);
  const whyTerms = rankTerms([{ terms: whyTokenPool, weight: 3 }], 8);
  const anchorTerms = rankTerms(
    [
      { terms: titleTokenPool, weight: 6 },
      { terms: proofTokenPool, weight: 5 },
      { terms: descriptionTokenPool, weight: 4 },
      { terms: whyTokenPool, weight: 3 },
      { terms: notesTokenPool, weight: 2 },
    ],
    12
  );
  const coreTerms = rankTerms(
    [
      { terms: titleTokenPool.filter((term) => !LOW_SIGNAL_SUPPORT_TERMS.has(term)), weight: 6 },
      { terms: proofTokenPool.filter((term) => !LOW_SIGNAL_SUPPORT_TERMS.has(term)), weight: 5 },
      {
        terms: descriptionTokenPool.filter((term) => !LOW_SIGNAL_SUPPORT_TERMS.has(term)),
        weight: 4,
      },
      { terms: whyTokenPool.filter((term) => !LOW_SIGNAL_SUPPORT_TERMS.has(term)), weight: 3 },
    ],
    8
  );
  const strictTerms = interleaveTermGroups(
    [coreTerms.slice(0, 4), titleTerms.slice(0, 3), descriptionTerms.slice(0, 3)],
    8
  );
  const broadTerms = interleaveTermGroups(
    [coreTerms, titleTerms, descriptionTerms, whyTerms, notesTerms],
    10
  );

  return {
    category,
    sectionId,
    trendTitle: trend.title,
    trendDescription: trend.description,
    titleTerms,
    descriptionTerms,
    notesTerms,
    proofTerms,
    whyTerms,
    coreTerms,
    anchorTerms,
    strictTerms,
    broadTerms,
  };
}

function scoreMatch(article: EvidenceArticleRecord, terms: string[]): number {
  const title = normalizeText(article.title);
  const haystack = normalizeText(
    `${article.title} ${article.description} ${article.body.slice(0, 800)}`
  );
  let score = 0;

  for (const term of terms) {
    const normalizedTerm = normalizeText(term);
    if (normalizedTermMatchesText(title, normalizedTerm)) {
      score += 4;
      continue;
    }
    if (normalizedTermMatchesText(haystack, normalizedTerm)) {
      score += 2;
    }
  }

  return score;
}

function getFreshnessBoost(article: EvidenceArticleRecord): number {
  const ageDays = Math.max(0, (Date.now() - article.effectiveDateUnix) / (24 * 60 * 60 * 1000));
  if (ageDays <= 45) {
    return 4;
  }
  if (ageDays <= 120) {
    return 2;
  }
  if (ageDays <= 240) {
    return 1;
  }
  return 0;
}

function selectDistinctSupportArticles(
  candidates: CategoryTrendSupportCandidate[],
  existingUrls: Set<string>,
  limit: number
): EvidenceArticleRecord[] {
  const selected: EvidenceArticleRecord[] = [];
  const seenSources = new Set<string>();

  for (const candidate of candidates) {
    const article = candidate.article;
    if (existingUrls.has(article.articleUrl)) {
      continue;
    }
    const normalizedSource = normalizeSourceName(article.sourceName);
    if (
      seenSources.has(normalizedSource) &&
      selected.length < Math.max(1, limit - 1)
    ) {
      continue;
    }
    selected.push(article);
    seenSources.add(normalizedSource);
    if (selected.length >= limit) {
      break;
    }
  }

  return selected;
}

export function buildTrendSupportBackfillManifest(
  trend: HomeTrend,
  selectedArticles: EvidenceArticleRecord[]
): TrendSupportBackfillManifest {
  const existingUrls = uniq(
    [trend.sourceUrl, ...(trend.citationUrls || [])].filter(Boolean) as string[]
  );
  const discoveredCitationUrls = selectedArticles
    .map((article) => article.articleUrl)
    .filter((url) => !existingUrls.includes(url));
  const mergedCitationUrls = uniq([...existingUrls, ...discoveredCitationUrls]);

  return {
    discoveredCitationUrls,
    mergedCitationUrls,
    recommendedSourceUrl: trend.sourceUrl || selectedArticles[0]?.articleUrl,
  };
}

export function applyTrendSupportBackfillToTrend(
  trend: HomeTrend,
  manifest: TrendSupportBackfillManifest
): HomeTrend {
  return {
    ...trend,
    sourceUrl: trend.sourceUrl || manifest.recommendedSourceUrl,
    citationUrls: manifest.mergedCitationUrls,
  };
}

function isTrustedSupportSource(article: EvidenceArticleRecord): boolean {
  if (article.weight >= 3) {
    return true;
  }

  return /businessoffashion\.com|voguebusiness\.com|glossy\.co|beautyindependent\.com/.test(
    article.articleUrl.toLowerCase()
  );
}

function isMandatoryHighConfidenceSupportArticle(
  category: "home" | "beauty",
  trend: HomeTrend,
  query: CategoryTrendSupportQuery,
  article: EvidenceArticleRecord
): boolean {
  if (category !== "beauty" || !isTrustedSupportSource(article)) {
    return false;
  }

  const candidateMatch = evaluateTrendSupportCandidateMatch(article, query);
  const strongCoreTerms = candidateMatch.matchedCoreTerms.filter(
    (term) => !LOW_SIGNAL_SUPPORT_TERMS.has(term)
  );
  const strongAnchorTerms = candidateMatch.matchedTerms.filter(
    (term) => !LOW_SIGNAL_SUPPORT_TERMS.has(term)
  );
  const matchedShortTerms = uniq([...strongCoreTerms, ...strongAnchorTerms]).filter((term) =>
    SHORT_SEARCH_TERMS_BY_CATEGORY.beauty.has(term)
  );

  return (
    matchedShortTerms.length > 0 &&
    strongCoreTerms.length >= 2 &&
    strongAnchorTerms.length >= 3 &&
    scoreTrendArticleAlignment(trend, article) >= 12
  );
}

export function applyMandatoryHighConfidenceSupportSelection({
  category,
  trend,
  query,
  shortlistArticles,
  selectedArticles,
  limit = 4,
}: {
  category: "home" | "beauty";
  trend: HomeTrend;
  query: CategoryTrendSupportQuery;
  shortlistArticles: EvidenceArticleRecord[];
  selectedArticles: EvidenceArticleRecord[];
  limit?: number;
}): EvidenceArticleRecord[] {
  if (selectedArticles.length >= limit) {
    return selectedArticles;
  }

  const selectedUrls = new Set(selectedArticles.map((article) => article.articleUrl));
  const baseCitationUrls = new Set(
    [trend.sourceUrl, ...(trend.citationUrls || [])].filter(Boolean) as string[]
  );
  const mandatoryArticle = shortlistArticles.find(
    (article) =>
      !selectedUrls.has(article.articleUrl) &&
      !baseCitationUrls.has(article.articleUrl) &&
      !isWeakSupportArticle(category, article) &&
      isMandatoryHighConfidenceSupportArticle(category, trend, query, article)
  );

  return mandatoryArticle ? [...selectedArticles, mandatoryArticle].slice(0, limit) : selectedArticles;
}

function resolveCategoryTrendSupportMethod(
  category: "home" | "beauty",
  sectionId: string,
  trend: HomeTrend
): CategoryTrendSupportMethodId {
  const rollout =
    category === "beauty"
      ? BEAUTY_BOUNDED_SUPPORT_SECTION_ROLLOUT
      : HOME_BOUNDED_SUPPORT_SECTION_ROLLOUT;
  if (rollout.has(sectionId)) {
    return "bounded_llm_curated_shortlist_v1";
  }
  void trend;
  return "fts_v1";
}

export function resolveHomeCategoryTrendSupportMethod(
  sectionId: string,
  trend: HomeTrend
): CategoryTrendSupportMethodId {
  return resolveCategoryTrendSupportMethod("home", sectionId, trend);
}

export function resolveBeautyCategoryTrendSupportMethod(
  sectionId: string,
  trend: HomeTrend
): CategoryTrendSupportMethodId {
  return resolveCategoryTrendSupportMethod("beauty", sectionId, trend);
}

async function getCategorySupportPolicies<TCategory extends "home" | "beauty">(
  category: TCategory
): Promise<Record<(typeof CATEGORY_SUPPORT_POLICY_KEYS)[TCategory][number], TrendGenerationPolicy>> {
  const policyKeys = CATEGORY_SUPPORT_POLICY_KEYS[category];
  const entries = await Promise.all(
    policyKeys.map(async (policyKey) => [
      policyKey,
      await getTrendGenerationPolicy({
        surface: "deep-dive",
        category,
        sectionKey: policyKey,
      }),
    ])
  );
  return Object.fromEntries(entries) as Record<
    (typeof CATEGORY_SUPPORT_POLICY_KEYS)[TCategory][number],
    TrendGenerationPolicy
  >;
}

function dedupeArticles(articles: EvidenceArticleRecord[]): EvidenceArticleRecord[] {
  const byUrl = new Map<string, EvidenceArticleRecord>();
  for (const article of articles) {
    const existing = byUrl.get(article.articleUrl);
    if (!existing || article.relevanceScore > existing.relevanceScore) {
      byUrl.set(article.articleUrl, article);
    }
  }
  return [...byUrl.values()];
}

function isWeakSupportArticleUrl(url: string): boolean {
  try {
    const pathname = new URL(url).pathname
      .split("/")
      .map((segment) => segment.trim().toLowerCase())
      .filter(Boolean);
    if (pathname.length < 2) {
      return true;
    }
    if (
      pathname.includes("product") ||
      pathname.includes("products") ||
      pathname.includes("collection") ||
      pathname.includes("collections") ||
      pathname.includes("shop")
    ) {
      return true;
    }
    const joined = pathname.join("/");
    if (
      joined === "real-estate" ||
      joined === "lifestyle" ||
      joined === "news" ||
      joined === "shopping"
    ) {
      return true;
    }
  } catch {
    return true;
  }
  return false;
}

function isWeakSupportArticle(
  category: "home" | "beauty",
  article: EvidenceArticleRecord
): boolean {
  const title = article.title.toLowerCase();
  const body = article.body.toLowerCase();
  const url = article.articleUrl.toLowerCase();
  return (
    isWeakSupportArticleUrl(article.articleUrl) ||
    /^the best\b/.test(title) ||
    /\bopen door\b/.test(title) ||
    /^stories$/.test(title.trim()) ||
    /\bshopping\b/.test(title) ||
    /\bgift guide\b/.test(title) ||
    /\bsms signup\b/.test(title) ||
    /\bnew beauty launches?\b/.test(title) ||
    /\bat-home beauty\b/.test(title) ||
    /\bsuncare\b/.test(title) ||
    /\bskincare\b/.test(title) ||
    /\bmakeup\b/.test(title) ||
    /\bdeodorant\b/.test(title) ||
    /\bbodycare\b/.test(title) ||
    /\buv protection\b/.test(title) ||
    /\bantiques?\b/.test(url) ||
    /\bshopping market editor\b/.test(body) ||
    /\bwashing machine\b/.test(title) ||
    /\bwashing machine\b/.test(body) ||
    /\bhose\b/.test(title) ||
    /\bdrinks flavors?\b/.test(title) ||
    /\bdrinks flavors?\b/.test(body) ||
    (category === "home" && /\bfunctional ingredients?\b/.test(title)) ||
    (category === "home" && /\bbeauty packaging\b/.test(title)) ||
    (category === "home" &&
      (/beauty-and-personal-care/.test(url) ||
        /\/beauty\//.test(url) ||
        /\/pages\//.test(url) ||
        /\/stories\/1$/.test(url) ||
        /\bnew beauty launches?\b/.test(body) ||
        /\bskincare\b/.test(body) ||
        /\bmakeup\b/.test(body) ||
        /\bdeodorant\b/.test(body) ||
        /\bbodycare\b/.test(body) ||
        /\bsuncare\b/.test(body))) ||
    /\blaundry\b/.test(title)
  );
}

async function getMergedMetadataPool(
  policies: Record<string, TrendGenerationPolicy>
): Promise<Awaited<ReturnType<typeof getFilteredArticleMetadata>>> {
  const pools = await Promise.all(
    Object.values(policies).map((policy) =>
      getFilteredArticleMetadata(policy, {
        balanceLimit: 0,
        selectionLimit: Math.max(policy.articleSelectionLimit * 2, 400),
      })
    )
  );
  const byUrl = new Map<string, Awaited<ReturnType<typeof getFilteredArticleMetadata>>[number]>();
  for (const pool of pools) {
    for (const article of pool) {
      const existing = byUrl.get(article.articleUrl);
      if (!existing || article.relevanceScore > existing.relevanceScore) {
        byUrl.set(article.articleUrl, article);
      }
    }
  }
  return [...byUrl.values()];
}

async function searchAcrossPolicies(
  policies: Record<string, TrendGenerationPolicy>,
  termSets: Array<{
    label: string;
    terms: string[];
    matchMode: "and" | "or";
    limit?: number;
    allowWeakFallback?: boolean;
  }>
): Promise<{
  candidates: EvidenceArticleRecord[];
  searchTrace: Array<{
    policyKey: string;
    matchMode: "and" | "or";
    terms: string[];
    resultCount: number;
    topUrls: string[];
  }>;
  rawDebug: {
    notesByUrl: Record<string, string[]>;
  };
}> {
  const candidateMap = new Map<string, EvidenceArticleRecord>();
  const searchTrace: Array<{
    policyKey: string;
    matchMode: "and" | "or";
    terms: string[];
    resultCount: number;
    topUrls: string[];
  }> = [];
  const notesByUrl = new Map<string, string[]>();

  for (const [policyKey, policy] of Object.entries(policies)) {
    for (const termSet of termSets) {
      if (termSet.terms.length === 0) {
        continue;
      }
      const results = await searchArticlesByTerms(policy, termSet.terms, termSet.limit ?? 18, {
        matchMode: termSet.matchMode,
        allowWeakFallback: termSet.allowWeakFallback ?? false,
      });
      searchTrace.push({
        policyKey,
        matchMode: termSet.matchMode,
        terms: termSet.terms,
        resultCount: results.length,
        topUrls: results.slice(0, 6).map((article) => article.articleUrl),
      });
      for (const article of results) {
        const existing = candidateMap.get(article.articleUrl);
        if (!existing || article.relevanceScore > existing.relevanceScore) {
          candidateMap.set(article.articleUrl, article);
        }
        const notes = notesByUrl.get(article.articleUrl) || [];
        notes.push(`${policyKey}:${termSet.label}:${termSet.matchMode}`);
        notesByUrl.set(article.articleUrl, notes);
      }
    }
  }

  const candidates = [...candidateMap.values()].sort((a, b) => {
    if (a.relevanceScore !== b.relevanceScore) {
      return b.relevanceScore - a.relevanceScore;
    }
    if (a.weight !== b.weight) {
      return b.weight - a.weight;
    }
    return b.effectiveDateUnix - a.effectiveDateUnix;
  });

  return {
    candidates,
    searchTrace,
    rawDebug: {
      notesByUrl: Object.fromEntries(notesByUrl),
    },
  };
}

function normalizeAlignmentText(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeAlignmentToken(value: string): string {
  let token = normalizeAlignmentText(value);
  if (token.endsWith("ies") && token.length > 4) {
    return `${token.slice(0, -3)}y`;
  }
  if (token.endsWith("ing") && token.length > 5) {
    token = token.slice(0, -3);
  } else if ((token.endsWith("ed") || token.endsWith("es")) && token.length > 4) {
    token = token.slice(0, -2);
  } else if (token.endsWith("s") && token.length > 4) {
    token = token.slice(0, -1);
  }
  if (
    token.endsWith("ation") ||
    token.endsWith("ition") ||
    token.endsWith("ization") ||
    token.endsWith("isation")
  ) {
    token = token.replace(/(ation|ition|ization|isation)$/, "");
  }
  return token;
}

function extractAlignmentTokensFromText(text: string): string[] {
  return uniq(
    normalizeAlignmentText(text)
      .split(" ")
      .map((token) => normalizeAlignmentToken(token))
      .filter(
        (token) =>
          isSearchableToken(token, CATEGORY_SHORT_SEARCH_TERMS) &&
          !GENERIC_HOME_SEARCH_TERMS.has(token)
      )
  );
}

function extractTrendAlignmentTokens(trend: HomeTrend): string[] {
  return uniq([
    ...extractAlignmentTokensFromText(trend.title || ""),
    ...extractAlignmentTokensFromText(trend.description || ""),
    ...extractAlignmentTokensFromText(trend.whyItMatters || ""),
    ...extractAlignmentTokensFromText(
      (trend.proofSummary || []).map((item) => `${item.claim} ${item.source}`).join(" ")
    ),
  ]).slice(0, 20);
}

function scoreTrendArticleAlignment(trend: HomeTrend, article: EvidenceArticleRecord): number {
  const trendTokens = extractTrendAlignmentTokens(trend);
  const articleTokens = new Set(
    extractAlignmentTokensFromText(
      `${article.title} ${article.description} ${article.body.slice(0, 1200)}`
    )
  );
  let score = 0;
  for (const token of trendTokens) {
    if (articleTokens.has(token)) {
      score += LOW_SIGNAL_SUPPORT_TERMS.has(token) ? 1 : 4;
    }
  }
  return score;
}

function scoreMetadataMatch(
  article: Awaited<ReturnType<typeof getFilteredArticleMetadata>>[number],
  terms: string[]
): number {
  const title = normalizeAlignmentText(article.title || "");
  const description = normalizeAlignmentText(article.description || "");
  let urlPath = "";
  try {
    urlPath = normalizeAlignmentText(new URL(article.articleUrl || "").pathname.replace(/\//g, " "));
  } catch {
    urlPath = normalizeAlignmentText(article.articleUrl || "");
  }

  const phraseTerms = uniq(
    terms
      .map((term) => normalizeAlignmentText(term))
      .filter(
        (term) =>
          term.includes(" ") || isSearchableToken(term, CATEGORY_SHORT_SEARCH_TERMS)
      )
  );
  const tokenTerms = extractAlignmentTokensFromText(terms.join(" "));
  let phraseMatches = 0;
  let tokenMatches = 0;
  let titleTokenMatches = 0;
  let score = article.relevanceScore + article.weight * 2;

  for (const phrase of phraseTerms) {
    if (normalizedTermMatchesText(title, phrase)) {
      phraseMatches += 1;
      score += 8;
      continue;
    }
    if (normalizedTermMatchesText(description, phrase)) {
      phraseMatches += 1;
      score += 6;
      continue;
    }
    if (normalizedTermMatchesText(urlPath, phrase)) {
      phraseMatches += 1;
      score += 4;
    }
  }

  for (const token of tokenTerms) {
    if (normalizedTermMatchesText(title, token)) {
      tokenMatches += 1;
      titleTokenMatches += 1;
      score += LOW_SIGNAL_SUPPORT_TERMS.has(token) ? 1 : 3;
      continue;
    }
    if (normalizedTermMatchesText(description, token) || normalizedTermMatchesText(urlPath, token)) {
      tokenMatches += 1;
      score += LOW_SIGNAL_SUPPORT_TERMS.has(token) ? 0.5 : 2;
    }
  }

  if (phraseMatches === 0 && tokenMatches === 0) {
    score -= 40;
  } else if (phraseMatches === 0 && titleTokenMatches === 0) {
    score -= 8;
  }

  return score;
}

function scoreBroadLexical(article: EvidenceArticleRecord, terms: string[]): number {
  const haystack = normalizeText(
    `${article.title} ${article.description} ${article.body.slice(0, 900)}`
  );
  let score = article.relevanceScore + article.weight * 2;
  for (const term of terms) {
    const normalized = normalizeText(term).replace(/^"|"$/g, "");
    if (!normalized) {
      continue;
    }
    if (normalizedTermMatchesText(haystack, normalized)) {
      score += normalized.includes(" ") ? 8 : 3;
    }
  }
  return score;
}

function formatBoundedCurationCandidates(
  trend: HomeTrend,
  shortlistArticles: EvidenceArticleRecord[],
  query: CategoryTrendSupportQuery
): string {
  const explainTerms = uniq([...query.coreTerms, ...query.anchorTerms]).slice(0, 14);
  return shortlistArticles
    .map((article) => {
      const matched = extractMatchedTerms(article, explainTerms);
      return [
        `ID: ${article.id}`,
        `Source: ${article.sourceName}`,
        `Date: ${article.effectiveDate.slice(0, 10)}`,
        `Title: ${article.title}`,
        `URL: ${article.articleUrl}`,
        `MatchedTerms: ${matched.join(", ") || "none"}`,
        `Description: ${(article.description || "n/a").slice(0, 180)}`,
        `Snippet: ${extractRelevantSnippet(article, explainTerms).slice(0, 260)}`,
      ].join("\n");
    })
    .join("\n\n");
}

async function boundedCurateWithLlm(
  category: "home" | "beauty",
  trend: HomeTrend,
  query: CategoryTrendSupportQuery,
  shortlistArticles: EvidenceArticleRecord[]
): Promise<z.infer<typeof BoundedCurationSchema>> {
  const categoryLabel = category === "beauty" ? "Beauty" : "Home";
  const response = await generateStructuredJSON<Record<string, unknown>>({
    model: BOUNDED_SUPPORT_LLM_CONFIG.model,
    temperature: BOUNDED_SUPPORT_LLM_CONFIG.temperature,
    maxTokens: BOUNDED_SUPPORT_LLM_CONFIG.maxTokens,
    apiMode: BOUNDED_SUPPORT_LLM_CONFIG.apiMode,
    systemPrompt:
      `You are selecting the best corroborating scraped articles for one ${categoryLabel} trend. Stay strictly within the provided shortlist. Favor direct support for the full trend concept, not single-keyword overlap. Return a JSON object with keys selectedArticleIds and reasoning.`,
    userPrompt: `Trend title: ${trend.title}
Trend description: ${trend.description}
Why it matters: ${trend.whyItMatters || "n/a"}
Proof summary:
${(trend.proofSummary || [])
  .map((item) => `- ${item.source}: ${item.claim}`)
  .join("\n")}

Rules:
- Select 1-4 article IDs if the shortlist supports it.
- Prefer multiple distinct sources.
- Reject tangential celebrity, entertainment, shopping, or generic design filler.
- Prefer articles that explicitly mention named concepts like Japandi, wabi-sabi, or the same aesthetic/material direction over generic room-brightening, mirror, or broad decorating advice.
- Do not select an article just because it contains one overlapping keyword.
- Use only the article IDs from the shortlist below.

Shortlist:
${formatBoundedCurationCandidates(trend, shortlistArticles, query)}`,
  });

  return BoundedCurationSchema.parse({
    selectedArticleIds: Array.isArray(response.selectedArticleIds)
      ? response.selectedArticleIds.map((value) => Number(value)).filter(Number.isFinite)
      : [],
    reasoning:
      typeof response.reasoning === "string" && response.reasoning.trim().length > 0
        ? response.reasoning.trim()
        : "No reasoning returned.",
  });
}

async function runCategoryFtsSupport(
  category: "home" | "beauty",
  sectionId: string,
  trend: HomeTrend,
  query: CategoryTrendSupportQuery,
  policies: Record<string, TrendGenerationPolicy>
): Promise<CategoryTrendSupportResult | null> {
  if (query.broadTerms.length === 0) {
    return null;
  }

  const candidateMap = new Map<
    string,
    { article: EvidenceArticleRecord; matchedPolicyKeys: Set<string>; sourcePriority: number }
  >();

  for (const [policyKey, policy] of Object.entries(policies)) {
    const strictMatches = await searchArticlesByTerms(
      policy,
      query.strictTerms.length > 0 ? query.strictTerms : query.broadTerms,
      12,
      { matchMode: "and", allowWeakFallback: false }
    );
    const relaxedMatches =
      strictMatches.length >= 4
        ? []
        : await searchArticlesByTerms(policy, query.broadTerms, 18, {
            matchMode: "or",
            allowWeakFallback: false,
          });

    for (const article of uniq([...strictMatches, ...relaxedMatches])) {
      const existing = candidateMap.get(article.articleUrl);
      if (!existing) {
        candidateMap.set(article.articleUrl, {
          article,
          matchedPolicyKeys: new Set([policyKey]),
          sourcePriority: article.weight,
        });
        continue;
      }

      existing.matchedPolicyKeys.add(policyKey);
      if (article.relevanceScore > existing.article.relevanceScore) {
        existing.article = article;
      }
      existing.sourcePriority = Math.max(existing.sourcePriority, article.weight);
    }
  }

  const rankedCandidates = [...candidateMap.values()]
    .map((candidate) => {
      const candidateMatch = evaluateTrendSupportCandidateMatch(candidate.article, query);
      if (!candidateMatch.relevant) {
        return null;
      }
      const matchScore = scoreMatch(candidate.article, query.broadTerms);
      return {
        article: candidate.article,
        matchedPolicyKeys: [...candidate.matchedPolicyKeys].sort(),
        matchedTerms: candidateMatch.matchedTerms,
        matchedCoreTerms: candidateMatch.matchedCoreTerms,
        matchScore,
        sourcePriority: candidate.sourcePriority,
        score:
          candidate.article.relevanceScore +
          candidate.sourcePriority * 3 +
          matchScore +
          candidateMatch.matchedCoreTerms.length * 5 +
          candidateMatch.matchedTerms.length * 2 +
          candidate.matchedPolicyKeys.size * 4 +
          getFreshnessBoost(candidate.article),
      };
    })
    .filter((candidate): candidate is CategoryTrendSupportCandidate => Boolean(candidate))
    .sort((a, b) => {
      if (a.score !== b.score) {
        return b.score - a.score;
      }
      if (a.matchedCoreTerms.length !== b.matchedCoreTerms.length) {
        return b.matchedCoreTerms.length - a.matchedCoreTerms.length;
      }
      if (a.matchScore !== b.matchScore) {
        return b.matchScore - a.matchScore;
      }
      if (a.sourcePriority !== b.sourcePriority) {
        return b.sourcePriority - a.sourcePriority;
      }
      return b.article.effectiveDateUnix - a.article.effectiveDateUnix;
    });

  const baseCitationUrls = new Set(
    [trend.sourceUrl, ...(trend.citationUrls || [])].filter(Boolean) as string[]
  );
  const selectedArticles = selectDistinctSupportArticles(rankedCandidates, baseCitationUrls, 4);
  const hubBackfill = buildTrendSupportBackfillManifest(trend, selectedArticles);

  return {
    methodId: "fts_v1",
    query,
    provider: `${category}-category-fts-v1`,
    refiner: "none",
    candidates: rankedCandidates,
    selectedArticles,
    selectedUrls: selectedArticles.map((article) => article.articleUrl),
    hubBackfill,
    llmConfig: null,
    rawDebug: {
      sectionId,
    },
  };
}

async function runHomeCategoryBoundedLlmShortlistSupport(
  category: "home" | "beauty",
  sectionId: string,
  trend: HomeTrend,
  query: CategoryTrendSupportQuery,
  policies: Record<string, TrendGenerationPolicy>
): Promise<CategoryTrendSupportResult | null> {
  if (query.broadTerms.length === 0) {
    return null;
  }

  const rankingTerms = uniq([trend.title, ...query.coreTerms.slice(0, 6), ...query.anchorTerms.slice(0, 4)]).filter(
    Boolean
  );
  const [mergedMetadata, searchBundle] = await Promise.all([
    getMergedMetadataPool(policies),
    searchAcrossPolicies(policies, [
      {
        label: "bounded-shortlist-strict",
        terms: query.strictTerms.length > 0 ? query.strictTerms : query.coreTerms.slice(0, 6),
        matchMode: "and",
        limit: 12,
      },
      {
        label: "bounded-shortlist-relaxed",
        terms: query.broadTerms.length > 0 ? query.broadTerms : query.anchorTerms.slice(0, 10),
        matchMode: "or",
        limit: 18,
      },
    ]),
  ]);

  const rankedMetadata = mergedMetadata
    .map((article) => ({
      id: article.id,
      metadata: article,
      score: scoreMetadataMatch(article, rankingTerms),
    }))
    .sort((a, b) => b.score - a.score);
  const hydratedMetadata = await getArticlesByIds(rankedMetadata.slice(0, 16).map((item) => item.id));
  const hydratedById = new Map(hydratedMetadata.map((article) => [article.id, article]));
  const metadataPool = rankedMetadata
    .slice(0, 16)
    .map((item) => {
      const article = hydratedById.get(item.id);
      return article
        ? {
            ...article,
            relevanceScore: item.metadata.relevanceScore,
            weight: item.metadata.weight,
            methodScore: item.score,
          }
        : null;
    })
    .filter((item): item is EvidenceArticleRecord & { methodScore: number } => Boolean(item));

  const shortlistPool = dedupeArticles([...metadataPool, ...searchBundle.candidates])
    .filter((article) => !isWeakSupportArticle(category, article))
    .map((article) => ({
      ...article,
      methodScore:
        scoreTrendArticleAlignment(trend, article) * 2 +
        scoreBroadLexical(article, query.anchorTerms) +
        extractMatchedTerms(article, query.coreTerms).length * 3,
    }))
    .sort((a, b) => (b.methodScore ?? 0) - (a.methodScore ?? 0))
    .slice(0, 14);

  if (shortlistPool.length === 0) {
    return {
      methodId: "bounded_llm_curated_shortlist_v1",
      query,
      provider: `${category}-category-bounded-shortlist-v1`,
      refiner: BOUNDED_SUPPORT_LLM_CONFIG.model,
      candidates: [],
      selectedArticles: [],
      selectedUrls: [],
      hubBackfill: buildTrendSupportBackfillManifest(trend, []),
      llmConfig: BOUNDED_SUPPORT_LLM_CONFIG,
      rawDebug: {
        sectionId,
        rankingTerms,
        shortlistPool: [],
        searchTrace: searchBundle.searchTrace,
        searchNotesByUrl: searchBundle.rawDebug.notesByUrl,
      },
    };
  }

  const curated = await boundedCurateWithLlm(category, trend, query, shortlistPool);
  const selectedIds = new Set(curated.selectedArticleIds);
  const llmSelectedArticles = shortlistPool.filter((article) => selectedIds.has(article.id));
  const selectedArticles = applyMandatoryHighConfidenceSupportSelection({
    category,
    trend,
    query,
    shortlistArticles: shortlistPool,
    selectedArticles: llmSelectedArticles,
  });
  const hubBackfill = buildTrendSupportBackfillManifest(trend, selectedArticles);
  const candidateMap = new Map<string, EvidenceArticleRecord>();
  for (const article of shortlistPool) {
    candidateMap.set(article.articleUrl, article);
  }
  const rankedCandidates = shortlistPool.map((article) => {
    const candidateMatch = evaluateTrendSupportCandidateMatch(article, query);
    return {
      article,
      matchedPolicyKeys:
        (searchBundle.rawDebug.notesByUrl[article.articleUrl] || [])
          .map((note) => note.split(":")[0])
          .filter(Boolean)
          .sort(),
      matchedTerms: candidateMatch.matchedTerms,
      matchedCoreTerms: candidateMatch.matchedCoreTerms,
      matchScore: scoreMatch(article, query.broadTerms),
      sourcePriority: article.weight,
      score: article.methodScore ?? 0,
    };
  });

  return {
    methodId: "bounded_llm_curated_shortlist_v1",
    query,
    provider: `${category}-category-bounded-shortlist-v1`,
    refiner: BOUNDED_SUPPORT_LLM_CONFIG.model,
    candidates: rankedCandidates,
    selectedArticles,
    selectedUrls: selectedArticles.map((article) => article.articleUrl),
    hubBackfill,
    llmConfig: BOUNDED_SUPPORT_LLM_CONFIG,
    rawDebug: {
      sectionId,
      rankingTerms,
      searchTrace: searchBundle.searchTrace,
      searchNotesByUrl: searchBundle.rawDebug.notesByUrl,
      shortlistPool: shortlistPool.map((article) => ({
        articleId: article.id,
        title: article.title,
        url: article.articleUrl,
        score: article.methodScore,
      })),
      curated,
      mandatorySelectedArticleIds: selectedArticles
        .filter((article) => !selectedIds.has(article.id))
        .map((article) => article.id),
    },
  };
}

export async function discoverHomeCategoryTrendSupport(
  sectionId: string,
  trend: HomeTrend
): Promise<CategoryTrendSupportResult | null> {
  const query = buildCategoryTrendSupportQuery("home", sectionId, trend);
  const methodId = resolveHomeCategoryTrendSupportMethod(sectionId, trend);
  const policies = await getCategorySupportPolicies("home");
  if (methodId === "bounded_llm_curated_shortlist_v1") {
    return runHomeCategoryBoundedLlmShortlistSupport("home", sectionId, trend, query, policies);
  }
  return runCategoryFtsSupport("home", sectionId, trend, query, policies);
}

export async function discoverBeautyCategoryTrendSupport(
  sectionId: string,
  trend: HomeTrend
): Promise<CategoryTrendSupportResult | null> {
  const query = buildCategoryTrendSupportQuery("beauty", sectionId, trend);
  const methodId = resolveBeautyCategoryTrendSupportMethod(sectionId, trend);
  const policies = await getCategorySupportPolicies("beauty");
  if (methodId === "bounded_llm_curated_shortlist_v1") {
    return runHomeCategoryBoundedLlmShortlistSupport("beauty", sectionId, trend, query, policies);
  }
  return runCategoryFtsSupport("beauty", sectionId, trend, query, policies);
}
