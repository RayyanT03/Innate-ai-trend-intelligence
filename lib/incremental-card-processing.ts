import {
  routeGeneratedCardsByRefreshTrigger,
  type RoutedGeneratedCardsResult,
} from "@/lib/pending-card-limit";
import {
  filterIncrementalRefreshTrendsBySourceCount,
  getIncrementalRefreshSourceUrls,
  trendToManagedCard,
  type IncrementalRefreshSourceDecision,
} from "@/lib/incremental-refresh";
import {
  filterDuplicateTrendCandidates,
  type TrendDuplicateDecision,
} from "@/lib/trend-duplicate-check";
import {
  resolveDuplicateTrendImages,
  type ImageDuplicateDecision,
} from "@/lib/image-duplicate-check";
import {
  assessHubSourceFreshness,
  hasFreshHubSourceDateEvidence,
  normalizeHubSourceUrl,
  sanitizeHubTrendSources,
} from "@/lib/hub-source-quality";
import { resolveSourceQualityFreshnessPolicy } from "@/lib/source-quality-freshness-policy";
import type { CitationMetadata, CardPool, HomeTrend, ManagedCard } from "@/types/home";

type IncrementalDashboardCategory = "home-overview" | "beauty-overview";

interface NewCardFreshnessOptions {
  dashboardCategory?: IncrementalDashboardCategory;
  sectionId?: string;
  freshnessWindowDays?: number;
  freshnessNow?: string | Date;
  resolveCitationMetadata?: boolean;
}

export interface IncrementalCardProcessingResult
  extends RoutedGeneratedCardsResult {
  duplicateDecisions: TrendDuplicateDecision[];
  duplicateRejectedCards: HomeTrend[];
  duplicateCheckModel?: string;
  imageDuplicateDecisions: ImageDuplicateDecision[];
  imageDuplicateRejectedCards: HomeTrend[];
  sourceGateDecisions: IncrementalRefreshSourceDecision[];
  sourceRejectedCards: HomeTrend[];
}

const SECTION_POLICY_ALIASES: Record<string, string[]> = {
  "sustained-themes": ["sustained"],
  "emerging-themes": ["emerging"],
  "consumer-mindset": ["mindset"],
  "retail-intelligence": ["retailer"],
};

const CURRENT_SECTION_FRESHNESS_FALLBACK_DAYS: Record<string, number> = {
  "sustained-themes": 60,
  "emerging-themes": 45,
  "consumer-mindset": 30,
  "retail-intelligence": 30,
  "social-cultural": 21,
  "skin-uk-structural": 45,
  "skin-emerging": 30,
  "skin-social": 14,
};

async function resolveNewCardFreshnessWindowDays(
  options: NewCardFreshnessOptions
): Promise<number | null> {
  if (options.freshnessWindowDays && options.freshnessWindowDays > 0) {
    return Math.round(options.freshnessWindowDays);
  }
  if (!options.dashboardCategory || !options.sectionId) {
    return null;
  }

  const { getTrendGenerationPolicy } = await import("@/lib/trend-policies");
  const candidates = [
    options.sectionId,
    ...(SECTION_POLICY_ALIASES[options.sectionId] || []),
  ];
  for (const sectionKey of candidates) {
    try {
      const policy = await getTrendGenerationPolicy({
        surface: "hub",
        category: options.dashboardCategory,
        sectionKey,
      });
      return policy.freshnessMaxAgeDays;
    } catch {
      continue;
    }
  }

  return CURRENT_SECTION_FRESHNESS_FALLBACK_DAYS[options.sectionId] ?? 45;
}

function metadataByUrl(metadata: CitationMetadata[] | undefined): Map<string, CitationMetadata> {
  const byUrl = new Map<string, CitationMetadata>();
  for (const item of metadata || []) {
    for (const key of [item.url, item.canonicalUrl]) {
      const normalized = normalizeHubSourceUrl(key);
      if (normalized) byUrl.set(normalized, item);
    }
  }
  return byUrl;
}

function mergeCitationMetadata(
  existing: CitationMetadata[] | undefined,
  resolved: CitationMetadata[]
): CitationMetadata[] | undefined {
  const byUrl = metadataByUrl(existing);
  for (const item of resolved) {
    const normalized = normalizeHubSourceUrl(item.url);
    if (!normalized) continue;
    const current = byUrl.get(normalized);
    if (!current || (!current.effectiveDate && item.effectiveDate)) {
      byUrl.set(normalized, item);
    }
  }
  const merged = [...byUrl.values()];
  return merged.length > 0 ? merged : existing;
}

function filterMetadataToUrls(
  metadata: CitationMetadata[] | undefined,
  urls: string[]
): CitationMetadata[] | undefined {
  if (!metadata?.length) return metadata;
  const kept = new Set(urls.map((url) => normalizeHubSourceUrl(url)).filter(Boolean));
  const filtered = metadata.filter((item) => {
    const keys = [normalizeHubSourceUrl(item.url), normalizeHubSourceUrl(item.canonicalUrl)]
      .filter(Boolean);
    return keys.some((key) => kept.has(key));
  });
  return filtered.length > 0 ? filtered : undefined;
}

async function resolveMissingCitationMetadata(
  trend: HomeTrend,
  urls: string[],
  enabled: boolean
): Promise<CitationMetadata[] | undefined> {
  if (!enabled) return trend.citationMetadata;
  const existing = metadataByUrl(trend.citationMetadata);
  const missing = urls.filter((url) => !existing.has(normalizeHubSourceUrl(url)));
  if (missing.length === 0) return trend.citationMetadata;

  const { resolveCitationMetadataForUrls } = await import("@/lib/citation-metadata");
  const resolved = await resolveCitationMetadataForUrls(missing.slice(0, 8));
  return mergeCitationMetadata(trend.citationMetadata, resolved);
}

async function filterIncrementalRefreshTrendsByFreshness<T extends HomeTrend>(
  trends: T[],
  options: NewCardFreshnessOptions
): Promise<{
  accepted: T[];
  rejected: T[];
  decisions: IncrementalRefreshSourceDecision[];
}> {
  const freshnessWindowDays = await resolveNewCardFreshnessWindowDays(options);
  if (!freshnessWindowDays) {
    return {
      accepted: trends,
      rejected: [],
      decisions: trends.map((trend) => {
        const urls = getIncrementalRefreshSourceUrls(trend);
        return {
          title: trend.title,
          sourceCount: urls.length,
          urls,
          accepted: urls.length >= 2,
        };
      }),
    };
  }

  const policy = resolveSourceQualityFreshnessPolicy({
    freshnessWindowDays,
    freshnessNow: options.freshnessNow,
  });
  const accepted: T[] = [];
  const rejected: T[] = [];
  const decisions: IncrementalRefreshSourceDecision[] = [];
  const shouldResolveMetadata = options.resolveCitationMetadata ?? Boolean(options.dashboardCategory);

  for (const trend of trends) {
    const urls = getIncrementalRefreshSourceUrls(trend);
    const citationMetadata = await resolveMissingCitationMetadata(
      trend,
      urls,
      shouldResolveMetadata
    );
    const metadata = metadataByUrl(citationMetadata);
    const freshUrls: string[] = [];
    const staleUrls: string[] = [];

    for (const url of urls) {
      const normalized = normalizeHubSourceUrl(url);
      const item = metadata.get(normalized);
      const freshnessInput = {
        url,
        metadata: item,
        title: item?.title,
        freshnessWindowDays,
        freshnessNow: options.freshnessNow,
      };
      const assessment = assessHubSourceFreshness(freshnessInput);
      const hasFreshDateEvidence = hasFreshHubSourceDateEvidence(freshnessInput);
      if (assessment.stale || !hasFreshDateEvidence) staleUrls.push(url);
      else freshUrls.push(url);
    }

    const acceptedByFreshness = freshUrls.length >= 2;
    decisions.push({
      title: trend.title,
      sourceCount: urls.length,
      urls,
      accepted: acceptedByFreshness,
      reason: acceptedByFreshness
        ? undefined
        : `requires at least 2 fresh source URLs inside the ${freshnessWindowDays}-day section freshness window`,
      freshnessChecked: true,
      freshnessCutoffDate: policy.minFreshnessDate,
      freshnessWindowDays,
      freshSourceCount: freshUrls.length,
      freshUrls,
      staleUrls,
    });

    if (!acceptedByFreshness) {
      rejected.push(trend);
      continue;
    }

    accepted.push(
      sanitizeHubTrendSources(
        {
          ...trend,
          sourceUrl: freshUrls[0],
          citationUrls: freshUrls,
          citationMetadata: filterMetadataToUrls(citationMetadata, freshUrls),
        },
        {
          freshnessWindowDays,
          freshnessNow: options.freshnessNow,
        }
      ) as T
    );
  }

  return { accepted, rejected, decisions };
}

export async function processIncrementalRefreshTrends<T extends HomeTrend>({
  pool,
  trends,
  batchId,
  payload,
  useAnthropicDuplicateCheck = true,
  dashboardCategory,
  sectionId,
  freshnessWindowDays,
  freshnessNow,
  resolveCitationMetadata,
}: {
  pool: CardPool;
  trends: T[];
  batchId: string;
  payload: Record<string, unknown>;
  useAnthropicDuplicateCheck?: boolean;
} & NewCardFreshnessOptions): Promise<IncrementalCardProcessingResult> {
  const sourceFilter = filterIncrementalRefreshTrendsBySourceCount(trends);
  const freshnessFilter = await filterIncrementalRefreshTrendsByFreshness(
    sourceFilter.accepted,
    {
      dashboardCategory,
      sectionId: sectionId || pool.sectionMeta.id,
      freshnessWindowDays,
      freshnessNow,
      resolveCitationMetadata,
    }
  );
  const duplicateFilter = await filterDuplicateTrendCandidates({
    trends: freshnessFilter.accepted,
    existingCards: pool.cards,
    useAnthropic: useAnthropicDuplicateCheck,
  });
  const imageDuplicateFilter = resolveDuplicateTrendImages({
    trends: duplicateFilter.accepted,
    existingCards: pool.cards,
  });
  const cards: ManagedCard[] = imageDuplicateFilter.accepted.map((trend) =>
    trendToManagedCard(trend, {
      status: "pending",
      refreshBatchId: batchId,
      refreshType: "incremental",
    })
  );
  const routed = routeGeneratedCardsByRefreshTrigger({
    pool,
    cards,
    payload,
  });

  return {
    ...routed,
    duplicateDecisions: duplicateFilter.decisions,
    duplicateRejectedCards: duplicateFilter.rejected,
    duplicateCheckModel: duplicateFilter.model,
    imageDuplicateDecisions: imageDuplicateFilter.decisions,
    imageDuplicateRejectedCards: imageDuplicateFilter.rejected,
    sourceGateDecisions: [
      ...sourceFilter.decisions.filter((decision) => !decision.accepted),
      ...freshnessFilter.decisions,
    ],
    sourceRejectedCards: [...sourceFilter.rejected, ...freshnessFilter.rejected],
  };
}
