import "server-only";

import {
  buildCitationCatalogForUrls,
  collectHttpCitationUrls,
} from "@/lib/deep-dive-citation-catalog";
import type { DeepDiveBeautyData } from "@/types/deep-dive-beauty";

function collectBeautyCitationUrls(data: DeepDiveBeautyData): string[] {
  const values: Array<string | undefined> = [];
  const addAll = (items?: Array<string | undefined>) => values.push(...(items || []));

  addAll(data.heroCitationUrls);
  for (const section of [
    data.keyProofPoints,
    data.industryIntelligence,
    data.academicReports,
    data.pressNews,
    data.productImpacts,
  ]) {
    addAll(section?.items?.flatMap((item) => item.citationUrls || []));
  }
  addAll(data.marketDynamics?.metrics?.flatMap((metric) => metric.citationUrls || []));
  addAll(data.ingredientTrends?.items?.flatMap((item) => item.citationUrls || []));
  addAll(data.socialPulse?.instagram.images.flatMap((image) => image.citationUrls || []));
  addAll(data.socialPulse?.tiktok.citationUrls);
  addAll(data.socialPulse?.reddit.threads.flatMap((thread) => thread.threadUrl ? [thread.threadUrl] : []));
  addAll(data.pressPulse?.items?.flatMap((item) => item.citationUrls || (item.articleUrl ? [item.articleUrl] : [])));
  addAll(data.retailAudit?.cards?.flatMap((card) => card.citationUrls || []));

  return collectHttpCitationUrls(values);
}

export async function enrichBeautyCitationCatalog(
  data: DeepDiveBeautyData
): Promise<DeepDiveBeautyData> {
  const urls = collectBeautyCitationUrls(data);
  if (urls.length === 0) return data;

  return {
    ...data,
    citationCatalog: await buildCitationCatalogForUrls(urls, data.citationCatalog),
  };
}
