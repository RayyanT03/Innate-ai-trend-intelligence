import "server-only";

import type { BeautyAgentSdkSectionId } from "@/lib/beauty-agent-sdk-categories";
import { discoverBeautyCategoryTrendSupport } from "@/lib/category-deep-dive-support";
import type { EvidenceArticleRecord } from "@/lib/trend-evidence";
import type { HomeTrend } from "@/types/home";

type HomeTrendProofSummaryItem = NonNullable<HomeTrend["proofSummary"]>[number];

export interface BeautyIncrementalScrapedEvidenceTrace {
  trendTitle: string;
  selectedUrls: string[];
  error?: string;
}

function uniq<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function getExistingUrls(trend: HomeTrend): Set<string> {
  return new Set([trend.sourceUrl, ...(trend.citationUrls || [])].filter(Boolean) as string[]);
}

function buildProofClaim(article: EvidenceArticleRecord): string {
  const claim = article.description || article.title;
  return claim.replace(/\s+/g, " ").trim().slice(0, 260);
}

function buildProofSource(article: EvidenceArticleRecord): HomeTrendProofSummaryItem {
  return {
    type: "scraped-article",
    claim: buildProofClaim(article),
    source: article.sourceName,
    timestamp: article.effectiveDate,
  };
}

function mergeSupportIntoTrend(
  trend: HomeTrend,
  selectedArticles: EvidenceArticleRecord[]
): HomeTrend {
  const existingUrls = getExistingUrls(trend);
  const newArticles = selectedArticles.filter(
    (article) => !existingUrls.has(article.articleUrl)
  );
  if (newArticles.length === 0) {
    return trend;
  }

  const existingProofKeys = new Set(
    (trend.proofSummary || []).map((item) => `${item.source}::${item.claim}`)
  );
  const scrapedProof = newArticles
    .map(buildProofSource)
    .filter((item) => {
      const key = `${item.source}::${item.claim}`;
      if (existingProofKeys.has(key)) {
        return false;
      }
      existingProofKeys.add(key);
      return true;
    });

  return {
    ...trend,
    source: trend.source || newArticles[0].sourceName,
    sourceUrl: trend.sourceUrl || newArticles[0].articleUrl,
    citationUrls: uniq([
      ...(trend.citationUrls || []),
      ...newArticles.map((article) => article.articleUrl),
    ]),
    proofSummary: [...(trend.proofSummary || []), ...scrapedProof].slice(0, 8),
  };
}

export async function enrichBeautyIncrementalTrendsWithScrapedSupport(
  sectionId: BeautyAgentSdkSectionId,
  trends: HomeTrend[],
  options: { maxTrends?: number } = {}
): Promise<{ trends: HomeTrend[]; traces: BeautyIncrementalScrapedEvidenceTrace[] }> {
  const maxTrends = options.maxTrends ?? 6;
  const traces: BeautyIncrementalScrapedEvidenceTrace[] = [];
  const enrichedTrends: HomeTrend[] = [];

  for (let index = 0; index < trends.length; index += 1) {
    const trend = trends[index];
    if (index >= maxTrends) {
      enrichedTrends.push(trend);
      continue;
    }

    try {
      const support = await discoverBeautyCategoryTrendSupport(sectionId, trend);
      const selectedArticles = support?.selectedArticles || [];
      traces.push({
        trendTitle: trend.title,
        selectedUrls: selectedArticles.map((article) => article.articleUrl),
      });
      enrichedTrends.push(mergeSupportIntoTrend(trend, selectedArticles));
    } catch (error) {
      traces.push({
        trendTitle: trend.title,
        selectedUrls: [],
        error: error instanceof Error ? error.message : "Unknown scraped evidence error",
      });
      enrichedTrends.push(trend);
    }
  }

  return { trends: enrichedTrends, traces };
}
