import "server-only";

import type { HomeTrend, HomeTrendSection, TrendImage } from "@/types/home";
import type {
  BeautyDeepDiveCitationCard,
  BeautyDeepDiveData,
  BeautyDeepDiveMetric,
  BeautyIngredientTrendItem,
} from "@/types/deep-dive-beauty";
import type { SectionGenerationMetadataEntry } from "@/types/regeneration";
import { getSectionData, hashPrompt } from "@/lib/data";
import {
  DEFAULT_STRUCTURED_GENERATION_MODEL,
  generateStructuredJSON,
} from "@/lib/openai";
import { getTrendGenerationPolicy } from "@/lib/trend-policies";
import {
  getArticlesByUrls,
  searchArticlesByTerms,
  type EvidenceArticleRecord,
} from "@/lib/trend-evidence";
import { normalizeSourceName } from "@/lib/sources";
import { isLowSignalImageUrl } from "@/lib/image-sourcing";

const BEAUTY_HUB_SECTION_IDS = [
  "sustained",
  "emerging",
  "point-in-time",
  "mindset",
  "retailer",
] as const;

const AGENCY_SOURCES = new Set([
  "mintel",
  "wgsn",
  "euromonitor",
  "british beauty council",
  "spate",
]);

const INDUSTRY_TERMS = [
  "report",
  "forecast",
  "intelligence",
  "market",
  "consumer",
  "retail",
  "trend",
];

const ACADEMIC_TERMS = [
  "clinical",
  "study",
  "research",
  "dermatolog",
  "efficacy",
  "trial",
  "science",
];

const PRODUCT_TERMS = [
  "launch",
  "brand",
  "product",
  "serum",
  "cream",
  "mask",
  "makeup",
  "fragrance",
  "collection",
  "retail",
  "boots",
  "space nk",
  "sephora",
  "selfridges",
  "cult beauty",
  "lookfantastic",
];

const INGREDIENT_TERMS = [
  "ingredient",
  "formula",
  "active",
  "pdrn",
  "peptide",
  "retinol",
  "niacinamide",
  "ceramide",
  "collagen",
  "barrier",
  "spicule",
  "exosome",
  "biotech",
  "postbiotic",
  "probiotic",
  "acid",
];

const GENERIC_SUPPORT_TERMS = new Set([
  "beauty",
  "skincare",
  "skin",
  "care",
  "trend",
  "trends",
  "consumer",
  "consumers",
  "product",
  "products",
  "brand",
  "brands",
  "retail",
  "retailers",
  "launch",
  "launches",
  "editorial",
  "coverage",
  "positioning",
  "commercial",
  "market",
  "daily",
  "routine",
  "routines",
  "beautypro",
]);

function uniq<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/&[^;\s]+;/g, " ")
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function summarizeText(value: string, maxLength = 220): string {
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLength) {
    return cleaned;
  }
  return `${cleaned.slice(0, maxLength - 1).trimEnd()}…`;
}

function getExcerpt(article: EvidenceArticleRecord): string {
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

function collectAlternativeImages(
  article: EvidenceArticleRecord,
  limit = 4
): TrendImage[] {
  return uniq(article.imageUrls.filter(Boolean))
    .filter((imageUrl) => !isLowSignalImageUrl(imageUrl))
    .slice(0, limit)
    .map((imageUrl) => ({
      imageUrl,
      originUrl: article.articleUrl,
      provider: "scraped",
    }));
}

function getPrimaryImage(article: EvidenceArticleRecord): {
  imageUrl?: string;
  imageAlt?: string;
  alternativeImages?: TrendImage[];
} {
  const alternativeImages = collectAlternativeImages(article);
  const primary = alternativeImages[0];
  if (!primary) {
    return {};
  }
  return {
    imageUrl: primary.imageUrl,
    imageAlt: article.title,
    alternativeImages,
  };
}

function recordToCitationCard(article: EvidenceArticleRecord): BeautyDeepDiveCitationCard {
  const imageData = getPrimaryImage(article);
  return {
    title: article.title,
    summary: getExcerpt(article),
    sourceLabel: article.sourceName,
    citationUrls: [article.articleUrl],
    imageUrl: imageData.imageUrl,
    imageAlt: imageData.imageAlt,
    alternativeImages: imageData.alternativeImages,
  };
}

function getIngredientName(article: EvidenceArticleRecord): string {
  const normalized = normalizeText(
    `${article.title} ${article.description} ${article.body.slice(0, 300)}`
  );
  for (const term of INGREDIENT_TERMS) {
    if (normalized.includes(term)) {
      return term.toUpperCase() === term ? term : term.replace(/\b\w/g, (m) => m.toUpperCase());
    }
  }
  return article.title.split(":")[0].split(" - ")[0].trim();
}

function recordToIngredientItem(article: EvidenceArticleRecord): BeautyIngredientTrendItem {
  const imageData = getPrimaryImage(article);
  return {
    ingredient: getIngredientName(article),
    summary: getExcerpt(article),
    sourceLabel: article.sourceName,
    citationUrls: [article.articleUrl],
    imageUrl: imageData.imageUrl,
    imageAlt: imageData.imageAlt,
    alternativeImages: imageData.alternativeImages,
  };
}

function scoreByTerms(article: EvidenceArticleRecord, terms: string[]): number {
  const haystack = normalizeText(
    `${article.title} ${article.description} ${article.body.slice(0, 500)}`
  );
  let score = 0;
  for (const term of terms) {
    if (haystack.includes(normalizeText(term))) {
      score += 2;
    }
  }
  return score;
}

function buildAnchorTerms(trend: HomeTrend): string[] {
  return uniq(
    normalizeText(
      `${trend.title} ${trend.description} ${trend.notesForDeepDive || ""} ${trend.whyItMatters || ""} ${(trend.proofSummary || [])
        .map((item) => `${item.claim} ${item.source}`)
        .join(" ")}`
    )
      .split(" ")
      .filter(
        (token) => token.length >= 4 && !GENERIC_SUPPORT_TERMS.has(token)
      )
      .slice(0, 20)
  );
}

function buildEvidenceAnchorTerms(trend: HomeTrend): string[] {
  return uniq(
    normalizeText(
      `${trend.title} ${(trend.proofSummary || [])
        .map((item) => `${item.claim} ${item.source}`)
        .join(" ")}`
    )
      .split(" ")
      .filter(
        (token) => token.length >= 4 && !GENERIC_SUPPORT_TERMS.has(token)
      )
      .slice(0, 16)
  );
}

function countMatches(article: EvidenceArticleRecord, terms: string[]): number {
  const haystack = normalizeText(
    `${article.title} ${article.description} ${article.body.slice(0, 500)}`
  );
  let count = 0;
  for (const term of terms) {
    if (haystack.includes(normalizeText(term))) {
      count += 1;
    }
  }
  return count;
}

function sortBySupport(
  articles: EvidenceArticleRecord[],
  terms: string[],
  anchorTerms: string[] = [],
  preferredUrls: Set<string> = new Set(),
  preferredSources: Set<string> = new Set()
): EvidenceArticleRecord[] {
  return [...articles].sort((a, b) => {
    const scoreFor = (article: EvidenceArticleRecord) => {
      let score = scoreByTerms(article, terms);
      score += countMatches(article, anchorTerms) * 5;
      if (preferredUrls.has(article.articleUrl)) {
        score += 20;
      }
      if (preferredSources.has(normalizeSourceName(article.sourceName))) {
        score += 8;
      }
      return score;
    };
    const scoreDiff = scoreFor(b) - scoreFor(a);
    if (scoreDiff !== 0) {
      return scoreDiff;
    }
    return b.effectiveDateUnix - a.effectiveDateUnix;
  });
}

function filterByAnchorSupport(
  articles: EvidenceArticleRecord[],
  anchorTerms: string[],
  fallbackUrls: Set<string>,
  minimumMatches = 1
): EvidenceArticleRecord[] {
  if (anchorTerms.length === 0) {
    return articles;
  }
  return articles.filter((article) => {
    if (fallbackUrls.has(article.articleUrl)) {
      return true;
    }
    return countMatches(article, anchorTerms) >= minimumMatches;
  });
}

function isYouthFocusedTrend(trend: HomeTrend): boolean {
  const normalized = normalizeText(
    `${trend.title} ${trend.description} ${(trend.proofSummary || [])
      .map((item) => item.claim)
      .join(" ")}`
  );
  return /(teen|tween|gen alpha|kids|youth|young skin|parents)/.test(normalized);
}

function removeConflictingArticles(
  trend: HomeTrend,
  articles: EvidenceArticleRecord[]
): EvidenceArticleRecord[] {
  if (!isYouthFocusedTrend(trend)) {
    return articles;
  }

  return articles.filter((article) => {
    const haystack = normalizeText(`${article.title} ${article.description}`);
    const explicitlyYouthRelevant =
      /(teen|tween|gen alpha|kids|young skin|youth|parents)/.test(haystack);
    const conflictingAudience =
      /(adult|mature skin|anti aging|luxury skincare|medical aesthetics)/.test(
        haystack
      );
    return explicitlyYouthRelevant || !conflictingAudience;
  });
}

interface SectionCurationResult {
  selectedUrls: string[];
  hideSection?: boolean;
}

async function curateSectionArticlesWithLlm(
  trend: HomeTrend,
  sectionTitle: string,
  sectionGoal: string,
  candidates: EvidenceArticleRecord[],
  maxItems: number
): Promise<EvidenceArticleRecord[]> {
  if (candidates.length === 0) {
    return [];
  }

  const payload = candidates.slice(0, 10).map((article) => ({
    url: article.articleUrl,
    source: article.sourceName,
    title: article.title,
    description: article.description || "",
    publishedAt: article.effectiveDate,
  }));

  try {
    const result = await generateStructuredJSON<SectionCurationResult>({
      model: DEFAULT_STRUCTURED_GENERATION_MODEL,
      apiMode: "responses",
      reasoningEffort: "medium",
      maxTokens: 1200,
      systemPrompt: [
        "You are an evidence-grounded beauty trend editor.",
        "Choose only the candidate articles that genuinely support the requested deep-dive section for the specific beauty trend.",
        "Do not pick generic beauty coverage, off-trend pieces, or articles that only match on vague language.",
        "Reject candidates whose audience, use case, ingredient focus, or commercial framing conflicts with the trend title and description.",
        "Examples of conflicts to reject: adult or mature-skin stories for teen trends, luxury slowdown stories for youth-accessibility trends, unrelated actives for audience-led trends.",
        "If the candidate pool is weak, return an empty array and hideSection=true.",
        "Respond with valid JSON only.",
      ].join(" "),
      userPrompt: JSON.stringify(
        {
          trend: {
            title: trend.title,
            description: trend.description,
            source: trend.source,
            sourceUrl: trend.sourceUrl,
            citationUrls: trend.citationUrls || [],
            proofSummary: trend.proofSummary || [],
            notesForDeepDive: trend.notesForDeepDive || "",
            whyItMatters: trend.whyItMatters || "",
          },
          section: {
            title: sectionTitle,
            goal: sectionGoal,
            maxItems,
          },
          candidates: payload,
          outputSchema: {
            selectedUrls: ["string"],
            hideSection: "boolean",
          },
        },
        null,
        2
      ),
    });

    if (result.hideSection || !Array.isArray(result.selectedUrls)) {
      return [];
    }

    const rank = new Map(result.selectedUrls.map((url, index) => [url, index]));
    return candidates
      .filter((article) => rank.has(article.articleUrl))
      .sort(
        (a, b) =>
          (rank.get(a.articleUrl) ?? Number.MAX_SAFE_INTEGER) -
          (rank.get(b.articleUrl) ?? Number.MAX_SAFE_INTEGER)
      )
      .slice(0, maxItems);
  } catch (error) {
    console.error(`Beauty deep-dive ${sectionTitle} curation failed:`, error);
    return candidates.slice(0, maxItems);
  }
}

function selectDistinctArticles(
  articles: EvidenceArticleRecord[],
  limit: number,
  assignedUrls: Set<string>
): EvidenceArticleRecord[] {
  const selected: EvidenceArticleRecord[] = [];
  const seenSources = new Set<string>();
  for (const article of articles) {
    if (assignedUrls.has(article.articleUrl)) {
      continue;
    }
    const normalizedSource = normalizeSourceName(article.sourceName);
    if (seenSources.has(normalizedSource) && selected.length < limit - 1) {
      continue;
    }
    selected.push(article);
    seenSources.add(normalizedSource);
    assignedUrls.add(article.articleUrl);
    if (selected.length >= limit) {
      break;
    }
  }
  return selected;
}

function appendMissingDistinctArticles(
  selected: EvidenceArticleRecord[],
  candidates: EvidenceArticleRecord[],
  limit: number
): EvidenceArticleRecord[] {
  const next = [...selected];
  const seenUrls = new Set(next.map((article) => article.articleUrl));

  for (const article of candidates) {
    if (next.length >= limit) {
      break;
    }
    if (seenUrls.has(article.articleUrl)) {
      continue;
    }
    next.push(article);
    seenUrls.add(article.articleUrl);
  }

  return next;
}

function ensurePreferredArticlesIncluded(
  selected: EvidenceArticleRecord[],
  preferredArticles: EvidenceArticleRecord[],
  limit: number
): EvidenceArticleRecord[] {
  const next = [...selected];
  const selectedUrls = new Set(next.map((article) => article.articleUrl));
  const preferredUrls = new Set(preferredArticles.map((article) => article.articleUrl));

  for (const article of preferredArticles) {
    if (selectedUrls.has(article.articleUrl)) {
      continue;
    }

    if (next.length < limit) {
      next.push(article);
      selectedUrls.add(article.articleUrl);
      continue;
    }

    const replaceIndex = next.findIndex(
      (candidate) => !preferredUrls.has(candidate.articleUrl)
    );
    if (replaceIndex >= 0) {
      selectedUrls.delete(next[replaceIndex].articleUrl);
      next[replaceIndex] = article;
      selectedUrls.add(article.articleUrl);
    }
  }

  return next.slice(0, limit);
}

function groupTimestamp(articles: EvidenceArticleRecord[]): string {
  const latest = [...articles]
    .sort((a, b) => b.effectiveDateUnix - a.effectiveDateUnix)[0]
    ?.effectiveDate;
  if (!latest) {
    return new Date().toISOString();
  }
  return latest;
}

async function getBeautyTrendBySlug(
  slug: string
): Promise<
  | {
      sectionId: string;
      trend: HomeTrend;
      matches: Array<{ sectionId: string; trend: HomeTrend }>;
    }
  | null
> {
  const matches: Array<{ sectionId: string; trend: HomeTrend }> = [];
  for (const sectionId of BEAUTY_HUB_SECTION_IDS) {
    const section = await getSectionData<HomeTrendSection>(
      sectionId,
      "beauty-overview"
    );
    const trend = section?.data?.trends?.find((item) => item.slug === slug);
    if (trend) {
      matches.push({ sectionId, trend });
    }
  }
  if (matches.length === 0) {
    return null;
  }
  return {
    sectionId: matches[0].sectionId,
    trend: matches[0].trend,
    matches,
  };
}

async function getSectionArticles(
  sectionKey:
    | "proofPoints"
    | "industryIntelligence"
    | "academicReports"
    | "pressNews"
    | "productImpacts"
    | "ingredientTrends",
  terms: string[]
): Promise<EvidenceArticleRecord[]> {
  const policyKeyMap = {
    proofPoints: "stats",
    industryIntelligence: "intelligence",
    academicReports: "academicReports",
    pressNews: "pressPulse",
    productImpacts: "retailAudit",
    ingredientTrends: "ingredients",
  } as const;

  const policy = await getTrendGenerationPolicy({
    surface: "deep-dive",
    category: "beauty",
    sectionKey: policyKeyMap[sectionKey],
  });
  return searchArticlesByTerms(policy, terms, 24);
}

function buildMetrics(
  trend: HomeTrend,
  relatedArticles: EvidenceArticleRecord[],
  timestamp: string,
  assignedUrls: Set<string>
): BeautyDeepDiveMetric[] {
  const distinctSources = new Set(
    relatedArticles.map((article) => normalizeSourceName(article.sourceName))
  ).size;
  const recent90 = relatedArticles.filter((article) => {
    const ageMs = Date.now() - article.effectiveDateUnix;
    return ageMs <= 90 * 24 * 60 * 60 * 1000;
  });
  const retailerCoverage = relatedArticles.filter((article) =>
    /(boots|sephora|space nk|selfridges|cult beauty|lookfantastic)/i.test(
      `${article.title} ${article.description} ${article.body.slice(0, 240)}`
    )
  );
  const reserveMetricUrls = (articles: EvidenceArticleRecord[], limit: number) => {
    const selected: string[] = [];
    for (const article of articles) {
      if (selected.length >= limit) {
        break;
      }
      if (assignedUrls.has(article.articleUrl)) {
        continue;
      }
      assignedUrls.add(article.articleUrl);
      selected.push(article.articleUrl);
    }
    return selected;
  };

  const metricRelevantUrls = reserveMetricUrls(relatedArticles, 2);
  const metricDistinctSourceUrls = reserveMetricUrls(
    relatedArticles.filter((article, index, arr) => {
      const normalizedSource = normalizeSourceName(article.sourceName);
      return (
        arr.findIndex(
          (candidate) => normalizeSourceName(candidate.sourceName) === normalizedSource
        ) === index
      );
    }),
    2
  );
  const metricRecentUrls = reserveMetricUrls(recent90, 2);
  const metricRetailUrls = reserveMetricUrls(retailerCoverage, 2);

  return [
    {
      label: "Relevant articles",
      value: String(relatedArticles.length),
      description: `Unique scraped Beauty articles supporting ${trend.title.toLowerCase()} in the current evidence set.`,
      citationUrls: metricRelevantUrls,
      asOf: timestamp,
    },
    {
      label: "Distinct sources",
      value: String(distinctSources),
      description: `Approved Beauty sources represented across the current deep-dive evidence pack.`,
      citationUrls: metricDistinctSourceUrls,
      asOf: timestamp,
    },
    {
      label: "Last 90 days",
      value: String(recent90.length),
      description: "Relevant articles published within the latest 90-day window.",
      citationUrls: metricRecentUrls,
      asOf: timestamp,
    },
    {
      label: "Retail mentions",
      value: String(retailerCoverage.length),
      description: "Articles in the evidence set that explicitly connect the trend to retailer or channel rollout.",
      citationUrls: metricRetailUrls,
      asOf: timestamp,
    },
  ];
}

function isIndustryArticle(article: EvidenceArticleRecord): boolean {
  const normalizedSource = normalizeSourceName(article.sourceName);
  const haystack = normalizeText(`${article.title} ${article.description}`);
  return (
    AGENCY_SOURCES.has(normalizedSource) ||
    INDUSTRY_TERMS.some((term) => haystack.includes(term))
  );
}

function isAcademicArticle(article: EvidenceArticleRecord): boolean {
  const haystack = normalizeText(
    `${article.title} ${article.description} ${article.body.slice(0, 280)}`
  );
  return ACADEMIC_TERMS.some((term) => haystack.includes(term));
}

function isIngredientArticle(article: EvidenceArticleRecord): boolean {
  const haystack = normalizeText(
    `${article.title} ${article.description} ${article.body.slice(0, 320)}`
  );
  return INGREDIENT_TERMS.some((term) => haystack.includes(term));
}

function isProductArticle(article: EvidenceArticleRecord): boolean {
  const haystack = normalizeText(
    `${article.title} ${article.description} ${article.body.slice(0, 320)}`
  );
  return PRODUCT_TERMS.some((term) => haystack.includes(term));
}

function mergeArticles(...groups: EvidenceArticleRecord[][]): EvidenceArticleRecord[] {
  const map = new Map<string, EvidenceArticleRecord>();
  for (const group of groups) {
    for (const article of group) {
      if (!map.has(article.articleUrl)) {
        map.set(article.articleUrl, article);
      }
    }
  }
  return [...map.values()].sort((a, b) => b.effectiveDateUnix - a.effectiveDateUnix);
}

function buildMetadata(
  sectionKey: string
): SectionGenerationMetadataEntry {
  return {
    surface: "deep-dive",
    category: "beauty",
    sectionKey,
    sourceCategory: "beauty",
    promptHash: hashPrompt(`beauty-deep-dive-builder:${sectionKey}:scraped-evidence`),
    generatedAtUtc: new Date().toISOString(),
  };
}

export async function buildBeautyDeepDiveData(
  slug: string
): Promise<BeautyDeepDiveData | null> {
  const located = await getBeautyTrendBySlug(slug);
  if (!located) {
    return null;
  }

  const { sectionId, trend, matches } = located;
  const preferredUrls = new Set(
    uniq(
      matches.flatMap(({ trend: matchedTrend }) =>
        [
          matchedTrend.sourceUrl,
          ...(matchedTrend.citationUrls || []),
          ...((matchedTrend.alternativeImages || []).map((image) => image.originUrl)),
        ].filter(Boolean)
      ) as string[]
    )
  );
  const preferredSources = new Set(
    matches
      .flatMap(({ trend: matchedTrend }) => [
        matchedTrend.source,
        ...(matchedTrend.proofSummary || []).map((item) => item.source),
      ])
      .map((source) => normalizeSourceName(source || ""))
      .filter(Boolean)
  );
  const mergedTrendText = matches
    .map(
      ({ trend: matchedTrend }) =>
        `${matchedTrend.title} ${matchedTrend.description} ${
          matchedTrend.notesForDeepDive || ""
        } ${matchedTrend.whyItMatters || ""} ${(matchedTrend.proofSummary || [])
          .map((item) => `${item.claim} ${item.source}`)
          .join(" ")}`
    )
    .join(" ");
  const mergedAnchorTerms = uniq(
    normalizeText(mergedTrendText)
      .split(" ")
      .filter((token) => token.length >= 4 && !GENERIC_SUPPORT_TERMS.has(token))
      .slice(0, 24)
  );
  const anchorTerms = uniq([...buildAnchorTerms(trend), ...mergedAnchorTerms]).slice(0, 24);
  const evidenceAnchorTerms = uniq([
    ...buildEvidenceAnchorTerms(trend),
    ...mergedAnchorTerms,
  ]).slice(0, 20);
  const titleTerms = uniq(
    normalizeText(
      `${mergedTrendText}`
    )
      .split(" ")
      .filter((token) => token.length >= 4)
      .slice(0, 14)
  );

  const citedArticles = await getArticlesByUrls([...preferredUrls]);
  const proofMatches = await getSectionArticles("proofPoints", titleTerms);
  const industryMatches = await getSectionArticles("industryIntelligence", titleTerms);
  const academicMatches = await getSectionArticles("academicReports", titleTerms);
  const pressMatches = await getSectionArticles("pressNews", titleTerms);
  const productMatches = await getSectionArticles("productImpacts", titleTerms);
  const ingredientMatches = await getSectionArticles("ingredientTrends", titleTerms);

  const allRelatedArticles = mergeArticles(
    citedArticles,
    proofMatches,
    industryMatches,
    academicMatches,
    pressMatches,
    productMatches,
    ingredientMatches
  );
  const proofMaxItems = Math.min(6, Math.max(4, preferredUrls.size || 0));

  const assignedUrls = new Set<string>();
  const heroArticle = citedArticles[0] || allRelatedArticles[0] || null;
  if (heroArticle) {
    assignedUrls.add(heroArticle.articleUrl);
  }
  const proofCandidates = selectDistinctArticles(
    sortBySupport(
      mergeArticles(citedArticles, proofMatches, pressMatches),
      titleTerms,
      anchorTerms,
      preferredUrls,
      preferredSources
    ),
    5,
    assignedUrls
  );
  const proofArticles = await curateSectionArticlesWithLlm(
    trend,
    "Key Sources",
    "Select the strongest direct proof articles for the trend. These should be the clearest, most on-trend citations, ideally including the hub card citations.",
    proofCandidates,
    proofMaxItems
  );
  const industryArticles = selectDistinctArticles(
    sortBySupport(
      filterByAnchorSupport(
        mergeArticles(industryMatches, citedArticles).filter(isIndustryArticle),
        evidenceAnchorTerms,
        preferredUrls
      ),
      titleTerms,
      anchorTerms,
      preferredUrls,
      preferredSources
    ),
    3,
    assignedUrls
  );
  const academicCandidates = selectDistinctArticles(
    sortBySupport(
      filterByAnchorSupport(
        mergeArticles(academicMatches, ingredientMatches, citedArticles).filter(
          isAcademicArticle
        ),
        evidenceAnchorTerms,
        preferredUrls
      ),
      titleTerms,
      anchorTerms,
      preferredUrls,
      preferredSources
    ),
    5,
    assignedUrls
  );
  const academicArticles = await curateSectionArticlesWithLlm(
    trend,
    "Academic Reports",
    "Select only research-led, clinical, efficacy, ingredient, or expert-guidance articles that directly support this beauty trend. Hide the section if there is no strong evidence.",
    academicCandidates,
    3
  );
  const pressCandidates = selectDistinctArticles(
    sortBySupport(
      filterByAnchorSupport(
        mergeArticles(pressMatches, citedArticles).filter(
          (article) => !isIndustryArticle(article)
        ),
        evidenceAnchorTerms,
        preferredUrls
      ),
      titleTerms,
      anchorTerms,
      preferredUrls,
      preferredSources
    ),
    6,
    assignedUrls
  );
  const pressArticles = await curateSectionArticlesWithLlm(
    trend,
    "Press & News",
    "Select only editorial or publication coverage that directly supports the trend narrative. Exclude generic beauty news and side stories.",
    pressCandidates,
    4
  );
  const productCandidates = selectDistinctArticles(
    sortBySupport(
      removeConflictingArticles(
        trend,
        filterByAnchorSupport(
          mergeArticles(productMatches, citedArticles.filter(isProductArticle)).filter(
            isProductArticle
          ),
          evidenceAnchorTerms,
          preferredUrls
        )
      ),
      titleTerms,
      anchorTerms,
      preferredUrls,
      preferredSources
    ),
    6,
    assignedUrls
  );
  const ingredientCandidates = selectDistinctArticles(
    sortBySupport(
      removeConflictingArticles(
        trend,
        filterByAnchorSupport(
          mergeArticles(ingredientMatches).filter(isIngredientArticle),
          evidenceAnchorTerms,
          preferredUrls,
          2
        )
      ),
      titleTerms,
      anchorTerms,
      preferredUrls,
      preferredSources
    ),
    6,
    assignedUrls
  );
  const productArticles = await curateSectionArticlesWithLlm(
    trend,
    "Product Impacts",
    "Select only brands, launches, products, retailer moves, or commercial articles that directly show what is driving this trend.",
    productCandidates,
    4
  );
  const ingredientArticles = await curateSectionArticlesWithLlm(
    trend,
    "Ingredient Trends",
    "Select only ingredient, active, formulation, or efficacy articles that directly support this trend. Hide the section if the candidates are weak or generic.",
    ingredientCandidates,
    4
  );
  const usedSectionUrls = new Set(
    mergeArticles(
      proofArticles,
      industryArticles,
      academicArticles,
      pressArticles,
      productArticles,
      ingredientArticles
    ).map((article) => article.articleUrl)
  );
  const missingPreferredArticles = citedArticles.filter(
    (article) =>
      !usedSectionUrls.has(article.articleUrl) &&
      (!heroArticle || article.articleUrl !== heroArticle.articleUrl)
  );
  const finalProofArticles = appendMissingDistinctArticles(
    proofArticles,
    missingPreferredArticles,
    proofMaxItems
  );
  const ensuredProofArticles = ensurePreferredArticlesIncluded(
    finalProofArticles,
    missingPreferredArticles,
    proofMaxItems
  );

  const heroImage = heroArticle ? getPrimaryImage(heroArticle) : {};
  const timestamp = groupTimestamp(allRelatedArticles);
  const heroCitationUrls = heroArticle ? [heroArticle.articleUrl] : [];
  const finalAssignedUrls = new Set(
    mergeArticles(
      heroArticle ? [heroArticle] : [],
      ensuredProofArticles,
      industryArticles,
      academicArticles,
      pressArticles,
      productArticles,
      ingredientArticles
    ).map((article) => article.articleUrl)
  );

  return {
    slug,
    category: "Beauty",
    trendLabel:
      sectionId === "sustained"
        ? "Sustained Trend"
        : sectionId === "emerging"
          ? "Emerging Trend"
          : sectionId === "point-in-time"
            ? "Point-in-Time Trend"
            : sectionId === "mindset"
              ? "Customer Mindset"
              : "Retailer Trend",
    title: trend.title,
    heroDescription: trend.description,
    heroImageUrl: heroImage.imageUrl || trend.imageUrl,
    heroImageAlt: heroImage.imageAlt || trend.imageAlt || trend.title,
    heroCitationUrls,
    heroAlternativeImages:
      heroImage.alternativeImages || trend.alternativeImages || [],
    heroQuote:
      trend.whyItMatters ||
      trend.notesForDeepDive ||
      `Why it matters: ${trend.title} is showing repeat signal across the scraped Beauty evidence set.`,
    heroTimestamp: timestamp,
    keyProofPoints: {
      title: "Key Sources",
      subtitle: "Verified editorial and report evidence tied directly to the trend",
      timestamp: groupTimestamp(ensuredProofArticles),
      items: ensuredProofArticles.map(recordToCitationCard),
    },
    marketDynamics: {
      title: "Market Dynamics",
      subtitle: "Computed from the current Beauty evidence set for this trend",
      timestamp,
      metrics: buildMetrics(
        trend,
        allRelatedArticles,
        timestamp,
        finalAssignedUrls
      ),
    },
    industryIntelligence:
      industryArticles.length > 0
        ? {
            title: "Industry Intelligence",
            subtitle: "Report-style and market-intelligence signals",
            timestamp: groupTimestamp(industryArticles),
            items: industryArticles.map(recordToCitationCard),
          }
        : undefined,
    academicReports:
      academicArticles.length > 0
        ? {
            title: "Academic Reports",
            subtitle: "Clinical, efficacy, and research-led evidence",
            timestamp: groupTimestamp(academicArticles),
            items: academicArticles.map(recordToCitationCard),
          }
        : undefined,
    pressNews:
      pressArticles.length > 0
        ? {
            title: "Press & News",
            subtitle: "Editorial and publication coverage around the trend",
            timestamp: groupTimestamp(pressArticles),
            items: pressArticles.map(recordToCitationCard),
          }
        : undefined,
    productImpacts:
      productArticles.length > 0
        ? {
            title: "Product Impacts",
            subtitle: "Brands, launches, and commercial moves shaping the trend",
            timestamp: groupTimestamp(productArticles),
            items: productArticles.map(recordToCitationCard),
          }
        : undefined,
    ingredientTrends:
      ingredientArticles.length > 0
        ? {
            title: "Ingredient Trends",
            subtitle: "Actives, formats, and formulation cues driving the trend",
            timestamp: groupTimestamp(ingredientArticles),
            items: ingredientArticles.map(recordToIngredientItem),
          }
        : undefined,
    strategicSoWhat: {
      title: "Strategic So What",
      description:
        trend.whyItMatters ||
        `For the brand, ${trend.title.toLowerCase()} is a relevant Beauty signal because it is showing repeated evidence across approved Beauty sources and product-facing coverage.`,
      takeawaysTitle: "Commercial Implications",
      takeaways: [
        {
          number: "01",
          text: trend.whyItMatters || `Use ${trend.title.toLowerCase()} as an evidence-backed signal rather than a speculative idea.`,
        },
        {
          number: "02",
          text: trend.notesForDeepDive || `Track which Beauty sources are linking the trend to products, retail rollout, or ingredient stories.`,
        },
        {
          number: "03",
          text: `Keep future regenerate passes grounded in the Beauty evidence set and re-check article/image fit before promotion.`,
        },
      ],
      timestamp,
    },
    sectionGenerationMetadata: {
      keyProofPoints: buildMetadata("keyProofPoints"),
      marketDynamics: buildMetadata("marketDynamics"),
      ...(industryArticles.length > 0
        ? { industryIntelligence: buildMetadata("industryIntelligence") }
        : {}),
      ...(academicArticles.length > 0
        ? { academicReports: buildMetadata("academicReports") }
        : {}),
      ...(pressArticles.length > 0 ? { pressNews: buildMetadata("pressNews") } : {}),
      ...(productArticles.length > 0
        ? { productImpacts: buildMetadata("productImpacts") }
        : {}),
      ...(ingredientArticles.length > 0
        ? { ingredientTrends: buildMetadata("ingredientTrends") }
        : {}),
      strategicSoWhat: buildMetadata("strategicSoWhat"),
    },
  };
}

export function normalizeBeautyDeepDiveData(
  raw: unknown,
  slugFallback: string
): BeautyDeepDiveData {
  const normalizedRaw = (raw || {}) as Partial<BeautyDeepDiveData> &
    Record<string, unknown>;
  if (normalizedRaw.keyProofPoints && normalizedRaw.marketDynamics) {
    return normalizedRaw as BeautyDeepDiveData;
  }

  const legacy = normalizedRaw as BeautyDeepDiveData;
  const now = new Date().toISOString();
  const legacyAcademic = (legacy.academicReportsLegacy?.entries || []).map(
    (entry) => ({
      title: entry.title,
      summary: summarizeText(entry.abstract || entry.title),
      sourceLabel: entry.journal,
      citationUrls: [],
    })
  );

  return {
    slug: legacy.slug || slugFallback,
    category: legacy.category || "Beauty",
    trendLabel: legacy.trendLabel || "Beauty Trend",
    title: legacy.title || slugFallback,
    heroDescription: legacy.heroDescription || "",
    heroImageUrl: legacy.heroImageUrl || "https://example.com/fallback.jpg",
    heroImageAlt: legacy.heroImageAlt || legacy.title || slugFallback,
    heroCitationUrls: legacy.heroCitationUrls || [],
    heroAlternativeImages: legacy.heroAlternativeImages || [],
    heroQuote: legacy.heroQuote || "",
    heroTimestamp: legacy.heroTimestamp || now,
    uploadedPhotos: legacy.uploadedPhotos,
    keyProofPoints: {
      title: "Key Sources",
      timestamp: legacy.intelligence?.timestamp || legacy.heroTimestamp || now,
      items: (legacy.intelligence?.reports || []).slice(0, 3).map((report) => ({
        title: report.title,
        summary: summarizeText(report.description),
        sourceLabel: report.source,
        citationUrls: report.citationUrls || [],
        imageUrl: report.imageUrl,
        imageAlt: report.imageAlt,
        alternativeImages: report.alternativeImages,
      })),
    },
    marketDynamics: {
      title: "Market Dynamics",
      timestamp: legacy.stats?.timestamp || now,
      metrics: (legacy.stats?.items || []).map((item) => ({
        label: item.label,
        value: item.value,
        description: `${item.label}: ${item.value}`,
        sourceLabel: item.sourceLabel,
        asOf: item.asOf,
        citationUrls: item.citationUrls || [],
      })),
    },
    industryIntelligence: legacy.intelligence
      ? {
          title: "Industry Intelligence",
          subtitle: legacy.intelligence.sectionLabel,
          timestamp: legacy.intelligence.timestamp,
          items: legacy.intelligence.reports.map((report) => ({
            title: report.title,
            summary: summarizeText(report.description),
            sourceLabel: report.source,
            citationUrls: report.citationUrls || [],
            imageUrl: report.imageUrl,
            imageAlt: report.imageAlt,
            alternativeImages: report.alternativeImages,
          })),
        }
      : undefined,
    academicReports: legacyAcademic.length
      ? {
          title: "Academic Reports",
          timestamp: legacy.academicReportsLegacy?.timestamp || now,
          items: legacyAcademic,
        }
      : undefined,
    pressNews: legacy.pressPulse
      ? {
          title: "Press & News",
          timestamp: legacy.pressPulse.timestamp,
          items: legacy.pressPulse.items.map((item) => ({
            title: item.headline,
            summary: item.linkText || item.publication,
            sourceLabel: item.publication,
            citationUrls: item.citationUrls || (item.articleUrl ? [item.articleUrl] : []),
            imageUrl: item.imageUrl,
            imageAlt: item.imageAlt,
          })),
        }
      : undefined,
    productImpacts: legacy.retailAudit
      ? {
          title: "Product Impacts",
          timestamp: legacy.retailAudit.timestamp,
          items: legacy.retailAudit.cards.map((item) => ({
            title: item.label,
            summary: legacy.retailAudit?.subtitle || item.label,
            sourceLabel: item.label,
            citationUrls: item.citationUrls || [],
          })),
        }
      : undefined,
    ingredientTrends: legacy.ingredients
      ? {
          title: "Ingredient Trends",
          timestamp: legacy.ingredients.timestamp,
          items: legacy.ingredients.data.rows.slice(0, 4).map((row) => ({
            ingredient: row.label,
            summary: row.value,
            sourceLabel: legacy.ingredients?.data.footerLabel || "Beauty source",
            citationUrls: [],
          })),
        }
      : undefined,
    strategicSoWhat: legacy.strategicSoWhat,
    sectionGenerationMetadata: legacy.sectionGenerationMetadata,
    stats: legacy.stats,
    intelligence: legacy.intelligence,
    ingredients: legacy.ingredients,
    academicReportsLegacy: legacy.academicReportsLegacy,
    pressPulse: legacy.pressPulse,
    socialPulse: legacy.socialPulse,
    retailAudit: legacy.retailAudit,
  };
}

type ImageBearingBeautyRecord = {
  citationUrls?: string[];
  imageUrl?: string;
  imageAlt?: string;
  alternativeImages?: TrendImage[];
  title?: string;
  ingredient?: string;
};

function hydrateRecordImage<T extends ImageBearingBeautyRecord>(
  record: T,
  articleByUrl: Map<string, EvidenceArticleRecord>
): T {
  if (
    record.imageUrl &&
    Array.isArray(record.alternativeImages) &&
    record.alternativeImages.length > 0
  ) {
    return record;
  }

  const article = (record.citationUrls || [])
    .map((url) => articleByUrl.get(url))
    .find((candidate) => {
      if (!candidate) {
        return false;
      }
      return collectAlternativeImages(candidate).length > 0;
    });

  if (!article) {
    return record;
  }

  const imageData = getPrimaryImage(article);
  if (!imageData.imageUrl) {
    return record;
  }

  return {
    ...record,
    imageUrl: record.imageUrl || imageData.imageUrl,
    imageAlt:
      record.imageAlt || imageData.imageAlt || record.title || record.ingredient,
    alternativeImages:
      record.alternativeImages && record.alternativeImages.length > 0
        ? record.alternativeImages
        : imageData.alternativeImages,
  };
}

export async function hydrateBeautyDeepDiveImages(
  data: BeautyDeepDiveData
): Promise<BeautyDeepDiveData> {
  const citationUrls = uniq(
    [
      ...(data.heroCitationUrls || []),
      ...(data.keyProofPoints?.items || []).flatMap((item) => item.citationUrls || []),
      ...(data.industryIntelligence?.items || []).flatMap((item) => item.citationUrls || []),
      ...(data.academicReports?.items || []).flatMap((item) => item.citationUrls || []),
      ...(data.pressNews?.items || []).flatMap((item) => item.citationUrls || []),
      ...(data.productImpacts?.items || []).flatMap((item) => item.citationUrls || []),
      ...(data.ingredientTrends?.items || []).flatMap((item) => item.citationUrls || []),
    ].filter(Boolean)
  );

  if (citationUrls.length === 0) {
    return data;
  }

  const citedArticles = await getArticlesByUrls(citationUrls);
  if (citedArticles.length === 0) {
    return data;
  }

  const articleByUrl = new Map(
    citedArticles.map((article) => [article.articleUrl, article] as const)
  );
  const hydrated = JSON.parse(JSON.stringify(data)) as BeautyDeepDiveData;

  if (
    (!hydrated.heroImageUrl ||
      isLowSignalImageUrl(hydrated.heroImageUrl) ||
      !hydrated.heroAlternativeImages?.length) &&
    hydrated.heroCitationUrls?.length
  ) {
    const article = hydrated.heroCitationUrls
      .map((url) => articleByUrl.get(url))
      .find(Boolean);
    if (article) {
      const imageData = getPrimaryImage(article);
      hydrated.heroImageUrl = hydrated.heroImageUrl || imageData.imageUrl || "";
      hydrated.heroImageAlt =
        hydrated.heroImageAlt || imageData.imageAlt || hydrated.title;
      hydrated.heroAlternativeImages =
        hydrated.heroAlternativeImages?.length
          ? hydrated.heroAlternativeImages
          : imageData.alternativeImages;
    }
  }

  if (hydrated.keyProofPoints?.items?.length) {
    hydrated.keyProofPoints.items = hydrated.keyProofPoints.items.map((item) =>
      hydrateRecordImage(item, articleByUrl)
    );
  }

  if (hydrated.industryIntelligence?.items?.length) {
    hydrated.industryIntelligence.items = hydrated.industryIntelligence.items.map(
      (item) => hydrateRecordImage(item, articleByUrl)
    );
  }

  if (hydrated.academicReports?.items?.length) {
    hydrated.academicReports.items = hydrated.academicReports.items.map((item) =>
      hydrateRecordImage(item, articleByUrl)
    );
  }

  if (hydrated.pressNews?.items?.length) {
    hydrated.pressNews.items = hydrated.pressNews.items.map((item) =>
      hydrateRecordImage(item, articleByUrl)
    );
  }

  if (hydrated.productImpacts?.items?.length) {
    hydrated.productImpacts.items = hydrated.productImpacts.items.map((item) =>
      hydrateRecordImage(item, articleByUrl)
    );
  }

  if (hydrated.ingredientTrends?.items?.length) {
    hydrated.ingredientTrends.items = hydrated.ingredientTrends.items.map((item) =>
      hydrateRecordImage(item, articleByUrl)
    );
  }

  return hydrated;
}
