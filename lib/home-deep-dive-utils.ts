import "server-only";

import type { DeepDiveHomeData } from "@/types/deep-dive-home";
import {
  buildCitationCatalogForUrls,
  collectHttpCitationUrls,
} from "@/lib/deep-dive-citation-catalog";

function collectCitationUrls(data: DeepDiveHomeData): string[] {
  const values: Array<string | undefined> = [];
  const addAll = (items?: Array<string | undefined>) => values.push(...(items || []));

  addAll(data.heroCitationUrls);
  addAll(data.marketDynamics?.metrics?.flatMap((metric) => metric.citationUrls || []));
  addAll(data.designSignals?.signals?.flatMap((item) => item.citationUrls || []));
  addAll(data.lifestyle?.items?.flatMap((item) => item.citationUrls || []));
  addAll(data.retailerObservations?.items?.flatMap((item) => item.citationUrls || []));
  addAll(data.socialGallery?.images?.flatMap((item) => item.citationUrls || []));
  addAll(
    data.newsMedia?.items?.flatMap((item) =>
      item.articleUrl ? [item.articleUrl] : []
    )
  );

  return collectHttpCitationUrls(values);
}

export function isHomeDeepDiveBuilderPayload(data: DeepDiveHomeData): boolean {
  return Boolean(
    data.sectionGenerationMetadata?.proofPoints?.promptHash?.includes(
      "home-deep-dive-builder"
    )
  );
}

export async function enrichHomeCitationCatalog(
  data: DeepDiveHomeData
): Promise<DeepDiveHomeData> {
  const urls = collectCitationUrls(data);
  if (urls.length === 0) {
    return data;
  }

  return {
    ...data,
    citationCatalog: await buildCitationCatalogForUrls(urls, data.citationCatalog),
  };
}
