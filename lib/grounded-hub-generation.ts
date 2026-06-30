/**
 * Grounded hub section generation: turns a section prompt plus scraped article
 * evidence into a validated HomeTrendSection (trends with sourceUrl/citationUrls,
 * then image hydration downstream). Every trend must trace to real evidence —
 * citation URLs are validated (HEAD-only) and pruned, never substituted.
 * See docs/final-agent-sdk-hub-pipeline-architecture.md for the full pipeline.
 */
import "server-only";

import { z } from "zod";
import { generateStructuredJSON } from "@/lib/openai";
import { sanitizeSectionData } from "@/lib/section-generation";
import { HomeTrendSectionSchema } from "@/lib/schemas/home-overview";
import type { HomeTrend, HomeTrendSection, TrendImage } from "@/types/home";
import { hashPrompt } from "@/lib/data";
import {
  getSectionCoverageIssues,
  getImageIdentityKey,
  isUnusableTrendImageCandidate,
  deriveSourceLabelFromUrl,
} from "@/lib/image-sourcing";
import {
  getEvidencePreflight,
  getFilteredArticleMetadata,
  getArticlesByIds,
  extractRelevantSnippet,
  searchArticlesByTerms,
  runPolicyScrapeRefresh,
  ensureTrendEvidenceIndex,
  type EvidenceArticleRecord,
  type EvidencePreflightResult,
  type ScrapeRefreshResult,
} from "@/lib/trend-evidence";
import {
  getTrendGenerationPolicy,
  type TrendGenerationPolicy,
} from "@/lib/trend-policies";
import {
  resolveGroundedResearchStrategy,
  type GroundedResearchStrategyName,
} from "@/lib/research-strategy";
import {
  getApprovedDomainsForSource,
  isApprovedSourceName,
  isApprovedSourceUrl,
} from "@/lib/sources";
import { resolveEditableUserPrompt } from "@/lib/prompts";

const TrendCandidateSchema = z.object({
  title: z.string(),
  angle: z.string(),
  keywords: z.array(z.string()).min(2).max(8),
  supportingArticleIds: z.array(z.coerce.number()).min(1).max(24),
});

const TrendDiscoverySchema = z.object({
  trendCandidates: z.array(TrendCandidateSchema).min(6).max(12),
});

const EvidenceSelectionSchema = z.object({
  selectedArticleIds: z.array(z.coerce.number()).min(2).max(8),
});

export type GroundedPromptVariant =
  | "baseline"
  | "cross-source"
  | "seasonal-signal"
  | "strict-grounding";

export interface GroundedHubGenerationOptions {
  dashboardCategory: "home-overview" | "beauty-overview" | "beauty-skin-body";
  sourceCategory: "home" | "beauty";
  sectionId: string;
  generationMode?: "full" | "incremental";
  refreshTrigger?: "manual" | "scheduled" | "api";
  sectionDescription: string;
  extraInstructions: string;
  defaultSourceLabel: string;
  sectionVariant: HomeTrendSection["variant"];
  model: string;
  temperature: number;
  apiMode?: "auto" | "chat" | "responses";
  reasoningEffort?: "minimal" | "low" | "medium" | "high";
  baseUserPrompt: string;
  promptOverride?: string;
  customInstructions?: string;
  sourceGroups?: string[];
  promptVariant?: GroundedPromptVariant;
  allowInvalidOutput?: boolean;
  includeDebugData?: boolean;
  avoidImageKeys?: string[];
}

export interface GroundedHubGenerationResult {
  sectionData: HomeTrendSection;
  promptHash: string;
  policy: TrendGenerationPolicy;
  preflight: EvidencePreflightResult;
  refreshResult: ScrapeRefreshResult | null;
  validationIssues?: string[];
  debug?: {
    metadataArticles: Awaited<ReturnType<typeof getFilteredArticleMetadata>>;
    metadataUniverseCount?: number;
    discoveryTrendCandidates?: z.infer<typeof TrendCandidateSchema>[];
    expandedTrendCandidates?: z.infer<typeof TrendCandidateSchema>[];
    repairedTrendCandidates?: z.infer<typeof TrendCandidateSchema>[];
    trendCandidates: z.infer<typeof TrendCandidateSchema>[];
    evidencePacks: EvidenceArticleRecord[][];
    promptVariant: GroundedPromptVariant;
    researchStrategy?: GroundedResearchStrategyName;
    imageHydrationStrategy?: string;
    imageHydrationSummary?: unknown;
    sdkDebug?: Record<string, unknown>;
    repairAttempts?: Array<{
      promptHash: string;
      issues: string[];
    }>;
  };
}

function formatMetadataUniverse(
  articles: Awaited<ReturnType<typeof getFilteredArticleMetadata>>
): string {
  return articles
    .map((article) =>
      [
        `ID: ${article.id}`,
        `Source: ${article.sourceName}`,
        `Date: ${article.effectiveDate.slice(0, 10)}`,
        `Weight: ${article.weight}`,
        `Title: ${article.title}`,
        `Description: ${article.description || "n/a"}`,
        `URL: ${article.articleUrl}`,
      ].join("\n")
    )
    .join("\n\n");
}

const TREND_ALIGNMENT_STOP_WORDS = new Set([
  "about",
  "across",
  "after",
  "ahead",
  "beauty",
  "brands",
  "care",
  "consumer",
  "customers",
  "decor",
  "design",
  "festival",
  "fresh",
  "glow",
  "glowing",
  "home",
  "homes",
  "inclusive",
  "innovation",
  "innovations",
  "living",
  "market",
  "more",
  "natural",
  "practice",
  "practices",
  "preparation",
  "preparations",
  "refresh",
  "retail",
  "retailer",
  "retailers",
  "seasonal",
  "section",
  "season",
  "signal",
  "signals",
  "style",
  "sustainable",
  "trend",
  "trends",
  "wedding",
  "with",
]);

const CANDIDATE_ALIGNMENT_GENERIC_TOKENS = new Set([
  "beauty",
  "brand",
  "brands",
  "care",
  "clinical",
  "consumer",
  "consumers",
  "formula",
  "formulas",
  "ingredient",
  "ingredients",
  "innovation",
  "innovations",
  "makeup",
  "market",
  "markets",
  "retail",
  "retailer",
  "retailers",
  "science",
  "signal",
  "signals",
  "skin",
  "skincare",
  "trend",
  "trends",
  "wellness",
]);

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
  } else if (
    (token.endsWith("ed") || token.endsWith("es")) &&
    token.length > 4
  ) {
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
  return [
    ...new Set(
      normalizeAlignmentText(text)
        .split(" ")
        .map((token) => normalizeAlignmentToken(token))
        .filter(
          (token) =>
            token.length >= 4 && !TREND_ALIGNMENT_STOP_WORDS.has(token)
        )
    ),
  ];
}

function extractTrendAlignmentTokens(trend: HomeTrend): string[] {
  const combined = [
    trend.title,
    trend.description,
    trend.badge,
    trend.quote,
    trend.whyItMatters,
    trend.notesForDeepDive,
    ...(trend.retailerLens || []).flatMap((entry) => [entry.retailer, entry.angle]),
  ]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .join(" ");

  return extractAlignmentTokensFromText(combined);
}

function extractTrendTitleAlignmentTokens(trend: HomeTrend): string[] {
  return extractAlignmentTokensFromText(trend.title || "");
}

function getCandidateAlignmentStats(
  candidate: z.infer<typeof TrendCandidateSchema>,
  article: Pick<EvidenceArticleRecord, "title" | "description" | "body" | "articleUrl">
): {
  score: number;
  titlePhraseMatches: number;
  phraseMatches: number;
  coreTokenMatches: number;
  titleTokenMatches: number;
} {
  const title = normalizeAlignmentText(article.title || "");
  const description = normalizeAlignmentText(article.description || "");
  const body = normalizeAlignmentText(article.body || "");
  let urlPath = "";
  try {
    urlPath = normalizeAlignmentText(
      new URL(article.articleUrl || "").pathname.replace(/\//g, " ")
    );
  } catch {
    urlPath = normalizeAlignmentText(article.articleUrl || "");
  }

  const phraseTerms = [
    candidate.title,
    ...candidate.keywords,
  ]
    .map((value) => normalizeAlignmentText(value || ""))
    .filter((value) => value.length >= 6);
  const coreTokens = [
    ...new Set(
      extractAlignmentTokensFromText(
        [candidate.title, ...candidate.keywords, candidate.angle]
          .filter(Boolean)
          .join(" ")
      ).filter((token) => !CANDIDATE_ALIGNMENT_GENERIC_TOKENS.has(token))
    ),
  ];

  let score = 0;
  let titlePhraseMatches = 0;
  let phraseMatches = 0;
  let coreTokenMatches = 0;
  let titleTokenMatches = 0;

  for (const phrase of phraseTerms) {
    if (title.includes(phrase)) {
      score += 14;
      titlePhraseMatches += 1;
      phraseMatches += 1;
      continue;
    }
    if (description.includes(phrase)) {
      score += 10;
      phraseMatches += 1;
      continue;
    }
    if (body.includes(phrase)) {
      score += 6;
      phraseMatches += 1;
      continue;
    }
    if (urlPath.includes(phrase)) {
      score += 5;
      phraseMatches += 1;
    }
  }

  for (const token of coreTokens) {
    if (title.includes(token)) {
      score += 7;
      coreTokenMatches += 1;
      titleTokenMatches += 1;
      continue;
    }
    if (description.includes(token)) {
      score += 5;
      coreTokenMatches += 1;
      continue;
    }
    if (body.includes(token)) {
      score += 3;
      coreTokenMatches += 1;
      continue;
    }
    if (urlPath.includes(token)) {
      score += 2;
      coreTokenMatches += 1;
    }
  }

  if (phraseMatches === 0 && coreTokenMatches === 0) {
    score -= 40;
  } else if (titlePhraseMatches === 0 && titleTokenMatches === 0) {
    score -= 8;
  }

  return {
    score,
    titlePhraseMatches,
    phraseMatches,
    coreTokenMatches,
    titleTokenMatches,
  };
}

function isStrongCandidateArticleMatch(
  candidate: z.infer<typeof TrendCandidateSchema>,
  article: Pick<EvidenceArticleRecord, "title" | "description" | "body" | "articleUrl">,
  minimumScore = 8
): boolean {
  const stats = getCandidateAlignmentStats(candidate, article);
  if (stats.score < minimumScore) {
    return false;
  }
  return (
    stats.titlePhraseMatches >= 1 ||
    stats.coreTokenMatches >= 2 ||
    (stats.phraseMatches >= 1 && stats.titleTokenMatches >= 1)
  );
}

function scoreTrendArticleAlignment(
  trend: HomeTrend,
  article: Pick<EvidenceArticleRecord, "title" | "description" | "body" | "articleUrl">
): number {
  const title = normalizeAlignmentText(article.title || "");
  const description = normalizeAlignmentText(article.description || "");
  const body = normalizeAlignmentText(article.body || "");
  let urlPath = "";
  try {
    urlPath = normalizeAlignmentText(
      new URL(article.articleUrl || "").pathname.replace(/\//g, " ")
    );
  } catch {
    urlPath = normalizeAlignmentText(article.articleUrl || "");
  }

  const phraseTerms = [
    normalizeAlignmentText(trend.title || ""),
    ...(trend.badge ? [normalizeAlignmentText(trend.badge)] : []),
  ].filter((phrase) => phrase.length >= 6);
  const tokens = extractTrendAlignmentTokens(trend).filter(
    (token) => !CANDIDATE_ALIGNMENT_GENERIC_TOKENS.has(token)
  );
  if (tokens.length === 0 && phraseTerms.length === 0) {
    return 0;
  }

  let score = 0;
  let phraseMatches = 0;
  let titleTokenMatches = 0;
  let tokenMatches = 0;

  for (const phrase of phraseTerms) {
    if (title.includes(phrase)) {
      score += 14;
      phraseMatches += 1;
      continue;
    }
    if (description.includes(phrase)) {
      score += 9;
      phraseMatches += 1;
      continue;
    }
    if (body.includes(phrase)) {
      score += 5;
      phraseMatches += 1;
      continue;
    }
    if (urlPath.includes(phrase)) {
      score += 4;
      phraseMatches += 1;
    }
  }

  for (const token of tokens) {
    if (title.includes(token)) {
      score += 7;
      tokenMatches += 1;
      titleTokenMatches += 1;
      continue;
    }
    if (description.includes(token)) {
      score += 5;
      tokenMatches += 1;
      continue;
    }
    if (body.includes(token)) {
      score += 3;
      tokenMatches += 1;
      continue;
    }
    if (urlPath.includes(token)) {
      score += 2;
      tokenMatches += 1;
    }
  }

  if (phraseMatches === 0 && tokenMatches === 0) {
    score -= 40;
  } else if (phraseMatches === 0 && titleTokenMatches === 0) {
    score -= 8;
  }

  return score;
}

function scoreTrendTitleArticleAlignment(
  trend: HomeTrend,
  article: Pick<EvidenceArticleRecord, "title" | "description" | "body" | "articleUrl">
): number {
  const titleTokens = extractTrendTitleAlignmentTokens(trend);
  if (titleTokens.length === 0) {
    return 0;
  }
  const articleTitle = normalizeAlignmentText(article.title || "");
  let urlPath = "";
  try {
    urlPath = normalizeAlignmentText(
      new URL(article.articleUrl || "").pathname.replace(/\//g, " ")
    );
  } catch {
    urlPath = normalizeAlignmentText(article.articleUrl || "");
  }

  return titleTokens.reduce((score, token) => {
    if (articleTitle.includes(token)) {
      return score + 7;
    }
    if (urlPath.includes(token)) {
      return score + 2;
    }
    return score;
  }, 0);
}

function getTrendAlignmentIssues(
  trend: HomeTrend,
  articles: EvidenceArticleRecord[]
): string[] {
  const tokens = extractTrendAlignmentTokens(trend);
  const titleTokens = extractTrendTitleAlignmentTokens(trend);
  if (tokens.length === 0 && titleTokens.length === 0) {
    return [];
  }

  const scores = articles
    .map((article) => ({
      article,
      score: scoreTrendArticleAlignment(trend, article),
    }))
    .sort((a, b) => b.score - a.score);
  const titleScores = titleTokens.length
    ? articles
        .map((article) => ({
          article,
          score: scoreTrendArticleAlignment(
            {
              ...trend,
              description: "",
              badge: "",
              quote: "",
              whyItMatters: "",
              notesForDeepDive: "",
              retailerLens: [],
            },
            article
          ),
        }))
        .sort((a, b) => b.score - a.score)
    : [];

  const alignedCount = scores.filter((entry) => entry.score >= 5).length;
  const topScore = scores[0]?.score || 0;
  const secondScore = scores[1]?.score || 0;
  const primaryScore = scores.find(
    (entry) => entry.article.articleUrl === trend.sourceUrl
  )?.score || 0;
  const titleAlignedCount = titleScores.filter((entry) => entry.score >= 5).length;
  const primaryTitleScore = titleScores.find(
    (entry) => entry.article.articleUrl === trend.sourceUrl
  )?.score || 0;

  const issues: string[] = [];
  if (topScore < 5 || secondScore < 3 || alignedCount < 2) {
    issues.push("trend language is not well supported by at least 2 aligned evidence articles");
  }
  if (primaryScore < 3) {
    issues.push("primary source article is weakly aligned to the trend language");
  }
  if (titleTokens.length > 0 && (titleAlignedCount < 1 || primaryTitleScore < 3)) {
    issues.push("trend title is not directly supported by the primary evidence");
  }

  return issues;
}

function dedupeArticlesById(records: EvidenceArticleRecord[]): EvidenceArticleRecord[] {
  const seen = new Set<number>();
  const seenUrls = new Set<string>();
  const out: EvidenceArticleRecord[] = [];
  for (const record of records) {
    const urlKey = getCanonicalUrlKey(record.articleUrl);
    if (seen.has(record.id) || (urlKey && seenUrls.has(urlKey))) {
      continue;
    }
    seen.add(record.id);
    if (urlKey) {
      seenUrls.add(urlKey);
    }
    out.push(record);
  }
  return out;
}

function getCitationDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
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

function dedupeUrls(urls: string[], limit?: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  for (const url of urls) {
    const key = getCanonicalUrlKey(url);
    if (!url || (key && seen.has(key))) {
      continue;
    }
    if (key) {
      seen.add(key);
    }
    out.push(url);
    if (limit && out.length >= limit) {
      break;
    }
  }

  return out;
}

function ensureDistinctSourceArticles(
  selectedArticles: EvidenceArticleRecord[],
  candidatePool: EvidenceArticleRecord[],
  minimumDistinctSources: number,
  maxCount: number
): EvidenceArticleRecord[] {
  const next = dedupeArticlesById(selectedArticles);
  const sourceSeen = new Set(
    next.map((article) => article.sourceName.toLowerCase()).filter(Boolean)
  );
  if (sourceSeen.size >= minimumDistinctSources) {
    return next.slice(0, maxCount);
  }

  for (const article of candidatePool) {
    if (next.some((existing) => existing.id === article.id)) {
      continue;
    }
    const sourceKey = article.sourceName.toLowerCase();
    if (sourceSeen.has(sourceKey)) {
      continue;
    }
    next.push(article);
    sourceSeen.add(sourceKey);
    if (
      next.length >= maxCount ||
      sourceSeen.size >= minimumDistinctSources
    ) {
      break;
    }
  }

  return next.slice(0, maxCount);
}

function ensureDistinctDomainArticles(
  selectedArticles: EvidenceArticleRecord[],
  candidatePool: EvidenceArticleRecord[],
  minimumDistinctDomains: number,
  maxCount: number
): EvidenceArticleRecord[] {
  const next = dedupeArticlesById(selectedArticles);
  const domainSeen = new Set(
    next
      .map((article) => getCitationDomain(article.articleUrl))
      .filter(Boolean)
  );
  if (domainSeen.size >= minimumDistinctDomains) {
    return next.slice(0, maxCount);
  }

  for (const article of candidatePool) {
    if (next.some((existing) => existing.id === article.id)) {
      continue;
    }
    const domain = getCitationDomain(article.articleUrl);
    if (!domain || domainSeen.has(domain)) {
      continue;
    }
    next.push(article);
    domainSeen.add(domain);
    if (
      next.length >= maxCount ||
      domainSeen.size >= minimumDistinctDomains
    ) {
      break;
    }
  }

  return next.slice(0, maxCount);
}

function isArticleSpecificLowSignalImage(
  article: Pick<EvidenceArticleRecord, "effectiveDate" | "articleUrl">,
  imageUrl: string
): boolean {
  const lowered = imageUrl.toLowerCase();
  if (/(author|speaker|headshot|portrait|avatar)/.test(lowered)) {
    return true;
  }

  const effectiveYear = Number.parseInt(article.effectiveDate.slice(0, 4), 10);
  const urlYearMatch = lowered.match(/\/(20\d{2})\//);
  if (effectiveYear && urlYearMatch) {
    const imageYear = Number.parseInt(urlYearMatch[1], 10);
    if (Number.isFinite(imageYear) && Math.abs(effectiveYear - imageYear) >= 3) {
      return true;
    }
  }

  try {
    const pathname = new URL(imageUrl).pathname.toLowerCase();
    if (/(author|speaker|headshot|portrait|avatar)/.test(pathname)) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

function getArticleHasUsableImage(article: EvidenceArticleRecord): boolean {
  return (article.imageUrls || []).some(
    (imageUrl) =>
      !isUnusableTrendImageCandidate(imageUrl, article.articleUrl) &&
      !isArticleSpecificLowSignalImage(article, imageUrl)
  );
}

function getArticleBestUsableImage(
  article: EvidenceArticleRecord,
  usedImageKeys?: Set<string>
): TrendImage | null {
  for (const imageUrl of article.imageUrls || []) {
    if (
      isUnusableTrendImageCandidate(imageUrl, article.articleUrl) ||
      isArticleSpecificLowSignalImage(article, imageUrl)
    ) {
      continue;
    }
    const imageKey = getImageIdentityKey(imageUrl);
    if (usedImageKeys && imageKey && usedImageKeys.has(imageKey)) {
      continue;
    }
    return {
      imageUrl,
      originUrl: article.articleUrl,
      provider: "scraped",
    };
  }

  if (!usedImageKeys) {
    for (const imageUrl of article.imageUrls || []) {
      if (
        isUnusableTrendImageCandidate(imageUrl, article.articleUrl) ||
        isArticleSpecificLowSignalImage(article, imageUrl)
      ) {
        continue;
      }
      return {
        imageUrl,
        originUrl: article.articleUrl,
        provider: "scraped",
      };
    }
  }

  return null;
}

function getCanonicalSourceLabel(
  fallbackSource: string,
  articleUrl?: string
): string {
  return (
    (articleUrl ? deriveSourceLabelFromUrl(articleUrl) : null) ||
    fallbackSource
  );
}

function selectDiverseEvidenceRecords(
  records: EvidenceArticleRecord[],
  limit: number
): EvidenceArticleRecord[] {
  const deduped = dedupeArticlesById(records);
  const byPriority = [...deduped].sort((a, b) => {
    if (a.relevanceScore !== b.relevanceScore) {
      return b.relevanceScore - a.relevanceScore;
    }
    if (a.weight !== b.weight) {
      return b.weight - a.weight;
    }
    return b.effectiveDateUnix - a.effectiveDateUnix;
  });

  const selected: EvidenceArticleRecord[] = [];
  const seenIds = new Set<number>();
  const seenDomains = new Set<string>();
  const seenSources = new Set<string>();

  for (const record of byPriority) {
    const domain = getCitationDomain(record.articleUrl);
    const sourceKey = record.sourceName.toLowerCase();
    if (seenIds.has(record.id) || seenDomains.has(domain) || seenSources.has(sourceKey)) {
      continue;
    }
    selected.push(record);
    seenIds.add(record.id);
    if (domain) {
      seenDomains.add(domain);
    }
    seenSources.add(sourceKey);
    if (selected.length >= limit) {
      return selected;
    }
  }

  for (const record of byPriority) {
    if (seenIds.has(record.id)) {
      continue;
    }
    selected.push(record);
    seenIds.add(record.id);
    if (selected.length >= limit) {
      return selected;
    }
  }

  return selected;
}

function selectTrendImages(articles: EvidenceArticleRecord[]): TrendImage[] {
  const seen = new Set<string>();
  const out: TrendImage[] = [];
  for (const article of articles) {
    for (const imageUrl of article.imageUrls || []) {
      const key = `${article.articleUrl}::${imageUrl}`;
      if (
        seen.has(key) ||
        isUnusableTrendImageCandidate(imageUrl, article.articleUrl) ||
        isArticleSpecificLowSignalImage(article, imageUrl)
      ) {
        continue;
      }
      seen.add(key);
      out.push({
        imageUrl,
        originUrl: article.articleUrl,
        provider: "scraped",
      });
      if (out.length >= 6) {
        return out;
      }
    }
  }
  return out;
}

function getDistinctSourceCount(
  articles: Pick<EvidenceArticleRecord, "sourceName">[]
): number {
  return new Set(
    articles
      .map((article) => article.sourceName.toLowerCase())
      .filter(Boolean)
  ).size;
}

function getDistinctDomainCount(
  articles: Pick<EvidenceArticleRecord, "articleUrl">[]
): number {
  return new Set(
    articles
      .map((article) => getCitationDomain(article.articleUrl))
      .filter(Boolean)
  ).size;
}

function hasSuspiciousBeautyCitationPath(url: string): boolean {
  const lowered = String(url || "").toLowerCase();
  return /\/fashion\/|\/maison\/|\/interior|\/architecture|\/celebrity\/|health-fitness|manhattan-home|house-tour|garden/.test(
    lowered
  );
}

function getCandidatePreferredSourceKey(
  candidate: z.infer<typeof TrendCandidateSchema>,
  articles: EvidenceArticleRecord[]
): string {
  const best = [...articles].sort((a, b) => {
    const aScore = scoreCandidateArticleAlignment(candidate, a);
    const bScore = scoreCandidateArticleAlignment(candidate, b);
    if (aScore !== bScore) {
      return bScore - aScore;
    }
    return b.relevanceScore - a.relevanceScore;
  })[0];
  return best?.sourceName.toLowerCase() || "";
}

function scoreEvidencePackQuality(
  candidate: z.infer<typeof TrendCandidateSchema>,
  articles: EvidenceArticleRecord[]
): number {
  const strongMatches = articles.filter((article) =>
    isStrongCandidateArticleMatch(candidate, article)
  ).length;
  const distinctSources = getDistinctSourceCount(articles);
  const distinctDomains = getDistinctDomainCount(articles);
  const topAlignment = articles.reduce(
    (max, article) => Math.max(max, scoreCandidateArticleAlignment(candidate, article)),
    0
  );
  const thinPackPenalty = articles.length < 3 ? (3 - articles.length) * 48 : 0;
  const sourcePenalty = distinctSources < 2 ? 72 : 0;
  const domainPenalty = distinctDomains < 2 ? 64 : 0;

  return (
    strongMatches * 24 +
    distinctSources * 20 +
    distinctDomains * 14 +
    topAlignment +
    articles.length * 3 -
    thinPackPenalty -
    sourcePenalty -
    domainPenalty
  );
}

function meetsMinimumEvidencePackQuality(
  candidate: z.infer<typeof TrendCandidateSchema>,
  articles: EvidenceArticleRecord[]
): boolean {
  const strongMatches = articles.filter((article) =>
    isStrongCandidateArticleMatch(candidate, article)
  ).length;
  return (
    articles.length >= 3 &&
    strongMatches >= 2 &&
    getDistinctSourceCount(articles) >= 2 &&
    getDistinctDomainCount(articles) >= 2
  );
}

function selectFinalCandidateSet(
  candidates: z.infer<typeof TrendCandidateSchema>[],
  evidencePacks: EvidenceArticleRecord[][],
  targetCount = 6
): {
  candidates: z.infer<typeof TrendCandidateSchema>[];
  evidencePacks: EvidenceArticleRecord[][];
} {
  const remaining = candidates.map((candidate, index) => ({
    candidate,
    evidencePack: evidencePacks[index] || [],
    preferredSourceKey: getCandidatePreferredSourceKey(
      candidate,
      evidencePacks[index] || []
    ),
    quality: scoreEvidencePackQuality(candidate, evidencePacks[index] || []),
  }));
  const pool =
    remaining.filter((entry) =>
      meetsMinimumEvidencePackQuality(entry.candidate, entry.evidencePack)
    ).length >= targetCount
      ? remaining.filter((entry) =>
          meetsMinimumEvidencePackQuality(entry.candidate, entry.evidencePack)
        )
      : remaining;
  const selected: typeof remaining = [];
  const sourceCounts = new Map<string, number>();
  const minimumUniquePreferredSources = Math.min(4, targetCount);

  while (selected.length < targetCount && pool.length > 0) {
    pool.sort((a, b) => {
      const uniqueSourcesSelected = new Set(
        selected
          .map((entry) => entry.preferredSourceKey)
          .filter(Boolean)
      ).size;
      const aExistingCount = a.preferredSourceKey
        ? (sourceCounts.get(a.preferredSourceKey) || 0)
        : 0;
      const bExistingCount = b.preferredSourceKey
        ? (sourceCounts.get(b.preferredSourceKey) || 0)
        : 0;
      const needsMoreUniqueSources =
        uniqueSourcesSelected < minimumUniquePreferredSources;
      const aPenalty =
        aExistingCount * 72 +
        (needsMoreUniqueSources && aExistingCount > 0 ? 96 : 0);
      const bPenalty =
        bExistingCount * 72 +
        (needsMoreUniqueSources && bExistingCount > 0 ? 96 : 0);
      const aBonus =
        needsMoreUniqueSources && a.preferredSourceKey && aExistingCount === 0
          ? 48
          : 0;
      const bBonus =
        needsMoreUniqueSources && b.preferredSourceKey && bExistingCount === 0
          ? 48
          : 0;
      return (b.quality - bPenalty + bBonus) - (a.quality - aPenalty + aBonus);
    });

    const next = pool.shift();
    if (!next) {
      break;
    }
    selected.push(next);
    if (next.preferredSourceKey) {
      sourceCounts.set(
        next.preferredSourceKey,
        (sourceCounts.get(next.preferredSourceKey) || 0) + 1
      );
    }
  }

  return {
    candidates: selected.map((entry) => entry.candidate),
    evidencePacks: selected.map((entry) => entry.evidencePack),
  };
}

function getGroundedValidationIssueScore(issues: string[]): number {
  return issues.reduce((score, issue) => {
    if (issue.includes("trend title is not directly supported")) {
      return score + 5;
    }
    if (issue.includes("primary image")) {
      return score + 4;
    }
    if (issue.includes("source label")) {
      return score + 4;
    }
    if (issue.includes("must cite")) {
      return score + 3;
    }
    if (issue.includes("concentrated")) {
      return score + 2;
    }
    return score + 1;
  }, 0);
}

function formatEvidencePacks(
  candidates: z.infer<typeof TrendCandidateSchema>[],
  evidencePacks: EvidenceArticleRecord[][]
): string {
  return candidates
    .map((candidate, index) => {
      const articles = evidencePacks[index] || [];
      return [
        `TREND ${index + 1}: ${candidate.title}`,
        `Angle: ${candidate.angle}`,
        `Keywords: ${candidate.keywords.join(", ")}`,
        "Evidence:",
        ...articles.map((article) =>
          [
            `- Source: ${article.sourceName}`,
            `  Date: ${article.effectiveDate.slice(0, 10)}`,
            `  URL: ${article.articleUrl}`,
            `  Title: ${article.title}`,
            `  Description: ${article.description || "n/a"}`,
            `  Snippet: ${extractRelevantSnippet(article, candidate.keywords)}`,
            `  Images: ${(article.imageUrls || []).slice(0, 3).join(", ") || "none"}`,
          ].join("\n")
        ),
      ].join("\n");
    })
    .join("\n\n");
}

function fallbackSlug(value: string, index: number): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return slug || `trend-${index + 1}`;
}

function scoreMetadataMatch(
  article: Awaited<ReturnType<typeof getFilteredArticleMetadata>>[number],
  terms: string[]
): number {
  const title = normalizeAlignmentText(article.title || "");
  const description = normalizeAlignmentText(article.description || "");
  let urlPath = "";
  try {
    urlPath = normalizeAlignmentText(
      new URL(article.articleUrl || "").pathname.replace(/\//g, " ")
    );
  } catch {
    urlPath = normalizeAlignmentText(article.articleUrl || "");
  }

  const phraseTerms = [
    ...new Set(
      terms
        .map((term) => normalizeAlignmentText(term))
        .filter((term) => term.length >= 4)
    ),
  ];
  const tokenTerms = extractAlignmentTokensFromText(terms.join(" "));

  let phraseMatches = 0;
  let tokenMatches = 0;
  let score = article.relevanceScore + article.weight * 2;

  for (const phrase of phraseTerms) {
    if (title.includes(phrase)) {
      phraseMatches += 1;
      score += 8;
      continue;
    }
    if (description.includes(phrase)) {
      phraseMatches += 1;
      score += 6;
      continue;
    }
    if (urlPath.includes(phrase)) {
      phraseMatches += 1;
      score += 4;
    }
  }

  for (const token of tokenTerms) {
    if (title.includes(token)) {
      tokenMatches += 1;
      score += 5;
      continue;
    }
    if (description.includes(token)) {
      tokenMatches += 1;
      score += 3;
      continue;
    }
    if (urlPath.includes(token)) {
      tokenMatches += 1;
      score += 2;
    }
  }

  if (phraseMatches === 0 && tokenMatches === 0) {
    score -= 36;
  } else if (phraseMatches === 0 && tokenMatches < 2) {
    score -= 10;
  }

  return score;
}

function scoreCandidateArticleAlignment(
  candidate: z.infer<typeof TrendCandidateSchema>,
  article: Pick<EvidenceArticleRecord, "title" | "description" | "body" | "articleUrl">
): number {
  return getCandidateAlignmentStats(candidate, article).score;
}

function repairTrendCandidates(
  candidates: z.infer<typeof TrendCandidateSchema>[],
  metadataArticles: Awaited<ReturnType<typeof getFilteredArticleMetadata>>,
  policy: TrendGenerationPolicy
): z.infer<typeof TrendCandidateSchema>[] {
  const metadataById = new Map(metadataArticles.map((article) => [article.id, article]));
  const maxSupportCount = Math.max(policy.initialEvidencePerTrend, 6);
  const usedArticleCounts = new Map<number, number>();
  const usedSourceCounts = new Map<string, number>();

  return candidates.map((candidate) => {
    const rankingTerms = [
      candidate.title,
      candidate.angle,
      ...candidate.keywords,
    ].filter(Boolean);
    const supportThreshold = Math.max(6, (policy.minimumRelevanceScore ?? 0) - 2);
    const initialSupportingIds = [
      ...new Set(
        candidate.supportingArticleIds.filter((articleId) => {
          const article = metadataById.get(articleId);
          return (
            article &&
            scoreMetadataMatch(article, rankingTerms) >= supportThreshold
          );
        })
      ),
    ];
    const rankedMetadata = metadataArticles
      .map((article) => ({
        articleId: article.id,
        sourceName: article.sourceName,
        score:
          scoreMetadataMatch(article, rankingTerms) -
          (usedArticleCounts.get(article.id) || 0) * 16 -
          (usedSourceCounts.get(article.sourceName.toLowerCase()) || 0) * 8,
      }))
      .sort((a, b) => b.score - a.score);

    const sourceSeen = new Set(
      initialSupportingIds.map(
        (articleId) => metadataById.get(articleId)?.sourceName.toLowerCase() || ""
      )
    );
    const repairedSupportingIds = [...initialSupportingIds];
    for (const ranked of rankedMetadata) {
      if (repairedSupportingIds.includes(ranked.articleId)) {
        sourceSeen.add(ranked.sourceName.toLowerCase());
        continue;
      }

      const normalizedSource = ranked.sourceName.toLowerCase();
      if (
        sourceSeen.has(normalizedSource) &&
        repairedSupportingIds.length >= Math.max(2, Math.ceil(maxSupportCount / 2))
      ) {
        continue;
      }
      if (ranked.score < supportThreshold && repairedSupportingIds.length >= 2) {
        continue;
      }

      repairedSupportingIds.push(ranked.articleId);
      sourceSeen.add(normalizedSource);
      if (repairedSupportingIds.length >= maxSupportCount) {
        break;
      }
    }

    if (sourceSeen.size < 2) {
      for (const ranked of rankedMetadata) {
        if (repairedSupportingIds.includes(ranked.articleId)) {
          continue;
        }
        const normalizedSource = ranked.sourceName.toLowerCase();
        if (sourceSeen.has(normalizedSource)) {
          continue;
        }
        repairedSupportingIds.push(ranked.articleId);
        sourceSeen.add(normalizedSource);
        if (
          sourceSeen.size >= 2 ||
          repairedSupportingIds.length >= maxSupportCount
        ) {
          break;
        }
      }
    }

    for (const articleId of repairedSupportingIds.slice(0, maxSupportCount)) {
      const article = metadataById.get(articleId);
      if (!article) {
        continue;
      }
      usedArticleCounts.set(articleId, (usedArticleCounts.get(articleId) || 0) + 1);
      const sourceKey = article.sourceName.toLowerCase();
      usedSourceCounts.set(sourceKey, (usedSourceCounts.get(sourceKey) || 0) + 1);
    }

    return {
      ...candidate,
      supportingArticleIds: repairedSupportingIds.slice(0, maxSupportCount),
    };
  });
}

function getDistinctSourceCountForIds(
  ids: number[],
  metadataById: Map<number, Awaited<ReturnType<typeof getFilteredArticleMetadata>>[number]>
): number {
  return new Set(
    ids
      .map((articleId) => metadataById.get(articleId)?.sourceName.toLowerCase() || "")
      .filter(Boolean)
  ).size;
}

function formatTrendCandidateSeed(
  candidates: z.infer<typeof TrendCandidateSchema>[],
  metadataById: Map<number, Awaited<ReturnType<typeof getFilteredArticleMetadata>>[number]>
): string {
  return candidates
    .map((candidate, index) => {
      const supportLines = candidate.supportingArticleIds.map((articleId) => {
        const article = metadataById.get(articleId);
        return article
          ? `  - ${articleId} | ${article.sourceName} | ${article.title} | ${article.articleUrl}`
          : `  - ${articleId} | missing`;
      });
      return [
        `Candidate ${index + 1}: ${candidate.title}`,
        `Angle: ${candidate.angle}`,
        `Keywords: ${candidate.keywords.join(", ")}`,
        "Current support:",
        ...supportLines,
      ].join("\n");
    })
    .join("\n\n");
}

async function expandTrendCandidatesWithLLM(
  candidates: z.infer<typeof TrendCandidateSchema>[],
  metadataArticles: Awaited<ReturnType<typeof getFilteredArticleMetadata>>,
  options: Pick<
    GroundedHubGenerationOptions,
    | "model"
    | "temperature"
    | "apiMode"
    | "reasoningEffort"
    | "sectionDescription"
    | "extraInstructions"
  >,
  variantInstructions: { discovery: string }
): Promise<z.infer<typeof TrendCandidateSchema>[]> {
  const metadataById = new Map(metadataArticles.map((article) => [article.id, article]));
  const systemPrompt = `You are expanding and verifying article support sets for existing trend candidates.

Only use the article metadata provided. Preserve candidate order. Keep the candidate title, angle, and keywords tightly grounded in the evidence.

Rules:
- For each candidate, return a richer support list, usually 6-12 supportingArticleIds when the corpus allows it.
- Every candidate must keep at least 2 distinct supporting sources. Prefer 3+ distinct sources when the evidence allows it.
- Do not include weakly related business, celebrity, funding, or generic market articles just because they share a token.
- Prefer support IDs that directly corroborate the trend language, not merely the wider category.
- If the current candidate title is too broad, tighten it to the most literal title that is still supported by the metadata.
- Use only article IDs that exist in the metadata universe.
- ${variantInstructions.discovery}
- ${options.extraInstructions}

Return valid json: { "trendCandidates": [{ "title": string, "angle": string, "keywords": string[], "supportingArticleIds": number[] }] }`;

  const userPrompt = `Section: ${options.sectionDescription}
Task: expand and verify support for the trend candidates below.

Current candidates:
${formatTrendCandidateSeed(candidates, metadataById)}

Metadata universe:
${formatMetadataUniverse(metadataArticles)}`;

  const raw = await generateStructuredJSON<unknown>({
    model: options.model,
    temperature: Math.min(options.temperature, 0.2),
    apiMode: options.apiMode,
    reasoningEffort: options.reasoningEffort,
    systemPrompt,
    userPrompt,
    maxTokens: 10000,
  });

  return TrendDiscoverySchema.parse(raw).trendCandidates;
}

function formatEvidenceSelectionCandidates(
  candidate: z.infer<typeof TrendCandidateSchema>,
  articles: EvidenceArticleRecord[]
): string {
  return articles
    .map((article) =>
      [
        `ID: ${article.id}`,
        `Source: ${article.sourceName}`,
        `Date: ${article.effectiveDate.slice(0, 10)}`,
        `URL: ${article.articleUrl}`,
        `Title: ${article.title}`,
        `Description: ${article.description || "n/a"}`,
        `Snippet: ${extractRelevantSnippet(article, [
          candidate.title,
          candidate.angle,
          ...candidate.keywords,
        ])}`,
        `UsableImageCount: ${(article.imageUrls || []).filter(
          (imageUrl) => !isUnusableTrendImageCandidate(imageUrl, article.articleUrl)
        ).length}`,
      ].join("\n")
    )
    .join("\n\n");
}

async function curateEvidencePackWithLLM(
  candidate: z.infer<typeof TrendCandidateSchema>,
  shortlistArticles: EvidenceArticleRecord[],
  options: Pick<
    GroundedHubGenerationOptions,
    | "model"
    | "temperature"
    | "apiMode"
    | "reasoningEffort"
    | "sectionDescription"
    | "extraInstructions"
  >
): Promise<number[]> {
  if (shortlistArticles.length < 2) {
    return shortlistArticles.map((article) => article.id);
  }

  const systemPrompt = `You are selecting the final corroborating evidence pack for one grounded trend candidate.

Only use the shortlisted full-article evidence below.

Rules:
- Return 4-6 selectedArticleIds when the shortlist allows it.
- The chosen set must include at least 2 distinct sources.
- Prefer 3+ distinct sources if those articles genuinely support the trend.
- Reject tangential business, retailer, funding, celebrity, or generic category articles that do not directly support the trend.
- Prefer evidence that would make the trend title, source label, citations, and images all make sense together on a client-facing dashboard card.
- Do not pick an article just because it mentions one keyword; it must genuinely support the full trend.
- Use only article IDs from the shortlist.

Return valid json: { "selectedArticleIds": number[] }`;

  const userPrompt = `Section: ${options.sectionDescription}
Candidate title: ${candidate.title}
Candidate angle: ${candidate.angle}
Candidate keywords: ${candidate.keywords.join(", ")}

Shortlisted evidence:
${formatEvidenceSelectionCandidates(candidate, shortlistArticles)}`;

  const raw = await generateStructuredJSON<unknown>({
    model: options.model,
    temperature: Math.min(options.temperature, 0.1),
    apiMode: options.apiMode,
    reasoningEffort: options.reasoningEffort,
    systemPrompt,
    userPrompt,
    maxTokens: 2500,
  });

  const parsed = EvidenceSelectionSchema.parse(raw);
  const allowedIds = new Set(shortlistArticles.map((article) => article.id));
  return [...new Set(parsed.selectedArticleIds.filter((articleId) => allowedIds.has(articleId)))];
}

async function validateGroundedTrend(
  trend: HomeTrend,
  sourceCategory: "home" | "beauty",
  evidenceArticles: EvidenceArticleRecord[],
  policy: Pick<TrendGenerationPolicy, "minCitationsPerTrend">
): Promise<string[]> {
  const issues: string[] = [];
  const citationUrls = trend.citationUrls || [];

  if ((trend.citationUrls?.length || 0) < policy.minCitationsPerTrend) {
    issues.push(`must have at least ${policy.minCitationsPerTrend} citation URLs`);
  }

  const uniqueDomains = new Set(
    citationUrls
      .map((url) => {
        try {
          return new URL(url).hostname.replace(/^www\./, "");
        } catch {
          return "";
        }
      })
      .filter(Boolean)
  );
  if (uniqueDomains.size < 2) {
    issues.push("must cite at least 2 domains");
  }

  if (!trend.sourceUrl || !isApprovedSourceUrl(sourceCategory, trend.sourceUrl)) {
    issues.push("primary source URL must be approved");
  }
  if (
    sourceCategory === "beauty" &&
    trend.sourceUrl &&
    hasSuspiciousBeautyCitationPath(trend.sourceUrl)
  ) {
    issues.push("primary source URL path is off-brief for Beauty");
  }

  if ((trend.alternativeImages?.length || 0) < 2) {
    issues.push("must have at least 2 alternative images");
  }

  if (!trend.imageUrl) {
    issues.push("must have a primary image URL");
  } else if (isUnusableTrendImageCandidate(trend.imageUrl, trend.sourceUrl || "")) {
    issues.push("primary image is low-signal, text-heavy, or promotional");
  }

  if (
    trend.imageUrl &&
    trend.sourceUrl &&
    !((trend.alternativeImages || []).some(
      (image) =>
        image.imageUrl === trend.imageUrl && image.originUrl === trend.sourceUrl
    ))
  ) {
    issues.push("primary image must come from the primary source article");
  }

  if (!(await isApprovedSourceName(sourceCategory, trend.source))) {
    issues.push(`source is not approved: ${trend.source}`);
  } else {
    const allowedDomains = await getApprovedDomainsForSource(
      sourceCategory,
      trend.source
    );
    if (
      allowedDomains.length > 0 &&
      !citationUrls.some((url) =>
        allowedDomains.some((domain) => {
          try {
            const hostname = new URL(url).hostname.replace(/^www\./, "");
            return hostname === domain || hostname.endsWith(`.${domain}`);
          } catch {
            return false;
          }
        })
      )
    ) {
      issues.push("source label is not represented in citations");
    }
  }
  if (/[;,]/.test(trend.source || "")) {
    issues.push("source label must be a single approved source");
  }

  if (sourceCategory === "beauty") {
    const suspiciousCitationUrls = citationUrls.filter(hasSuspiciousBeautyCitationPath);
    if (suspiciousCitationUrls.length > 0) {
      issues.push("citations include Beauty-off-brief URL paths");
    }
  }

  issues.push(...getTrendAlignmentIssues(trend, evidenceArticles));

  return issues;
}

function buildProofSummary(articles: EvidenceArticleRecord[]): HomeTrend["proofSummary"] {
  return articles.slice(0, 3).map((article) => ({
    type: "Editorial proof",
    claim: article.title,
    source: article.sourceName,
    timestamp: article.effectiveDate.slice(0, 10),
  }));
}

function inferHorizon(policy: TrendGenerationPolicy): string {
  if (policy.lookback.unit === "day") {
    return `0-${policy.lookback.value} days`;
  }

  if (policy.lookback.value <= 3) {
    return `0-${policy.lookback.value} months`;
  }

  return `${policy.lookback.value} months`;
}

function getPromptVariantInstructions(
  variant: GroundedPromptVariant,
  sectionId: string
): { discovery: string; final: string } {
  switch (variant) {
    case "cross-source":
      return {
        discovery:
          "Prioritize repeated patterns corroborated by multiple distinct publications. Ignore one-off celebrity, politics, entertainment, or generic news items unless they clearly connect to the section's domain. Keep titles short and literal, using language that appears in source titles or descriptions.",
        final:
          "Write trends only when the evidence shows a repeated cross-source signal. Prefer concrete, domain-specific pattern names over vague aesthetic labels. Keep titles simple, literal, and directly traceable to the evidence language.",
      };
    case "seasonal-signal":
      return {
        discovery:
          sectionId === "point-in-time"
            ? "Prioritize immediate, actionable, seasonal signals tied to the current quarter. Ignore evergreen lifestyle filler and unrelated cultural/news noise. Keep candidate titles short and literal."
            : "Prioritize recent, actionable signals rather than evergreen background coverage. Keep candidate titles short and literal.",
        final:
          sectionId === "point-in-time"
            ? "Frame each trend as a current-quarter signal grounded in real recent coverage. Avoid macro labels if the evidence is really a seasonal or retail moment. Use evidence-faithful titles rather than editorialized headlines."
            : "Keep the output anchored in recent evidence and near-term actions. Use evidence-faithful titles rather than editorialized headlines.",
      };
    case "strict-grounding":
      return {
        discovery:
          "Only surface a candidate when the trend language is traceable to the evidence titles/descriptions. Avoid editorialized label inflation. Titles should be short and literal.",
        final:
          "Use the evidence language precisely. Do not invent premium-sounding but weakly grounded trend names. Prefer concise titles with no subtitle unless the evidence directly supports it.",
      };
    case "baseline":
    default:
      return {
        discovery: "",
        final: "",
      };
  }
}

async function buildTrendEvidencePacks(
  policy: TrendGenerationPolicy,
  candidates: z.infer<typeof TrendCandidateSchema>[],
  metadataArticles: Awaited<ReturnType<typeof getFilteredArticleMetadata>>,
  options: Pick<
    GroundedHubGenerationOptions,
    | "model"
    | "temperature"
    | "apiMode"
    | "reasoningEffort"
    | "sectionDescription"
    | "extraInstructions"
  >
): Promise<EvidenceArticleRecord[][]> {
  const output: EvidenceArticleRecord[][] = [];
  const usedArticleCounts = new Map<number, number>();
  const usedSourceCounts = new Map<string, number>();
  const usedDomainCounts = new Map<string, number>();
  const researchStrategy = resolveGroundedResearchStrategy({
    model: options.model,
    policy,
  });
  const supportMetadataArticles = await getFilteredArticleMetadata(policy, {
    balanceLimit: 0,
    selectionLimit: Math.max(
      policy.articleSelectionLimit *
        Math.max(researchStrategy.searchExpansionLimitMultiplier, 2),
      600
    ),
  });
  const evidenceMetadataPool =
    supportMetadataArticles.length > metadataArticles.length
      ? supportMetadataArticles
      : metadataArticles;

  for (const candidate of candidates) {
    const rankingTerms = [
      candidate.title,
      candidate.angle,
      ...candidate.keywords,
    ].filter(Boolean);
    const rankedMetadata = evidenceMetadataPool
      .map((article) => ({
        ...article,
        score:
          scoreMetadataMatch(article, rankingTerms) -
          (usedArticleCounts.get(article.id) || 0) * 10 -
          (usedSourceCounts.get(article.sourceName.toLowerCase()) || 0) * 14 -
          (usedDomainCounts.get(getCitationDomain(article.articleUrl)) || 0) * 10,
      }))
      .sort((a, b) => {
        if (a.id === b.id) {
          return 0;
        }
        if (candidate.supportingArticleIds.includes(a.id) !== candidate.supportingArticleIds.includes(b.id)) {
          return candidate.supportingArticleIds.includes(a.id) ? -1 : 1;
        }
        if (a.score !== b.score) {
          return b.score - a.score;
        }
        if (a.weight !== b.weight) {
          return b.weight - a.weight;
        }
        return b.effectiveDateUnix - a.effectiveDateUnix;
      });
    const metadataThreshold = Math.max(
      2,
      (policy.minimumRelevanceScore ?? 0) - 2
    );
    const selectedMetadata = rankedMetadata
      .filter(
        (article) =>
          (candidate.supportingArticleIds.includes(article.id) &&
            article.score >= Math.max(6, metadataThreshold - 2)) ||
          article.score >= metadataThreshold
      )
      .slice(0, Math.max(policy.finalEvidencePerTrend * 4, 18));
    const strictSearchResults = await searchArticlesByTerms(
      policy,
      rankingTerms,
      Math.max(
        policy.finalEvidencePerTrend * 3 * researchStrategy.searchExpansionLimitMultiplier,
        18
      ),
      { matchMode: "and" }
    );
    const relaxedSearchResults =
      strictSearchResults.length >= Math.max(6, policy.finalEvidencePerTrend)
        ? []
        : await searchArticlesByTerms(
            policy,
            rankingTerms,
            Math.max(
              policy.finalEvidencePerTrend *
                3 *
                researchStrategy.searchExpansionLimitMultiplier,
              18
            ),
            { matchMode: "or" }
          );
    const searchResults = dedupeArticlesById([
      ...strictSearchResults,
      ...relaxedSearchResults,
    ]);
    const searchById = new Map(searchResults.map((article) => [article.id, article]));
    const fallbackMetadata =
      selectedMetadata.length > 0
        ? selectedMetadata
        : rankedMetadata.slice(0, Math.max(policy.finalEvidencePerTrend * 3, 12));
    const shortlistIds = [
      ...new Set([
        ...fallbackMetadata.map((article) => article.id),
        ...searchResults.map((article) => article.id),
      ]),
    ];
    const hydratedArticles = await getArticlesByIds(
      shortlistIds
    );
    const scoreById = new Map(fallbackMetadata.map((article) => [article.id, article]));
    const candidateArticles = hydratedArticles.map((article) => {
      const metadata = scoreById.get(article.id);
      const searched = searchById.get(article.id);
      return metadata
        ? {
            ...article,
            weight: metadata.weight,
            relevanceScore: metadata.score,
          }
        : searched
          ? searched
          : article;
    });
    const shortlistArticles = selectDiverseEvidenceRecords(
      [...candidateArticles].sort((a, b) => {
        const aScore = scoreCandidateArticleAlignment(candidate, a);
        const bScore = scoreCandidateArticleAlignment(candidate, b);
        if (aScore !== bScore) {
          return bScore - aScore;
        }
        return b.relevanceScore - a.relevanceScore;
      }),
      Math.max(policy.finalEvidencePerTrend * 2, 8)
    );
    const strongShortlistArticles = shortlistArticles.filter((article) =>
      isStrongCandidateArticleMatch(candidate, article)
    );
    let selectedArticles = shortlistArticles;
    try {
      const curatedIds = await curateEvidencePackWithLLM(
        candidate,
        shortlistArticles,
        options
      );
      const curatedSet = new Set(curatedIds);
      const curatedArticles = shortlistArticles.filter((article) =>
        curatedSet.has(article.id)
      );
      const alignedCuratedArticles = curatedArticles.filter((article) =>
        isStrongCandidateArticleMatch(candidate, article)
      );
      if (alignedCuratedArticles.length >= 2) {
        selectedArticles = alignedCuratedArticles;
      } else if (curatedArticles.length >= 2) {
        selectedArticles = curatedArticles;
      }
    } catch {
      // Fall back to deterministic shortlist if LLM curation fails.
    }
    const strongFallback =
      strongShortlistArticles.length > 0 ? strongShortlistArticles : shortlistArticles.filter(
        (article) => scoreCandidateArticleAlignment(candidate, article) >= 8
      );
    if (
      getDistinctSourceCount(selectedArticles) < 2 &&
      getDistinctSourceCount(strongFallback) >= 2
    ) {
      selectedArticles = strongFallback;
    }
    selectedArticles = ensureDistinctSourceArticles(
      selectedArticles,
      strongFallback.length > 0 ? strongFallback : shortlistArticles,
      2,
      Math.max(policy.finalEvidencePerTrend, 4)
    );
    selectedArticles = ensureDistinctDomainArticles(
      selectedArticles,
      strongFallback.length > 0 ? strongFallback : shortlistArticles,
      2,
      Math.max(policy.finalEvidencePerTrend, 4)
    );
    const filteredSelectedArticles = selectedArticles.filter((article) =>
      isStrongCandidateArticleMatch(candidate, article)
    );
    if (
      filteredSelectedArticles.length >= 2 &&
      getDistinctSourceCount(filteredSelectedArticles) >= 2
    ) {
      selectedArticles = filteredSelectedArticles;
    }
    selectedArticles = ensureDistinctSourceArticles(
      selectedArticles,
      shortlistArticles,
      2,
      Math.max(policy.finalEvidencePerTrend, 4)
    );
    selectedArticles = ensureDistinctDomainArticles(
      selectedArticles,
      shortlistArticles,
      2,
      Math.max(policy.finalEvidencePerTrend, 4)
    );
    selectedArticles = selectDiverseEvidenceRecords(
      selectedArticles,
      policy.finalEvidencePerTrend
    );
    output.push(selectedArticles);
    for (const article of selectedArticles) {
      usedArticleCounts.set(article.id, (usedArticleCounts.get(article.id) || 0) + 1);
      const sourceKey = article.sourceName.toLowerCase();
      usedSourceCounts.set(sourceKey, (usedSourceCounts.get(sourceKey) || 0) + 1);
      const domain = getCitationDomain(article.articleUrl);
      if (domain) {
        usedDomainCounts.set(domain, (usedDomainCounts.get(domain) || 0) + 1);
      }
    }
  }

  return output;
}

function hydrateTrendFromEvidence(
  trend: HomeTrend,
  articles: EvidenceArticleRecord[],
  index: number,
  policy: TrendGenerationPolicy,
  sourceCategory: "home" | "beauty"
): HomeTrend {
  const alignedArticles = articles.filter(
    (article) => scoreTrendArticleAlignment(trend, article) >= 4
  );
  const usableArticles = selectDiverseEvidenceRecords(
    (alignedArticles.length > 0 ? alignedArticles : articles).filter(
      (article) => article.articleUrl && getArticleHasUsableImage(article)
    ),
    Math.max(policy.minCitationsPerTrend, 4)
  );
  const fallbackArticles = selectDiverseEvidenceRecords(
    (alignedArticles.length > 0 ? alignedArticles : articles).filter(
      (article) => article.articleUrl
    ),
    Math.max(policy.minCitationsPerTrend, 4)
  );
  const evidenceArticles = usableArticles.length > 0 ? usableArticles : fallbackArticles;
  const rankedEvidenceArticles = [...evidenceArticles].sort((a, b) => {
    const aAlignment = scoreTrendArticleAlignment(trend, a);
    const bAlignment = scoreTrendArticleAlignment(trend, b);
    const aTitleAlignment = scoreTrendTitleArticleAlignment(trend, a);
    const bTitleAlignment = scoreTrendTitleArticleAlignment(trend, b);
    const aApproved = isApprovedSourceUrl(sourceCategory, a.articleUrl) ? 1 : 0;
    const bApproved = isApprovedSourceUrl(sourceCategory, b.articleUrl) ? 1 : 0;
    const aHasImage = getArticleHasUsableImage(a) ? 1 : 0;
    const bHasImage = getArticleHasUsableImage(b) ? 1 : 0;
    if (aHasImage !== bHasImage) {
      return bHasImage - aHasImage;
    }
    if (aTitleAlignment !== bTitleAlignment) {
      return bTitleAlignment - aTitleAlignment;
    }
    if (aAlignment !== bAlignment) {
      return bAlignment - aAlignment;
    }
    if (aApproved !== bApproved) {
      return bApproved - aApproved;
    }
    return b.relevanceScore - a.relevanceScore;
  });
  const primaryArticle = rankedEvidenceArticles[0] || evidenceArticles[0];
  const citationUrls = dedupeUrls(
    evidenceArticles
      .filter((article) => scoreTrendArticleAlignment(trend, article) >= 4)
      .map((article) => article.articleUrl)
      .filter(Boolean),
    Math.max(policy.minCitationsPerTrend, 4)
  );
  const imageArticles = evidenceArticles.filter(
    (article) =>
      citationUrls.includes(article.articleUrl) ||
      article.articleUrl === primaryArticle?.articleUrl
  );
  const alternativeImages = selectTrendImages(
    imageArticles.length > 0 ? imageArticles : evidenceArticles
  );
  const primaryImage = alternativeImages.find(
    (image) => image.originUrl === primaryArticle?.articleUrl
  );
  const primarySourceLabel = getCanonicalSourceLabel(
    primaryArticle?.sourceName || trend.source,
    primaryArticle?.articleUrl
  );

  return {
    ...trend,
    source: primarySourceLabel,
    slug: trend.slug || fallbackSlug(trend.title, index),
    sourceUrl: primaryArticle?.articleUrl || citationUrls[0] || trend.sourceUrl,
    citationUrls,
    alternativeImages,
    imageUrl: primaryImage?.imageUrl || "",
    imageAlt:
      trend.imageAlt ||
      `${trend.title} evidence image from ${primaryArticle?.sourceName || trend.source}`,
    sourceVerifiedAt: new Date().toISOString(),
    proofSummary:
      trend.proofSummary && trend.proofSummary.length > 0
        ? trend.proofSummary
        : buildProofSummary(usableArticles),
    horizon: trend.horizon || inferHorizon(policy),
    rankWithinCategory: trend.rankWithinCategory || index + 1,
  };
}

function rebalanceGroundedTrendEvidence(
  trends: HomeTrend[],
  evidencePacks: EvidenceArticleRecord[][],
  sourceCategory: "home" | "beauty",
  policy: TrendGenerationPolicy,
  avoidImageKeys: string[] = []
): HomeTrend[] {
  const sourceCounts = new Map<string, number>();
  const domainCounts = new Map<string, number>();
  const articleCounts = new Map<number, number>();
  const usedImageKeys = new Set<string>(avoidImageKeys);

  return trends.map((trend, index) => {
    const rawEvidenceArticles = selectDiverseEvidenceRecords(
      evidencePacks[index] || [],
      Math.max(policy.finalEvidencePerTrend, 4)
    );
    const stronglyAlignedEvidenceArticles = rawEvidenceArticles.filter(
      (article) => scoreTrendArticleAlignment(trend, article) >= 4
    );
    const evidenceArticles =
      stronglyAlignedEvidenceArticles.length >= 2
        ? stronglyAlignedEvidenceArticles
        : rawEvidenceArticles;
    const topAlignment = evidenceArticles.reduce(
      (max, article) => Math.max(max, scoreTrendArticleAlignment(trend, article)),
      0
    );
    const minimumCitationAlignment = Math.max(
      4,
      Math.min(8, topAlignment > 0 ? topAlignment - 3 : 4)
    );
    const rankedArticles = [...evidenceArticles].sort((a, b) => {
      const aAlignment = scoreTrendArticleAlignment(trend, a);
      const bAlignment = scoreTrendArticleAlignment(trend, b);
      const aTitleAlignment = scoreTrendTitleArticleAlignment(trend, a);
      const bTitleAlignment = scoreTrendTitleArticleAlignment(trend, b);
      const aSource = a.sourceName.toLowerCase();
      const bSource = b.sourceName.toLowerCase();
      const aDomain = getCitationDomain(a.articleUrl);
      const bDomain = getCitationDomain(b.articleUrl);
      const aHasUsableImage = getArticleHasUsableImage(a);
      const bHasUsableImage = getArticleHasUsableImage(b);
      const aScore =
        aTitleAlignment * 24 +
        aAlignment * 16 +
        a.relevanceScore +
        (isApprovedSourceUrl(sourceCategory, a.articleUrl) ? 10 : -20) -
        (articleCounts.get(a.id) || 0) * 20 -
        (sourceCounts.get(aSource) || 0) * 20 -
        (domainCounts.get(aDomain) || 0) * 10 +
        (aHasUsableImage ? 8 : -8);
      const bScore =
        bTitleAlignment * 24 +
        bAlignment * 16 +
        b.relevanceScore +
        (isApprovedSourceUrl(sourceCategory, b.articleUrl) ? 10 : -20) -
        (articleCounts.get(b.id) || 0) * 20 -
        (sourceCounts.get(bSource) || 0) * 20 -
        (domainCounts.get(bDomain) || 0) * 10 +
        (bHasUsableImage ? 8 : -8);
      return bScore - aScore;
    });

    const rankedImageCapableArticles = rankedArticles.filter((article) =>
      getArticleHasUsableImage(article)
    );
    const initialPrimaryArticle =
      rankedImageCapableArticles.find(
        (article) =>
          isApprovedSourceUrl(sourceCategory, article.articleUrl) &&
          scoreTrendArticleAlignment(trend, article) >= minimumCitationAlignment
      ) ||
      rankedImageCapableArticles.find((article) =>
        isApprovedSourceUrl(sourceCategory, article.articleUrl)
      ) ||
      rankedImageCapableArticles[0] ||
      rankedArticles.find((article) =>
        isApprovedSourceUrl(sourceCategory, article.articleUrl)
      ) ||
      rankedArticles[0];
    const citationUrls: string[] = [];
    const citationDomains = new Set<string>();
    const citationTarget = policy.minCitationsPerTrend;
    const citationCandidates = [
      ...(initialPrimaryArticle ? [initialPrimaryArticle] : []),
      ...rankedArticles.filter((article) => article.id !== initialPrimaryArticle?.id),
    ];
    const rankedCitationCandidates = citationCandidates.sort((a, b) => {
      const aAlignment = scoreTrendArticleAlignment(trend, a);
      const bAlignment = scoreTrendArticleAlignment(trend, b);
      const aTitleAlignment = scoreTrendTitleArticleAlignment(trend, a);
      const bTitleAlignment = scoreTrendTitleArticleAlignment(trend, b);
      const aHasUsableImage = getArticleHasUsableImage(a);
      const bHasUsableImage = getArticleHasUsableImage(b);
      if (aTitleAlignment !== bTitleAlignment) {
        return bTitleAlignment - aTitleAlignment;
      }
      if (aHasUsableImage !== bHasUsableImage) {
        return aHasUsableImage ? -1 : 1;
      }
      if (aAlignment !== bAlignment) {
        return bAlignment - aAlignment;
      }
      const aDomain = getCitationDomain(a.articleUrl);
      const bDomain = getCitationDomain(b.articleUrl);
      const aDomainCount = aDomain ? domainCounts.get(aDomain) || 0 : 99;
      const bDomainCount = bDomain ? domainCounts.get(bDomain) || 0 : 99;
      const aSourceCount = sourceCounts.get(a.sourceName.toLowerCase()) || 0;
      const bSourceCount = sourceCounts.get(b.sourceName.toLowerCase()) || 0;
      if (aSourceCount !== bSourceCount) {
        return aSourceCount - bSourceCount;
      }
      if (aDomainCount !== bDomainCount) {
        return aDomainCount - bDomainCount;
      }
      return b.relevanceScore - a.relevanceScore;
    });
    const preferredCitationCandidates = rankedCitationCandidates.filter(
      (article) =>
        scoreTrendArticleAlignment(trend, article) >= minimumCitationAlignment
    );
    const relaxedCitationCandidates =
      preferredCitationCandidates.length >= citationTarget
        ? preferredCitationCandidates
        : preferredCitationCandidates.length >= policy.minCitationsPerTrend
          ? preferredCitationCandidates
          : rankedCitationCandidates;
    for (const article of relaxedCitationCandidates) {
      const canonicalKey = getCanonicalUrlKey(article.articleUrl);
      if (!article.articleUrl || citationUrls.some((url) => getCanonicalUrlKey(url) === canonicalKey)) {
        continue;
      }
      const domain = getCitationDomain(article.articleUrl);
      if (domain && citationDomains.has(domain) && citationUrls.length >= policy.minCitationsPerTrend) {
        continue;
      }
      citationUrls.push(article.articleUrl);
      if (domain) {
        citationDomains.add(domain);
      }
      if (citationUrls.length >= citationTarget) {
        break;
      }
    }
    if (citationUrls.length < policy.minCitationsPerTrend) {
      for (const article of rankedCitationCandidates) {
        const canonicalKey = getCanonicalUrlKey(article.articleUrl);
        if (
          !article.articleUrl ||
          citationUrls.some((url) => getCanonicalUrlKey(url) === canonicalKey)
        ) {
          continue;
        }
        citationUrls.push(article.articleUrl);
        if (citationUrls.length >= policy.minCitationsPerTrend) {
          break;
        }
      }
    }
    if (citationUrls.length >= policy.minCitationsPerTrend) {
      for (const article of preferredCitationCandidates) {
        const canonicalKey = getCanonicalUrlKey(article.articleUrl);
        if (
          !article.articleUrl ||
          citationUrls.some((url) => getCanonicalUrlKey(url) === canonicalKey)
        ) {
          continue;
        }
        const domain = getCitationDomain(article.articleUrl);
        if (!domain || citationDomains.has(domain)) {
          continue;
        }
        citationUrls.push(article.articleUrl);
        citationDomains.add(domain);
        break;
      }
    }
    const primaryArticleCandidates = rankedCitationCandidates.filter((article) => {
      const articleKey = getCanonicalUrlKey(article.articleUrl);
      return citationUrls.some((url) => getCanonicalUrlKey(url) === articleKey);
    });
    const stronglyAlignedPrimaryArticleCandidates = primaryArticleCandidates.filter(
      (article) =>
        scoreTrendArticleAlignment(trend, article) >= minimumCitationAlignment &&
        scoreTrendTitleArticleAlignment(trend, article) >= 5
    );
    const diversifiedPrimaryArticleCandidates = (
      stronglyAlignedPrimaryArticleCandidates.length > 0
        ? stronglyAlignedPrimaryArticleCandidates
        : primaryArticleCandidates
    ).filter((article) => {
      const sourceCount = sourceCounts.get(article.sourceName.toLowerCase()) || 0;
      const domain = getCitationDomain(article.articleUrl);
      const domainCount = domain ? domainCounts.get(domain) || 0 : 0;
      return sourceCount < 2 && domainCount < 3;
    });
    const primaryArticle =
      (diversifiedPrimaryArticleCandidates.length > 0
        ? diversifiedPrimaryArticleCandidates
        : stronglyAlignedPrimaryArticleCandidates.length > 0
          ? stronglyAlignedPrimaryArticleCandidates
          : primaryArticleCandidates
      ).sort((a, b) => {
        const aHasUsableImage = getArticleHasUsableImage(a);
        const bHasUsableImage = getArticleHasUsableImage(b);
        const aAlignment = scoreTrendArticleAlignment(trend, a);
        const bAlignment = scoreTrendArticleAlignment(trend, b);
        const aTitleAlignment = scoreTrendTitleArticleAlignment(trend, a);
        const bTitleAlignment = scoreTrendTitleArticleAlignment(trend, b);
        const aSourceCount = sourceCounts.get(a.sourceName.toLowerCase()) || 0;
        const bSourceCount = sourceCounts.get(b.sourceName.toLowerCase()) || 0;
        const aDomain = getCitationDomain(a.articleUrl);
        const bDomain = getCitationDomain(b.articleUrl);
        const aDomainCount = aDomain ? domainCounts.get(aDomain) || 0 : 0;
        const bDomainCount = bDomain ? domainCounts.get(bDomain) || 0 : 0;
        const aScore =
          aTitleAlignment * 24 +
          aAlignment * 15 +
          (aHasUsableImage ? 8 : -8) -
          aSourceCount * 22 -
          aDomainCount * 10 +
          a.relevanceScore;
        const bScore =
          bTitleAlignment * 24 +
          bAlignment * 15 +
          (bHasUsableImage ? 8 : -8) -
          bSourceCount * 22 -
          bDomainCount * 10 +
          b.relevanceScore;
        return bScore - aScore;
      })[0] || initialPrimaryArticle;
    const imageCandidateArticles = rankedArticles.filter((article) => {
      const articleKey = getCanonicalUrlKey(article.articleUrl);
      return (
        article.articleUrl === primaryArticle?.articleUrl ||
        citationUrls.some((url) => getCanonicalUrlKey(url) === articleKey)
      );
    });
    const alternativeImages = selectTrendImages(
      imageCandidateArticles.length > 0
        ? [
            ...(primaryArticle ? [primaryArticle] : []),
            ...imageCandidateArticles.filter(
              (article) => article.id !== primaryArticle?.id
            ),
          ]
        : [
            ...(primaryArticle ? [primaryArticle] : []),
            ...rankedArticles.filter((article) => article.id !== primaryArticle?.id),
          ]
    );
    const preferredPrimaryImage =
      (primaryArticle ? getArticleBestUsableImage(primaryArticle, usedImageKeys) : null) ||
      alternativeImages.find((image) => {
        const key = getImageIdentityKey(image.imageUrl);
        return (
          image.originUrl === primaryArticle?.articleUrl &&
          Boolean(key) &&
          !usedImageKeys.has(key)
        );
      }) ||
      alternativeImages.find((image) => {
        const key = getImageIdentityKey(image.imageUrl);
        return Boolean(key) && !usedImageKeys.has(key);
      }) ||
      (primaryArticle
        ? getArticleBestUsableImage(primaryArticle, undefined)
        : rankedArticles[0]
          ? getArticleBestUsableImage(rankedArticles[0], undefined)
          : null);
    const primaryImage =
      preferredPrimaryImage && primaryArticle && preferredPrimaryImage.originUrl !== primaryArticle.articleUrl
        ? null
        : preferredPrimaryImage;
    const fallbackPrimaryImage =
      primaryImage ||
      alternativeImages.find(
        (image) => image.originUrl === primaryArticle?.articleUrl
      ) ||
      alternativeImages[0] ||
      null;

    if (primaryArticle) {
      const sourceKey = primaryArticle.sourceName.toLowerCase();
      sourceCounts.set(sourceKey, (sourceCounts.get(sourceKey) || 0) + 1);
      articleCounts.set(primaryArticle.id, (articleCounts.get(primaryArticle.id) || 0) + 1);
    }
    for (const citation of citationUrls) {
      const domain = getCitationDomain(citation);
      if (!domain) {
        continue;
      }
      domainCounts.set(domain, (domainCounts.get(domain) || 0) + 1);
    }
    if (primaryImage?.imageUrl) {
      usedImageKeys.add(getImageIdentityKey(primaryImage.imageUrl));
    }

    return {
      ...trend,
      source: getCanonicalSourceLabel(
        primaryArticle?.sourceName || trend.source,
        primaryArticle?.articleUrl
      ),
      sourceUrl: primaryArticle?.articleUrl || trend.sourceUrl,
      citationUrls: dedupeUrls(citationUrls, citationTarget),
      alternativeImages,
      imageUrl: fallbackPrimaryImage?.imageUrl || "",
      imageAlt:
        trend.imageAlt ||
        `${trend.title} evidence image from ${primaryArticle?.sourceName || trend.source}`,
    };
  });
}

function rebalanceSectionPrimarySources(
  trends: HomeTrend[],
  evidencePacks: EvidenceArticleRecord[][],
  sourceCategory: "home" | "beauty"
): HomeTrend[] {
  const nextTrends = [...trends];

  for (let iteration = 0; iteration < 2; iteration += 1) {
    const sourceCounts = new Map<string, number>();
    for (const trend of nextTrends) {
      const sourceKey = trend.source.toLowerCase();
      sourceCounts.set(sourceKey, (sourceCounts.get(sourceKey) || 0) + 1);
    }
    const uniqueSourceCount = sourceCounts.size;
    const maxSourceCount = Math.max(0, ...sourceCounts.values());
    if (uniqueSourceCount >= 4 && maxSourceCount <= 2) {
      break;
    }

    for (let index = 0; index < nextTrends.length; index += 1) {
      const trend = nextTrends[index];
      const currentSourceKey = trend.source.toLowerCase();
      if ((sourceCounts.get(currentSourceKey) || 0) <= 2 && uniqueSourceCount >= 4) {
        continue;
      }

      const alternatives = (evidencePacks[index] || []).filter((article) => {
        const alternativeSource = getCanonicalSourceLabel(
          article.sourceName,
          article.articleUrl
        ).toLowerCase();
        return (
          alternativeSource !== currentSourceKey &&
          (sourceCounts.get(alternativeSource) || 0) < 2 &&
          isApprovedSourceUrl(sourceCategory, article.articleUrl) &&
          getArticleHasUsableImage(article) &&
          scoreTrendArticleAlignment(trend, article) >= 6 &&
          scoreTrendTitleArticleAlignment(trend, article) >= 5
        );
      });

      if (alternatives.length === 0) {
        continue;
      }

      const replacement = [...alternatives].sort((a, b) => {
        const aScore =
          scoreTrendTitleArticleAlignment(trend, a) * 20 +
          scoreTrendArticleAlignment(trend, a) * 12 +
          a.relevanceScore;
        const bScore =
          scoreTrendTitleArticleAlignment(trend, b) * 20 +
          scoreTrendArticleAlignment(trend, b) * 12 +
          b.relevanceScore;
        return bScore - aScore;
      })[0];

      const replacementImage = getArticleBestUsableImage(replacement);
      if (!replacementImage) {
        continue;
      }

      const alignedReplacementArticles = selectDiverseEvidenceRecords(
        [
          replacement,
          ...(evidencePacks[index] || [])
            .filter((article) => article.id !== replacement.id)
            .filter(
              (article) =>
                scoreTrendArticleAlignment(trend, article) >= 4 &&
                isApprovedSourceUrl(sourceCategory, article.articleUrl)
            ),
        ],
        4
      );
      const replacementCitationUrls = dedupeUrls(
        [
          replacement.articleUrl,
          ...alignedReplacementArticles.map((article) => article.articleUrl),
        ],
        3
      );
      const replacementAlternativeImages = selectTrendImages(
        alignedReplacementArticles.length > 0
          ? alignedReplacementArticles
          : [replacement]
      );

      nextTrends[index] = {
        ...trend,
        source: getCanonicalSourceLabel(replacement.sourceName, replacement.articleUrl),
        sourceUrl: replacement.articleUrl,
        citationUrls:
          replacementCitationUrls.length >= 2
            ? replacementCitationUrls
            : trend.citationUrls,
        alternativeImages:
          replacementAlternativeImages.length > 0
            ? replacementAlternativeImages
            : trend.alternativeImages,
        imageUrl: replacementImage.imageUrl,
        imageAlt:
          trend.imageAlt ||
          `${trend.title} evidence image from ${replacement.sourceName}`,
      };

      sourceCounts.set(
        currentSourceKey,
        Math.max(0, (sourceCounts.get(currentSourceKey) || 0) - 1)
      );
      const replacementSourceKey = getCanonicalSourceLabel(
        replacement.sourceName,
        replacement.articleUrl
      ).toLowerCase();
      sourceCounts.set(
        replacementSourceKey,
        (sourceCounts.get(replacementSourceKey) || 0) + 1
      );
    }
  }

  return nextTrends;
}

function finalizeGroundedSectionCandidate(
  sectionCandidate: unknown,
  options: GroundedHubGenerationOptions,
  policy: TrendGenerationPolicy,
  evidencePacks: EvidenceArticleRecord[][]
): HomeTrendSection {
  const parsedSection = HomeTrendSectionSchema.parse(
    sanitizeSectionData(sectionCandidate, {
      defaultSourceLabel: options.defaultSourceLabel,
    })
  );

  const hydratedTrends = parsedSection.trends.map((trend, index) =>
    hydrateTrendFromEvidence(
      trend,
      evidencePacks[index] || [],
      index,
      policy,
      options.sourceCategory
    )
  );

  return {
    ...parsedSection,
    id: options.sectionId,
    variant: options.sectionVariant,
    trends: rebalanceSectionPrimarySources(
      rebalanceGroundedTrendEvidence(
        hydratedTrends,
        evidencePacks,
        options.sourceCategory,
        policy,
        options.avoidImageKeys || []
      ),
      evidencePacks,
      options.sourceCategory
    ),
  };
}

async function getGroundedSectionValidationIssues(
  sectionData: HomeTrendSection,
  sourceCategory: "home" | "beauty",
  evidencePacks: EvidenceArticleRecord[][],
  policy: Pick<TrendGenerationPolicy, "minCitationsPerTrend">
): Promise<string[]> {
  const trendIssues = await Promise.all(
    sectionData.trends.map((trend, index) =>
      validateGroundedTrend(
        trend,
        sourceCategory,
        evidencePacks[index] || [],
        policy
      )
    )
  );
  const sectionIssues = getSectionCoverageIssues(sectionData.trends);
  const invalidIssues = trendIssues.flatMap((issues, index) =>
    issues.map((issue) => `${sectionData.trends[index].title}: ${issue}`)
  );

  return [...sectionIssues, ...invalidIssues];
}

function buildRepairUserPrompt(
  options: GroundedHubGenerationOptions,
  currentSection: HomeTrendSection,
  issues: string[]
): string {
  const issueLines = issues.map((issue) => `- ${issue}`).join("\n");
  const titleSupportIssues = issues.filter((issue) =>
    issue.includes("trend title is not directly supported")
  );
  const weakEvidenceIssues = issues.filter((issue) =>
    issue.includes("trend language is not well supported")
  );
  const repairFocusLines = [
    titleSupportIssues.length > 0
      ? "- If a title-support issue is listed, rewrite that title using literal wording already present in the strongest evidence title or description. Prefer plain nouns over branded/editorial labels."
      : null,
    weakEvidenceIssues.length > 0
      ? "- If a trend only has weak evidence support, replace it with a different stronger signal from the evidence packs instead of stretching the wording."
      : null,
    issues.some((issue) => issue.includes("primary source domains are too concentrated"))
      ? "- If source/domain concentration is flagged, deliberately anchor weaker cards on different approved publications when the evidence allows it."
      : null,
  ]
    .filter(Boolean)
    .join("\n");

  return `${resolveEditableUserPrompt(
    options.baseUserPrompt,
    options.promptOverride,
    options.customInstructions
  )}

REPAIR MODE
The previous section draft failed grounded validation. Rewrite the whole section so it passes.

Validation issues:
${issueLines}

Current draft:
${JSON.stringify(currentSection, null, 2)}

Repair rules:
- Keep exactly 6 trends.
- Rewrite unsupported titles to stay close to the evidence language. Prefer concise, literal titles with no editorial subtitle unless clearly supported.
- Avoid formulaic constructions like "X: The Y", "X Focus", or "X Must-Have" unless that exact phrasing is justified by the evidence.
- Do not broaden a narrow evidence pack into a macro theme.
- Keep each trend distinct from the others; do not let two cards collapse into the same signal.
- Use only source labels that are truly represented in the evidence pack.
- If validation complained about source concentration or source-label diversity, rewrite the weaker trends so different evidence packs naturally anchor on different approved sources.
- Assume citations/images will be rehydrated from the evidence pack after you respond, so focus on accurate trend naming and descriptions.
${repairFocusLines ? repairFocusLines : ""}

Return as: { "section": { id, title, subtitle, variant, trends: [...] } }`;
}

export async function generateGroundedHubSection(
  options: GroundedHubGenerationOptions
): Promise<GroundedHubGenerationResult> {
  const debugEnabled = process.env.GROUNDED_HUB_DEBUG === "1";
  const startedAt = Date.now();
  const logStage = (stage: string, details?: Record<string, unknown>) => {
    if (!debugEnabled) {
      return;
    }
    const elapsedMs = Date.now() - startedAt;
    const suffix = details ? ` ${JSON.stringify(details)}` : "";
    console.log(
      `[grounded-hub] ${options.dashboardCategory}:${options.sectionId} ${stage} +${elapsedMs}ms${suffix}`
    );
  };

  logStage("start", {
    model: options.model,
    apiMode: options.apiMode || "auto",
    promptVariant: options.promptVariant || "policy-default",
  });
  const basePolicy = await getTrendGenerationPolicy({
    surface: "hub",
    category: options.dashboardCategory,
    sectionKey: options.sectionId,
    sourceGroups: options.sourceGroups,
  });
  const effectivePromptVariant =
    options.promptVariant || basePolicy.promptVariant || "baseline";
  const researchStrategy = resolveGroundedResearchStrategy({
    model: options.model,
    promptVariant: effectivePromptVariant,
    policy: basePolicy,
  });
  const policy: TrendGenerationPolicy = {
    ...basePolicy,
    articleSelectionLimit: researchStrategy.articleSelectionLimit,
    initialEvidencePerTrend: researchStrategy.initialEvidencePerTrend,
    finalEvidencePerTrend: researchStrategy.finalEvidencePerTrend,
  };
  const variantInstructions = getPromptVariantInstructions(
    effectivePromptVariant,
    options.sectionId
  );

  let preflight = await getEvidencePreflight(policy);
  let refreshResult: ScrapeRefreshResult | null = null;
  logStage("preflight", {
    sufficient: preflight.sufficient,
    articleCount: preflight.articleCount,
    distinctSourceCount: preflight.distinctSourceCount,
  });

  if (!preflight.sufficient && policy.autoRefreshOnInsufficient) {
    refreshResult = await runPolicyScrapeRefresh(policy, preflight.refreshSourceNames);
    if (refreshResult?.success) {
      await ensureTrendEvidenceIndex({ force: true });
      preflight = await getEvidencePreflight(policy);
    }
  }

  if (!preflight.sufficient) {
    throw new Error(`Insufficient fresh evidence: ${preflight.reasons.join("; ")}`);
  }

  const metadataArticles = await getFilteredArticleMetadata(policy);
  logStage("metadata-filtered", {
    count: metadataArticles.length,
    articleSelectionLimit: policy.articleSelectionLimit,
  });
  if (metadataArticles.length < policy.minArticleCount) {
    throw new Error(
      `Evidence universe too small after filtering (${metadataArticles.length}/${policy.minArticleCount})`
    );
  }

  const discoverySystemPrompt = `You are an evidence-grounded trend clustering analyst for the brand.

Only use the article metadata provided. Identify exactly 10 candidate trends that best represent the strongest repeated signals across the full filtered corpus.

Rules:
- Use only article IDs that exist in the metadata list.
- Prefer cross-source themes over one-off article ideas.
- Respect source diversity; do not over-index on a single publisher.
- Reject noise that is off-topic for the section, even if it is recent.
- Candidate titles must be short, literal, and directly supported by wording in titles or descriptions from the supporting articles.
- SupportingArticleIds should usually include 6-12 IDs when the corpus allows it, never just the minimum possible.
- Every candidate must span at least 2 distinct source names, and should prefer 3+ distinct sources when the corpus allows it.
- If a candidate cannot be corroborated by multiple sources, choose a different stronger trend.
- ${variantInstructions.discovery}
- ${options.extraInstructions}

Return valid json: { "trendCandidates": [{ "title": string, "angle": string, "keywords": string[], "supportingArticleIds": number[] }] }`;

  const discoveryUserPrompt = `Section: ${options.sectionDescription}
Variant: ${options.sectionVariant}
Look across the full metadata universe below and identify the 10 strongest candidate trends for this section.

Metadata universe:
${formatMetadataUniverse(metadataArticles)}`;

  const discoveryPromptHash = hashPrompt(
    discoverySystemPrompt + discoveryUserPrompt
  );
  const discoveryRaw = await generateStructuredJSON<unknown>({
    model: options.model,
    temperature: Math.min(options.temperature, 0.25),
    apiMode: options.apiMode,
    reasoningEffort: options.reasoningEffort,
    systemPrompt: discoverySystemPrompt,
    userPrompt: discoveryUserPrompt,
    maxTokens: 10000,
  });
  logStage("discovery-complete");
  const discovery = TrendDiscoverySchema.parse(discoveryRaw);
  const llmExpandedTrendCandidates = await expandTrendCandidatesWithLLM(
    discovery.trendCandidates,
    metadataArticles,
    options,
    variantInstructions
  );
  logStage("candidate-expansion-complete", {
    discoveryCandidates: discovery.trendCandidates.length,
    expandedCandidates: llmExpandedTrendCandidates.length,
  });
  const repairedTrendCandidates = repairTrendCandidates(
    llmExpandedTrendCandidates,
    metadataArticles,
    policy
  );
  const evidencePacks = await buildTrendEvidencePacks(
    policy,
    repairedTrendCandidates,
    metadataArticles,
    options
  );
  logStage("evidence-packs-complete", {
    candidateCount: repairedTrendCandidates.length,
    packSizes: evidencePacks.map((pack) => pack.length),
  });
  const selectedFinalCandidateSet = selectFinalCandidateSet(
    repairedTrendCandidates,
    evidencePacks,
    6
  );
  const finalTrendCandidates = selectedFinalCandidateSet.candidates;
  const finalEvidencePacks = selectedFinalCandidateSet.evidencePacks;
  logStage("final-candidates-selected", {
    candidateCount: finalTrendCandidates.length,
    packSizes: finalEvidencePacks.map((pack) => pack.length),
  });

  const finalSystemPrompt = `You are writing a single dashboard section for the brand from bounded evidence packs only.

Non-negotiable rules:
- Use only evidence provided below.
- Do not invent citations, URLs, or sources.
- Produce exactly 1 section with exactly 6 trends.
- Each trend must be grounded in its own evidence pack.
- Treat each evidence-pack heading as the intended candidate scope. Stay close to that scope.
- Only rename a candidate if the new title is more literal and is clearly supported by at least 2 articles in that same evidence pack.
- Do not collapse a broader corroborated candidate into a single article example.
- The "source" field for each trend must be a single source label, never a comma-separated blend.
- Avoid editorialized title templates like "X: The Y", "X Focus", "X Must-Have", or "X Revolution" unless the evidence language directly supports that wording.
- The app will hydrate citation URLs and article images from the evidence packs after generation, so focus on accurate titles, descriptions, source labels, and client-useful framing.
- Return valid json only.
- ${variantInstructions.final}
- ${options.extraInstructions}

Evidence packs:
${formatEvidencePacks(finalTrendCandidates, finalEvidencePacks)}`;

  const repairAttempts: Array<{ promptHash: string; issues: string[] }> = [];
  let bestSectionData: HomeTrendSection | null = null;
  let bestValidationIssues: string[] = [];
  let bestPromptHash = "";
  let bestIssueScore = Number.POSITIVE_INFINITY;

  const runFinalPass = async (userPrompt: string, temperature: number) => {
    const nextPromptHash = hashPrompt(
      finalSystemPrompt + userPrompt + discoveryPromptHash
    );
    const rawSection = await generateStructuredJSON<unknown>({
      model: options.model,
      temperature,
      apiMode: options.apiMode,
      reasoningEffort: options.reasoningEffort,
      systemPrompt: finalSystemPrompt,
      userPrompt,
      maxTokens: 12000,
    });

    let sectionCandidate: unknown = rawSection;
    if (
      typeof rawSection === "object" &&
      rawSection !== null &&
      "section" in (rawSection as Record<string, unknown>)
    ) {
      sectionCandidate = (rawSection as Record<string, unknown>).section;
    }

    const sectionData = finalizeGroundedSectionCandidate(
      sectionCandidate,
      options,
      policy,
      finalEvidencePacks
    );
    const validationIssues = await getGroundedSectionValidationIssues(
      sectionData,
      options.sourceCategory,
      finalEvidencePacks,
      policy
    );

    return {
      promptHash: nextPromptHash,
      sectionData,
      validationIssues,
      issueScore: getGroundedValidationIssueScore(validationIssues),
    };
  };

  const initialUserPrompt = resolveEditableUserPrompt(
    options.baseUserPrompt,
    options.promptOverride,
    options.customInstructions
  );
  const initialPass = await runFinalPass(
    initialUserPrompt,
    Math.min(options.temperature, 0.2)
  );
  logStage("final-pass-complete", {
    issues: initialPass.validationIssues.length,
  });
  bestSectionData = initialPass.sectionData;
  bestValidationIssues = initialPass.validationIssues;
  bestPromptHash = initialPass.promptHash;
  bestIssueScore = initialPass.issueScore;

  let currentSection = initialPass.sectionData;
  let currentIssues = initialPass.validationIssues;

  for (let attempt = 0; attempt < 3 && currentIssues.length > 0; attempt += 1) {
    const repairUserPrompt = buildRepairUserPrompt(
      options,
      currentSection,
      currentIssues
    );
    let repaired;
    try {
      repaired = await runFinalPass(
        repairUserPrompt,
        Math.min(options.temperature, 0.25)
      );
    } catch (error) {
      if (debugEnabled) {
        const message = error instanceof Error ? error.message : String(error);
        console.warn(
          `[grounded-hub] ${options.dashboardCategory}:${options.sectionId} repair-pass-error attempt=${attempt + 1} message=${message}`
        );
      }
      break;
    }
    logStage("repair-pass-complete", {
      attempt: attempt + 1,
      issues: repaired.validationIssues.length,
    });
    repairAttempts.push({
      promptHash: repaired.promptHash,
      issues: repaired.validationIssues,
    });

    currentSection = repaired.sectionData;
    currentIssues = repaired.validationIssues;

    if (repaired.issueScore < bestIssueScore) {
      bestSectionData = repaired.sectionData;
      bestValidationIssues = repaired.validationIssues;
      bestPromptHash = repaired.promptHash;
      bestIssueScore = repaired.issueScore;
    }

    if (repaired.validationIssues.length === 0) {
      break;
    }
  }

  const finalSection = bestSectionData;
  const validationIssues = bestValidationIssues;
  const promptHash = bestPromptHash;

  if (!finalSection) {
    throw new Error("Grounded section generation failed to produce a section");
  }
  if (!options.allowInvalidOutput && validationIssues.length > 0) {
    throw new Error(validationIssues.join("; "));
  }

  const result: GroundedHubGenerationResult = {
    sectionData: finalSection,
    promptHash,
    policy,
    preflight,
    refreshResult,
    validationIssues,
  };

  if (options.includeDebugData) {
    result.debug = {
      metadataArticles,
      discoveryTrendCandidates: discovery.trendCandidates,
      expandedTrendCandidates: llmExpandedTrendCandidates,
      repairedTrendCandidates,
      trendCandidates: finalTrendCandidates,
      evidencePacks: finalEvidencePacks,
      promptVariant: effectivePromptVariant,
      researchStrategy: researchStrategy.name,
      repairAttempts,
    };
  }

  logStage("complete", {
    issues: validationIssues.length,
    repairAttempts: repairAttempts.length,
  });

  return result;
}
