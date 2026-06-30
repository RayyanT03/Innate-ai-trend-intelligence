/**
 * Core builder for bounded category deep dives: assembles a deep-dive page for
 * one trend from its OWN citation set (bounded inputs — no open-ended research),
 * with citation-level image hydration and source-quality gates. Home/Beauty
 * variants wrap this core. Operating guide: docs/category-deep-dive-runbook.md.
 */
import "server-only";

import type { HomeTrend, HomeTrendSection, TrendImage } from "@/types/home";
import type {
  BeautyDeepDiveCitationCard,
  BeautyDeepDiveData,
  BeautyDeepDiveMetric,
} from "@/types/deep-dive-beauty";
import type { SectionGenerationMetadataMap } from "@/types/regeneration";
import { getSectionData, getCardPool } from "@/lib/data";
import { isIncrementalRefreshEnabled } from "@/lib/incremental-refresh";
import {
  collectEvidenceForUrls,
  type SupplementalEvidenceRejectedUrl,
} from "@/lib/supplemental-evidence";
import type {
  CategoryTrendSupportResult,
  TrendSupportBackfillManifest,
} from "@/lib/category-deep-dive-support";
import type { EvidenceArticleRecord } from "@/lib/trend-evidence";
import type {
  HydrateCitationImagesResult,
  HydratedTrendImages,
  SeedTrend,
  ValidationSummary,
} from "@/lib/trend-pipeline/providers/citation-image-hydration";
import { normalizeSourceName } from "@/lib/sources";
import { decodeHtmlEntities } from "@/lib/html-entities";
import { isLowSignalImageUrl } from "@/lib/image-sourcing";
import { filterEvidenceArticlesForDeepDive } from "@/lib/deep-dive-source-quality";

export type CategoryDeepDiveCategory = "home" | "beauty";

export type CategoryDeepDiveSectionKey =
  | "keyProofPoints"
  | "marketDynamics"
  | "industryIntelligence"
  | "academicReports"
  | "pressNews"
  | "productImpacts"
  | "strategicSoWhat";

export interface LocatedCategoryTrend<TSectionId extends string> {
  sectionId: TSectionId;
  trend: HomeTrend;
}

export interface CategoryDeepDiveDebugArtifact<TSectionId extends string> {
  slug: string;
  sectionId: TSectionId;
  trendTitle: string;
  promptHash: string;
  citationUniverse: string[];
  baseCitationUniverse: string[];
  discoveredSupport: {
    enabled: boolean;
    methodId?: string;
    provider?: string;
    refiner?: string;
    llmConfig?: {
      model: string;
      maxTokens: number;
      temperature: number;
      apiMode: "chat";
    } | null;
    query?: {
      titleTerms: string[];
      descriptionTerms: string[];
      notesTerms: string[];
      proofTerms: string[];
      whyTerms: string[];
      coreTerms: string[];
      anchorTerms: string[];
      strictTerms: string[];
      broadTerms: string[];
    };
    candidateCount: number;
    candidates: Array<{
      url: string;
      source: string;
      title: string;
      effectiveDate: string;
      matchedPolicyKeys: string[];
      matchedTerms: string[];
      matchedCoreTerms: string[];
      score: number;
      matchScore: number;
      sourcePriority: number;
      relevanceScore: number;
    }>;
    selectedUrls: string[];
    hubBackfill: TrendSupportBackfillManifest;
    rawDebug?: Record<string, unknown>;
  };
  citationFetch: {
    fetchedCount: number;
    rejectedUrls: SupplementalEvidenceRejectedUrl[];
    fetchedArticles: Array<{
      url: string;
      retrievalSource:
        | "evidence-db"
        | "citation-fetch-cache"
        | "live-fetch"
        | "synthetic-fallback";
      source: string;
      title: string;
      effectiveDate: string;
      imageCount: number;
      bodyLength: number;
    }>;
  };
  sourceQuality: {
    removedUrls: Array<{
      url: string;
      action: "keep" | "review" | "remove";
      reasons: string[];
      freshnessBasis: string;
      freshnessDate?: string;
      urlClass: string;
    }>;
  };
  seedTrend: SeedTrend;
  imageHydrationSummary: ValidationSummary;
  imageHydrationDebug: {
    stages: Array<{
      stage: "agent_whole" | "agent_repair" | "webfetch_repair";
      missingCitationCountBefore: number;
      repairItemCount: number;
    }>;
    usedAgentRepair: boolean;
    usedWebfetchRepair: boolean;
  };
  finalSectionAssignments: {
    keyProofPoints: string[];
    industryIntelligence: string[];
    academicReports: string[];
    pressNews: string[];
    productImpacts: string[];
  };
  finalData: BeautyDeepDiveData;
}

export interface CategoryDeepDiveBuildResult<TSectionId extends string> {
  data: BeautyDeepDiveData;
  debug: CategoryDeepDiveDebugArtifact<TSectionId>;
}

export interface CategoryDeepDivePolicy {
  strategicCategoryLabel: string;
  productImpactsSubtitle: string;
  isIndustryArticle: (article: EvidenceArticleRecord) => boolean;
  isEditorialArticle: (article: EvidenceArticleRecord) => boolean;
  isProductImpactArticle: (article: EvidenceArticleRecord) => boolean;
}

export interface CategoryDeepDiveBuildOptions<TSectionId extends string> {
  slug: string;
  category: CategoryDeepDiveCategory;
  sectionId: TSectionId;
  trend: HomeTrend;
  promptHash: string;
  policy: CategoryDeepDivePolicy;
  hydrate: (seedTrends: SeedTrend[]) => Promise<HydrateCitationImagesResult>;
  discoverSupport?: (
    sectionId: TSectionId,
    trend: HomeTrend
  ) => Promise<CategoryTrendSupportResult | null>;
}

function uniq<T>(values: T[]): T[] {
  return [...new Set(values)];
}

const IMAGE_PROVIDER_PRIORITY: Record<string, number> = {
  "claude-agent-sdk-verified": 4,
  "claude-agent-sdk": 3,
  "citation-fetch": 2,
  scraped: 1,
};

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/&[^;\s]+;/g, " ")
    .replace(/[^a-z0-9\s%./-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function summarizeText(value: string, maxLength = 220): string {
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLength) {
    return cleaned;
  }
  return `${cleaned.slice(0, maxLength - 1).trimEnd()}...`;
}

function titleCaseWords(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => token.charAt(0).toUpperCase() + token.slice(1))
    .join(" ");
}

function humanizeCitationUrl(url: string): string {
  try {
    const pathname = new URL(url).pathname.replace(/\/+$/, "");
    const segments = pathname.split("/").filter(Boolean);
    const lastSegment = segments.pop() || new URL(url).hostname;
    const normalizedSegment =
      /^\d{4}$/.test(lastSegment) && segments.length > 0
        ? `${segments[segments.length - 1]} ${lastSegment}`
        : lastSegment;
    return titleCaseWords(
      normalizedSegment
        .replace(/\.[a-z0-9]+$/i, "")
        .replace(/[-_]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
    );
  } catch {
    return url;
  }
}

function articleExcerpt(article: EvidenceArticleRecord): string {
  const description = (article.description || "").trim();
  if (description) {
    return summarizeText(description);
  }
  const body = (article.body || "")
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .slice(0, 2)
    .join(" ")
    .trim();
  return summarizeText(body || article.title);
}

export function collectArticleImages(article: EvidenceArticleRecord, limit = 6): TrendImage[] {
  return uniq(article.imageUrls.filter(Boolean))
    .filter((imageUrl) => !isLowSignalImageUrl(imageUrl))
    .slice(0, limit)
    .map((imageUrl) => ({
      imageUrl,
      originUrl: article.articleUrl,
      provider: "citation-fetch",
    }));
}

export function dedupeDeepDiveImages(images: TrendImage[]): TrendImage[] {
  const deduped = new Map<string, TrendImage>();
  for (const image of images) {
    const key = `${image.imageUrl}::${image.originUrl || ""}`;
    const existing = deduped.get(key);
    if (!existing) {
      deduped.set(key, image);
      continue;
    }
    const existingPriority = IMAGE_PROVIDER_PRIORITY[existing.provider || ""] || 0;
    const nextPriority = IMAGE_PROVIDER_PRIORITY[image.provider || ""] || 0;
    if (nextPriority > existingPriority) {
      deduped.set(key, image);
    }
  }
  return [...deduped.values()];
}

function sourceLooksDomainish(sourceName: string): boolean {
  return /(?:^|\s)(com|net|org|co|io)$/.test(sourceName.toLowerCase()) || /\.com\b/i.test(sourceName);
}

function getArticleSourceAliases(article: EvidenceArticleRecord | undefined, url: string): string[] {
  const aliases = new Set<string>();
  if (article?.sourceName) {
    aliases.add(normalizeSourceName(article.sourceName));
  }

  try {
    const parsed = new URL(url);
    aliases.add(normalizeSourceName(parsed.hostname.replace(/^www\./, "")));
    const hostParts = parsed.hostname.replace(/^www\./, "").split(".");
    if (hostParts.length > 1) {
      aliases.add(normalizeSourceName(hostParts[0]));
    }
  } catch {
    // Ignore URL parsing failures.
  }

  return [...aliases].filter(Boolean);
}

function proofMatchesAliases(
  proof: NonNullable<HomeTrend["proofSummary"]>[number],
  aliases: string[]
): boolean {
  const normalizedSource = normalizeSourceName(proof.source);
  return aliases.some(
    (alias) => normalizedSource.includes(alias) || alias.includes(normalizedSource)
  );
}

function findProofForCitation(
  trend: HomeTrend,
  article: EvidenceArticleRecord | undefined,
  url: string,
  fallbackIndex: number
): NonNullable<HomeTrend["proofSummary"]>[number] | undefined {
  const proofSummary = trend.proofSummary || [];
  const aliases = getArticleSourceAliases(article, url);
  const sourceMatched = proofSummary.find((proof) => proofMatchesAliases(proof, aliases));
  if (sourceMatched) {
    return sourceMatched;
  }
  return proofSummary[fallbackIndex];
}

function synthesizeArticleRecord(
  trend: HomeTrend,
  url: string,
  proofIndex: number,
  category: CategoryDeepDiveCategory
): EvidenceArticleRecord {
  const proof =
    trend.proofSummary?.[proofIndex] ||
    trend.proofSummary?.find((item) =>
      normalizeSourceName(url).includes(normalizeSourceName(item.source))
    );
  const sourceName = proof?.source || trend.source || "Bounded citation";
  const title = humanizeCitationUrl(url);
  const description = summarizeText(proof?.claim || trend.description || title, 220);
  const effectiveDate =
    proof?.timestamp && !Number.isNaN(Date.parse(proof.timestamp))
      ? new Date(proof.timestamp).toISOString()
      : new Date().toISOString();

  return {
    id: 0,
    articleUrl: url,
    sourceName,
    title,
    description,
    body: description,
    effectiveDate,
    effectiveDateUnix: Date.parse(effectiveDate),
    weight: 0,
    relevanceScore: 0,
    imageUrls: [],
    sourceUrl: (() => {
      try {
        return `${new URL(url).origin}/`;
      } catch {
        return url;
      }
    })(),
    listingUrl: (() => {
      try {
        return `${new URL(url).origin}/`;
      } catch {
        return url;
      }
    })(),
    rawHtmlPath: "",
    runId: `${category}-category-citation-synthetic`,
  };
}

export function normalizeCitationArticle(
  trend: HomeTrend,
  url: string,
  proofIndex: number,
  category: CategoryDeepDiveCategory,
  article?: EvidenceArticleRecord
): EvidenceArticleRecord {
  const proof = findProofForCitation(trend, article, url, proofIndex);
  if (!article) {
    return synthesizeArticleRecord(trend, url, proofIndex, category);
  }

  const preferredSourceName =
    proof?.source && sourceLooksDomainish(article.sourceName)
      ? proof.source
      : article.sourceName;

  return {
    ...article,
    sourceName: preferredSourceName,
  };
}

function buildSectionMetadata(
  category: CategoryDeepDiveCategory,
  promptHash: string,
  sectionKey: CategoryDeepDiveSectionKey
): SectionGenerationMetadataMap[string] {
  return {
    surface: "deep-dive",
    category,
    sectionKey,
    sourceCategory: category,
    promptHash,
    generatedAtUtc: new Date().toISOString(),
  };
}

function formatSectionLabel(sectionId: string): string {
  return sectionId
    .split("-")
    .map((token) => token.charAt(0).toUpperCase() + token.slice(1))
    .join(" ");
}

export async function getCategoryTrendBySlug<TSectionId extends string>(
  slug: string,
  sectionIds: readonly TSectionId[],
  overviewCategory: "home-overview" | "beauty-overview"
): Promise<LocatedCategoryTrend<TSectionId> | null> {
  for (const sectionId of sectionIds) {
    // Check card pool first for incremental-refresh-enabled sections
    // (newly promoted cards may only exist in the pool, not in saved section data)
    if (isIncrementalRefreshEnabled(sectionId)) {
      const pool = await getCardPool(sectionId, overviewCategory);
      if (pool) {
        const poolTrend = pool.cards
          .filter((c) => c.status === "promoted")
          .find((c) => c.slug === slug);
        if (poolTrend) {
          return { sectionId, trend: poolTrend };
        }
      }
    }
    const section = await getSectionData<HomeTrendSection>(sectionId, overviewCategory);
    const trend = section?.data?.trends?.find((item) => item.slug === slug);
    if (trend) {
      return { sectionId, trend };
    }
  }
  return null;
}

function buildCitationUniverse(trend: HomeTrend): string[] {
  return uniq([trend.sourceUrl, ...(trend.citationUrls || [])].filter(Boolean) as string[]);
}

function buildSeedTrend(
  trend: HomeTrend,
  articlesByUrl: Map<string, EvidenceArticleRecord>,
  citationUniverse: string[]
): SeedTrend {
  const evidence = citationUniverse.map((url, index) => {
    const article = articlesByUrl.get(url);
    const matchingProof = findProofForCitation(trend, article, url, index);

    return {
      source: article?.sourceName || matchingProof?.source || trend.source,
      url,
      date: article?.effectiveDate || matchingProof?.timestamp || new Date().toISOString(),
      finding:
        matchingProof?.claim ||
        articleExcerpt(
          article || {
            id: 0,
            articleUrl: url,
            sourceName: trend.source,
            title: trend.title,
            description: trend.description,
            body: trend.description,
            effectiveDate: new Date().toISOString(),
            effectiveDateUnix: Date.now(),
            weight: 0,
            relevanceScore: 0,
            imageUrls: [],
            sourceUrl: url,
            listingUrl: url,
            rawHtmlPath: "",
            runId: "synthetic-fallback",
          }
        ),
    };
  });

  return {
    trend_name: trend.title,
    summary: trend.description,
    evidence,
  };
}

export function latestTimestamp(
  articles: EvidenceArticleRecord[],
  fallback = new Date().toISOString()
): string {
  return articles[0]?.effectiveDate || fallback;
}

export function scoreAuthority(article: EvidenceArticleRecord): number {
  const source = normalizeSourceName(article.sourceName);
  if (/wgsn|trend bible|future snoops|beauty matter|beauty independent|mintel|spate|euromonitor|circana|nielsen/.test(source)) {
    return 4;
  }
  if (/cnn|npr|designboom|dezeen|livingetc|architectural digest|vogue|who what wear|allure|glossy|wwd/.test(source)) {
    return 3;
  }
  if (/report|forecast|market|trade|consumer|editorial/.test(normalizeText(`${article.title} ${article.description}`))) {
    return 2;
  }
  return 1;
}

function scoreProductRelevance(article: EvidenceArticleRecord): number {
  const haystack = normalizeText(
    `${article.title} ${article.description} ${article.body.slice(0, 500)}`
  );
  let score = 0;
  if (/fragrance|perfume|parfum|body mist|hair perfume|eau|scent|musk|gourmand|allergen/.test(haystack)) {
    score += 3;
  }
  if (/launch|format|mist|spray|concentrate|reformulation|claims|compliance|prestige|mass/.test(haystack)) {
    score += 2;
  }
  return score;
}

export function selectSectionArticles(
  articles: EvidenceArticleRecord[],
  usedUrls: Set<string>,
  predicate: (article: EvidenceArticleRecord) => boolean,
  limit: number
): EvidenceArticleRecord[] {
  const selected: EvidenceArticleRecord[] = [];
  for (const article of articles) {
    if (usedUrls.has(article.articleUrl)) {
      continue;
    }
    if (!predicate(article)) {
      continue;
    }
    selected.push(article);
    usedUrls.add(article.articleUrl);
    if (selected.length >= limit) {
      break;
    }
  }
  return selected;
}

export function toCitationCard(
  article: EvidenceArticleRecord,
  hydrated?: HydratedTrendImages,
  summaryOverride?: string
): BeautyDeepDiveCitationCard {
  const hydratedImages = (hydrated?.citationImages || [])
    .filter(
      (image) =>
        image.citationUrl === article.articleUrl && image.originUrl === article.articleUrl
    )
    .map((image) => ({
      imageUrl: image.imageUrl,
      originUrl: image.originUrl,
      provider: image.strongVerified ? "claude-agent-sdk-verified" : "claude-agent-sdk",
    }));
  const fallbackImages = collectArticleImages(article);
  const alternativeImages = dedupeDeepDiveImages([...hydratedImages, ...fallbackImages]);
  const heroImageUrl = alternativeImages[0]?.imageUrl;

  // Scraped titles/excerpts/source names carry HTML entities (e.g. "&amp;", "&rsquo;",
  // "&eacute;") from source og:title/meta; decode so cards never render raw entities.
  const decodedTitle = decodeHtmlEntities(article.title);
  return {
    title: decodedTitle,
    summary: decodeHtmlEntities(summaryOverride || articleExcerpt(article)),
    sourceLabel: decodeHtmlEntities(article.sourceName),
    citationUrls: [article.articleUrl],
    imageUrl: heroImageUrl,
    imageAlt: decodedTitle,
    alternativeImages,
  };
}

interface ExtractedMetricCandidate {
  value: string;
  priority: number;
  labelHint: string;
}

function cleanMetricValue(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function extractInterestingMetricsFromClaim(claim: string): ExtractedMetricCandidate[] {
  const candidates: ExtractedMetricCandidate[] = [];
  const seen = new Set<string>();

  const push = (value: string, priority: number, labelHint: string) => {
    const cleaned = cleanMetricValue(value);
    if (!cleaned || /^0+(?:\.0+)?%$/.test(cleaned) || seen.has(cleaned.toLowerCase())) {
      return;
    }
    seen.add(cleaned.toLowerCase());
    candidates.push({ value: cleaned, priority, labelHint });
  };

  for (const match of claim.matchAll(/(?<!\d)\d+(?:\.\d+)?%/g)) {
    const value = match[0];
    const nearby = claim
      .slice(
        Math.max(0, (match.index || 0) - 48),
        Math.min(claim.length, (match.index || 0) + value.length + 48)
      )
      .toLowerCase();
    let labelHint = "Momentum signal";
    if (/interest|interested|consumers/.test(nearby)) {
      labelHint = "Consumer interest";
    } else if (/fragrance|scent|musk|gourmand/.test(nearby)) {
      labelHint = "Category signal";
    } else if (/growth|up|increase|rose|prestige|sales|launch/.test(nearby)) {
      labelHint = "Commercial growth";
    }
    push(value, 5, labelHint);
  }

  for (const match of claim.matchAll(/(?<!\d)\d+(?:\.\d+)?x(?![a-z])/gi)) {
    push(match[0], 4, "Scale multiplier");
  }

  for (const match of claim.matchAll(/\b(?:£|\$|€)\s?\d+(?:\.\d+)?\s*(?:m|mn|million|bn|billion)?\b/gi)) {
    push(match[0], 4, "Market value");
  }

  for (const match of claim.matchAll(/\b\d+(?:\.\d+)?\s*(?:m|mn|million|bn|billion|k)\b/gi)) {
    push(match[0], 3, "Market scale");
  }

  return candidates.sort((a, b) => b.priority - a.priority);
}

function findCitationUrlForProof(
  proof: NonNullable<HomeTrend["proofSummary"]>[number],
  articlesByUrl: Map<string, EvidenceArticleRecord>,
  citationUniverse: string[]
): string | null {
  for (const url of citationUniverse) {
    const article = articlesByUrl.get(url);
    const aliases = getArticleSourceAliases(article, url);
    if (proofMatchesAliases(proof, aliases)) {
      return url;
    }
  }
  return null;
}

function extractNumericCandidates(
  trend: HomeTrend,
  articlesByUrl: Map<string, EvidenceArticleRecord>,
  citationUniverse: string[]
): Array<{
  label: string;
  value: string;
  description: string;
  sourceLabel: string;
  citationUrls: string[];
  asOf?: string;
}> {
  const candidates: Array<{
    label: string;
    value: string;
    description: string;
    sourceLabel: string;
    citationUrls: string[];
    asOf?: string;
    priority: number;
  }> = [];

  const proofSummary = trend.proofSummary || [];
  for (const item of proofSummary) {
    const normalizedClaim = item.claim;
    const citationUrl = findCitationUrlForProof(item, articlesByUrl, citationUniverse);
    if (!citationUrl) {
      continue;
    }
    for (const metric of extractInterestingMetricsFromClaim(normalizedClaim)) {
      candidates.push({
        label: metric.labelHint,
        value: metric.value,
        description: summarizeText(normalizedClaim, 160),
        sourceLabel: item.source,
        citationUrls: [citationUrl],
        asOf: item.timestamp,
        priority: metric.priority,
      });
    }
  }

  return candidates
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 4)
    .map(({ priority: _priority, ...metric }) => metric);
}

function buildMetrics(
  trend: HomeTrend,
  articlesByUrl: Map<string, EvidenceArticleRecord>,
  citationUniverse: string[]
): BeautyDeepDiveMetric[] {
  return extractNumericCandidates(trend, articlesByUrl, citationUniverse).map((metric) => ({
    label: metric.label,
    value: metric.value,
    description: metric.description,
    sourceLabel: metric.sourceLabel,
    asOf: metric.asOf,
    citationUrls: metric.citationUrls,
  }));
}

export function buildStrategicTakeaways(
  trend: HomeTrend,
  strategicCategoryLabel: string
): BeautyDeepDiveData["strategicSoWhat"] {
  return {
    title: "Strategic So What",
    description:
      trend.whyItMatters ||
      `Use ${trend.title.toLowerCase()} as a citation-backed ${strategicCategoryLabel} direction rather than a broad mood-board theme.`,
    takeawaysTitle: "Summary",
    takeaways: [],
    timestamp: new Date().toISOString(),
  };
}

export function emptyValidationSummary(seedTrends: SeedTrend[]): ValidationSummary {
  return {
    totalImages: 0,
    validImages: 0,
    strongVerifiedImages: 0,
    citationsWithValidImage: 0,
    citationsWithStrongImage: 0,
    totalTrends: seedTrends.length,
    totalCitations: seedTrends.reduce(
      (sum, trend) => sum + (trend.evidence?.length ?? 0),
      0
    ),
    trendsWithHeroImage: 0,
    trendSummaries: seedTrends.map((trend) => ({
      trend_name: trend.trend_name,
      suggestedHeroCitationUrl: null,
      hero_image: null,
      citations: (trend.evidence || []).map((item) => ({
        source: item.source,
        url: item.url,
        date: item.date,
        finding: item.finding,
        requestedImages: 0,
        validImages: 0,
        strongVerifiedImages: 0,
        images: [],
      })),
      validImages: 0,
      strongVerifiedImages: 0,
      citationsWithValidImage: 0,
      citationsWithStrongImage: 0,
    })),
  };
}

export function emptyHydrationDebug(): CategoryDeepDiveDebugArtifact<string>["imageHydrationDebug"] {
  return {
    stages: [],
    usedAgentRepair: false,
    usedWebfetchRepair: false,
  };
}

export function buildEmptyHydrationResult(
  seedTrends: SeedTrend[]
): HydrateCitationImagesResult {
  return {
    imagesByTrendName: new Map(),
    summary: emptyValidationSummary(seedTrends),
    debug: emptyHydrationDebug(),
  };
}

export async function hydrateWithTimeoutFallback(options: {
  seedTrends: SeedTrend[];
  hydrate: (seedTrends: SeedTrend[]) => Promise<HydrateCitationImagesResult>;
  timeoutMs: number;
}): Promise<HydrateCitationImagesResult> {
  const { seedTrends, hydrate, timeoutMs } = options;
  try {
    return await Promise.race([
      hydrate(seedTrends),
      new Promise<HydrateCitationImagesResult>((resolve) => {
        setTimeout(() => {
          resolve(buildEmptyHydrationResult(seedTrends));
        }, timeoutMs);
      }),
    ]);
  } catch {
    return buildEmptyHydrationResult(seedTrends);
  }
}

export function sortArticlesForSections(articles: EvidenceArticleRecord[]): EvidenceArticleRecord[] {
  return [...articles].sort((a, b) => {
    const authority = scoreAuthority(b) - scoreAuthority(a);
    if (authority !== 0) {
      return authority;
    }
    const product = scoreProductRelevance(b) - scoreProductRelevance(a);
    if (product !== 0) {
      return product;
    }
    return b.effectiveDateUnix - a.effectiveDateUnix;
  });
}

export async function buildCategoryDeepDiveDataWithDebug<TSectionId extends string>(
  options: CategoryDeepDiveBuildOptions<TSectionId>
): Promise<CategoryDeepDiveBuildResult<TSectionId> | null> {
  const { category, policy, promptHash, sectionId, slug, trend } = options;
  const baseCitationUniverse = buildCitationUniverse(trend);
  const discoveredSupport = options.discoverSupport
    ? await options.discoverSupport(sectionId, trend)
    : null;
  const citationUniverse = uniq([
    ...baseCitationUniverse,
    ...(discoveredSupport?.selectedUrls || []),
  ]);
  if (citationUniverse.length === 0) {
    return null;
  }

  const fetched = await collectEvidenceForUrls({
    category,
    urls: citationUniverse,
    approvedOnly: false,
  });

  const fetchedArticleByUrl = new Map(
    fetched.records.map((article) => [article.articleUrl, article] as const)
  );
  const orderedArticles = citationUniverse
    .map((url, index) =>
      normalizeCitationArticle(trend, url, index, category, fetchedArticleByUrl.get(url))
    )
    .filter((article): article is EvidenceArticleRecord => Boolean(article));
  if (orderedArticles.length === 0) {
    return null;
  }
  const sourceQuality = filterEvidenceArticlesForDeepDive({
    articles: orderedArticles,
    trendTitle: trend.title,
    trendDescription: trend.description,
  });
  const qualityArticles = sourceQuality.keptArticles;
  const qualityCitationUniverse = qualityArticles.map((article) => article.articleUrl);
  if (qualityArticles.length === 0) {
    return null;
  }

  const articleByUrl = new Map(
    qualityArticles.map((article) => [article.articleUrl, article] as const)
  );
  const seedTrend = buildSeedTrend(trend, articleByUrl, qualityCitationUniverse);
  const hydration = await options.hydrate([seedTrend]);
  const hydratedImages = hydration.imagesByTrendName.get(trend.title);

  const usedUrls = new Set<string>();
  const sortedArticles = sortArticlesForSections(qualityArticles);
  const keyProofArticles = selectSectionArticles(
    sortedArticles,
    usedUrls,
    () => true,
    sortedArticles.length
  );
  const pressArticles = selectSectionArticles(
    sortedArticles,
    usedUrls,
    policy.isEditorialArticle,
    2
  );
  const productArticles = selectSectionArticles(
    sortedArticles,
    usedUrls,
    policy.isProductImpactArticle,
    2
  );
  const academicArticles: EvidenceArticleRecord[] = [];

  const heroArticle =
    qualityArticles.find((article) => article.articleUrl === hydratedImages?.heroImageOriginUrl) ||
    qualityArticles[0];
  const heroCitationUrls = heroArticle
    ? [heroArticle.articleUrl]
    : qualityCitationUniverse.slice(0, 1);
  const heroAlternativeImages = dedupeDeepDiveImages(
    (heroArticle ? toCitationCard(heroArticle, hydratedImages).alternativeImages : null) ||
      trend.alternativeImages ||
      []
  );

  const finalData: BeautyDeepDiveData = {
    slug,
    category,
    trendLabel: formatSectionLabel(sectionId),
    title: trend.title,
    heroDescription: trend.description,
    heroImageUrl:
      hydratedImages?.heroImageUrl || heroAlternativeImages?.[0]?.imageUrl || trend.imageUrl,
    heroImageAlt: trend.imageAlt || trend.title,
    heroCitationUrls,
    heroAlternativeImages: heroAlternativeImages || trend.alternativeImages || [],
    heroQuote:
      trend.proofSummary?.[0]?.claim ||
      (heroArticle ? articleExcerpt(heroArticle) : trend.description),
    heroTimestamp: latestTimestamp(qualityArticles, new Date().toISOString()),
    keyProofPoints: {
      title: "Key Sources",
      subtitle: "The strongest bounded evidence behind the trend thesis.",
      timestamp: latestTimestamp(keyProofArticles),
      items: keyProofArticles.map((article) => toCitationCard(article, hydratedImages)),
    },
    marketDynamics: {
      title: "Market Dynamics",
      subtitle: "Grounded statistics and quantitative signals from the same citation pack.",
      timestamp: latestTimestamp(qualityArticles),
      metrics: buildMetrics(trend, articleByUrl, qualityCitationUniverse),
    },
    industryIntelligence: undefined,
    academicReports: academicArticles.length
      ? {
          title: "Academic Reports",
          subtitle: "Research-led validation from the bounded citation universe.",
          timestamp: latestTimestamp(academicArticles),
          items: academicArticles.map((article) => toCitationCard(article, hydratedImages)),
        }
      : undefined,
    pressNews: pressArticles.length
      ? {
          title: "Press & News",
          subtitle: "Editorial coverage translating the signal into mainstream culture.",
          timestamp: latestTimestamp(pressArticles),
          items: pressArticles.map((article) => toCitationCard(article, hydratedImages)),
        }
      : undefined,
    productImpacts: productArticles.length
      ? {
          title: "Product Impacts",
          subtitle: policy.productImpactsSubtitle,
          timestamp: latestTimestamp(productArticles),
          items: productArticles.map((article) =>
            toCitationCard(
              article,
              hydratedImages,
              summarizeText(
                `${articleExcerpt(article)} ${trend.whyItMatters || ""}`,
                220
              )
            )
          ),
        }
      : undefined,
    ingredientTrends: undefined,
    strategicSoWhat: buildStrategicTakeaways(trend, policy.strategicCategoryLabel),
    sectionGenerationMetadata: {
      keyProofPoints: buildSectionMetadata(category, promptHash, "keyProofPoints"),
      marketDynamics: buildSectionMetadata(category, promptHash, "marketDynamics"),
      ...(pressArticles.length
        ? { pressNews: buildSectionMetadata(category, promptHash, "pressNews") }
        : {}),
      ...(productArticles.length
        ? {
            productImpacts: buildSectionMetadata(category, promptHash, "productImpacts"),
          }
        : {}),
      strategicSoWhat: buildSectionMetadata(category, promptHash, "strategicSoWhat"),
    },
  };

  return {
    data: finalData,
    debug: {
      slug,
      sectionId,
      trendTitle: trend.title,
      promptHash,
      citationUniverse,
      baseCitationUniverse,
      discoveredSupport: discoveredSupport
        ? {
            enabled: true,
            methodId: discoveredSupport.methodId,
            provider: discoveredSupport.provider,
            refiner: discoveredSupport.refiner,
            llmConfig: discoveredSupport.llmConfig || null,
            query: {
              titleTerms: discoveredSupport.query.titleTerms,
              descriptionTerms: discoveredSupport.query.descriptionTerms,
              notesTerms: discoveredSupport.query.notesTerms,
              proofTerms: discoveredSupport.query.proofTerms,
              whyTerms: discoveredSupport.query.whyTerms,
              coreTerms: discoveredSupport.query.coreTerms,
              anchorTerms: discoveredSupport.query.anchorTerms,
              strictTerms: discoveredSupport.query.strictTerms,
              broadTerms: discoveredSupport.query.broadTerms,
            },
            candidateCount: discoveredSupport.candidates.length,
            candidates: discoveredSupport.candidates.map((candidate) => ({
              url: candidate.article.articleUrl,
              source: candidate.article.sourceName,
              title: candidate.article.title,
              effectiveDate: candidate.article.effectiveDate,
              matchedPolicyKeys: candidate.matchedPolicyKeys,
              matchedTerms: candidate.matchedTerms,
              matchedCoreTerms: candidate.matchedCoreTerms,
              score: candidate.score,
              matchScore: candidate.matchScore,
              sourcePriority: candidate.sourcePriority,
              relevanceScore: candidate.article.relevanceScore,
            })),
            selectedUrls: discoveredSupport.selectedUrls,
            hubBackfill: discoveredSupport.hubBackfill,
            rawDebug: discoveredSupport.rawDebug,
          }
        : {
            enabled: false,
            candidateCount: 0,
            candidates: [],
            selectedUrls: [],
            llmConfig: null,
            hubBackfill: {
              discoveredCitationUrls: [],
              mergedCitationUrls: citationUniverse,
              recommendedSourceUrl: trend.sourceUrl,
            },
          },
      citationFetch: {
        fetchedCount: fetched.records.length,
        rejectedUrls: fetched.rejectedUrls,
        fetchedArticles: orderedArticles.map((article) => ({
          url: article.articleUrl,
          retrievalSource:
            fetched.recordSources.find((item) => item.url === article.articleUrl)?.source ||
            "synthetic-fallback",
          source: article.sourceName,
          title: article.title,
          effectiveDate: article.effectiveDate,
          imageCount: article.imageUrls.length,
          bodyLength: article.body.length,
        })),
      },
      sourceQuality: {
        removedUrls: sourceQuality.decisions
          .filter((item) => item.decision.action === "remove")
          .map((item) => ({
            url: item.article.articleUrl,
            action: item.decision.action,
            reasons: item.decision.reasons,
            freshnessBasis: item.decision.freshness.basis,
            freshnessDate: item.decision.freshness.date,
            urlClass: item.decision.urlClass,
          })),
      },
      seedTrend,
      imageHydrationSummary: hydration.summary,
      imageHydrationDebug: hydration.debug,
      finalSectionAssignments: {
        keyProofPoints: keyProofArticles.map((article) => article.articleUrl),
        industryIntelligence: [],
        academicReports: academicArticles.map((article) => article.articleUrl),
        pressNews: pressArticles.map((article) => article.articleUrl),
        productImpacts: productArticles.map((article) => article.articleUrl),
      },
      finalData,
    },
  };
}
