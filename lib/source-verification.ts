import type { HomeTrend, HomeTrendSection } from "@/types/home";
import {
  getApprovedDomainsForSource,
  isApprovedSourceName,
  isApprovedSourceUrl,
} from "@/lib/sources";
import { deriveSourceLabelFromUrl } from "@/lib/image-sourcing";
import { collectSupplementalEvidence } from "@/lib/supplemental-evidence";
import { getArticlesByUrls } from "@/lib/trend-evidence";

const CONCURRENCY = 10;
const PERPLEXITY_VERIFY_TIMEOUT_MS = Number(
  process.env.PERPLEXITY_VERIFY_TIMEOUT_MS || 60_000
);
const URL_HEAD_TIMEOUT_MS = Number(process.env.URL_HEAD_TIMEOUT_MS || 15_000);
const URL_VALIDATION_HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; Innate/1.0; +https://innate.ai)",
};
const HEAD_FALLBACK_TO_GET_STATUSES = new Set([403, 405, 406]);

interface VerifySourcesOptions {
  sectionId?: string;
}

function getDefaultSupplementalSearchProvider():
  | "anthropic"
  | "openai"
  | "perplexity"
  | null {
  const configured = process.env.SUPPLEMENTAL_SEARCH_PROVIDER;
  if (
    configured === "anthropic" ||
    configured === "openai" ||
    configured === "perplexity"
  ) {
    return configured;
  }
  if (process.env.ANTHROPIC_API_KEY) {
    return "anthropic";
  }
  if (process.env.OPENAI_API_KEY) {
    return "openai";
  }
  if (process.env.PERPLEXITY_API_KEY) {
    return "perplexity";
  }
  return null;
}

async function filterEvidenceBackedUrls(urls: string[]): Promise<string[]> {
  const unique = [...new Set(urls.map((url) => url.trim()).filter(Boolean))];
  if (unique.length === 0) {
    return [];
  }

  const records = await getArticlesByUrls(unique);
  const backed = new Set(records.map((record) => record.articleUrl));
  return unique.filter((url) => backed.has(url));
}

function extractUrlsFromContent(content: string | undefined): string[] {
  if (!content) {
    return [];
  }

  try {
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      const urls = [
        parsed.sourceUrl,
        ...(Array.isArray(parsed.citationUrls) ? parsed.citationUrls : []),
      ];
      return urls.filter((url): url is string => typeof url === "string");
    }
  } catch {
    // Fall through to regex extraction.
  }

  const urlRegex = /https?:\/\/[^\s"'<>\])+,]+/g;
  return content.match(urlRegex) || [];
}

function getHostname(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function getDistinctDomains(urls: string[]): string[] {
  const seen = new Set<string>();
  const distinct: string[] = [];

  for (const url of urls) {
    const host = getHostname(url);
    if (!host || seen.has(host)) {
      continue;
    }
    seen.add(host);
    distinct.push(host);
  }

  return distinct;
}

function isCrossCategoryUrl(
  url: string,
  sourceCategory: "home" | "beauty"
): boolean {
  const normalized = url.toLowerCase();

  if (sourceCategory === "home") {
    return [
      "/beauty",
      "beauty-and-personal-care",
      "/skincare",
      "/makeup",
      "/cosmetic",
      "/grooming",
      "/haircare",
    ].some((pattern) => normalized.includes(pattern));
  }

  if (sourceCategory === "beauty") {
    return [
      "/interior-design",
      "/interiors",
      "/decor",
      "/home-design",
      "/living-room",
      "/kitchen",
      "/bathroom-design",
    ].some((pattern) => normalized.includes(pattern));
  }

  return false;
}

function normalizeCandidateUrl(url: string): string {
  if (!url.startsWith("https://")) {
    return url;
  }

  const duplicateHostMatch = url.match(/^https:\/\/([^/]+)\/https?:\/\/(.+)$/i);
  if (duplicateHostMatch) {
    return `https://${duplicateHostMatch[2]}`;
  }

  const prefixedHostMatch = url.match(/^https:\/\/([^/]+)\/www\.([^/]+)\/(.+)$/i);
  if (prefixedHostMatch) {
    return `https://www.${prefixedHostMatch[2]}/${prefixedHostMatch[3]}`;
  }

  return url;
}

async function queryPerplexityForUrls(
  apiKey: string,
  prompt: string,
  domains?: string[]
): Promise<string[]> {
  const requestBody: Record<string, unknown> = {
    model: "sonar",
    messages: [{ role: "user", content: prompt }],
    return_related_questions: false,
  };

  if (domains && domains.length > 0) {
    requestBody.search_domain_filter = domains.slice(0, 10);
  }

  const response = await fetch("https://api.perplexity.ai/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(requestBody),
    signal: AbortSignal.timeout(PERPLEXITY_VERIFY_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Perplexity API error: ${response.status}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;
  const citations = (data.citations as string[] | undefined) || [];

  return [
    ...extractUrlsFromContent(content),
    ...citations,
  ]
    .map((url) => normalizeCandidateUrl(url))
    .filter((url, index, arr): url is string =>
      typeof url === "string" && arr.indexOf(url) === index
  );
}

/**
 * Perplexity two-pass source verification.
 *
 * For each trend, searches Perplexity for real article URLs from the cited source,
 * then HEAD-validates every URL. Trends that fail keep their content but have no
 * sourceUrl (graceful degradation).
 */
export async function verifySourcesForSection(
  section: HomeTrendSection,
  sourceCategory: "home" | "beauty" = "home",
  options: VerifySourcesOptions = {}
): Promise<HomeTrendSection> {
  const trends = [...section.trends];
  const sectionId = options.sectionId || section.id;

  for (let i = 0; i < trends.length; i += CONCURRENCY) {
    const batch = trends.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(
      batch.map((trend) => verifyTrendSource(trend, sourceCategory, sectionId))
    );

    for (let j = 0; j < results.length; j++) {
      if (results[j].status === "fulfilled") {
        trends[i + j] = (results[j] as PromiseFulfilledResult<HomeTrend>).value;
      }
      // On rejection, keep original trend (no sourceUrl)
    }
  }

  return { ...section, trends };
}

/**
 * Verify sources for all sections in a dashboard.
 */
export async function verifySourcesForDashboard(
  sections: HomeTrendSection[],
  sourceCategory: "home" | "beauty" = "home"
): Promise<HomeTrendSection[]> {
  const results: HomeTrendSection[] = [];
  for (const section of sections) {
    results.push(await verifySourcesForSection(section, sourceCategory));
  }
  return results;
}

/**
 * Verify a single trend's source by searching Perplexity for a real article URL.
 */
async function verifyTrendSource(
  trend: HomeTrend,
  sourceCategory: "home" | "beauty",
  sectionId?: string
): Promise<HomeTrend> {
  const apiKey = process.env.PERPLEXITY_API_KEY;
  if (!apiKey) {
    console.warn("PERPLEXITY_API_KEY not set, skipping source verification");
    return trend;
  }

  try {
    const isSustained = sectionId === "sustained";
    const corroborationTarget = isSustained ? 6 : 3;
    const corroborationDomainMinimum = isSustained ? 3 : 2;
    const validatedCitationCap = isSustained ? 7 : 4;
    const sourceApproved = await isApprovedSourceName(sourceCategory, trend.source);
    const preferredDomains = sourceApproved
      ? await getApprovedDomainsForSource(sourceCategory, trend.source)
      : [];
    const primaryUrls = await queryPerplexityForUrls(
      apiKey,
      `Find the single best real approved article URL from "${trend.source}" about "${trend.title}" in ${
        sourceCategory === "beauty"
          ? "beauty, skincare, fragrance, or cosmetics trends"
          : "home interior design, homeware, decor, interiors, or home lifestyle trends. Exclude beauty, personal-care, cosmetics, and grooming coverage"
      }.

Return a JSON object with:
{
  "sourceUrl": "best article URL",
  "citationUrls": ["additional URLs from the same source only if strongly relevant"]
}

Rules:
- Use ONLY HTTPS URLs from the approved source list
- Prefer "${trend.source}" as the primary source
- Prefer broad editorial, market, retailer, or industry-analysis coverage over narrow product explainers
- Avoid single-ingredient explainers or one-off campaign pages unless they clearly anchor the main trend thesis
- Do NOT invent or guess URLs`,
      preferredDomains
    );

    let sourceUrl = primaryUrls.find((url) =>
      isApprovedSourceUrl(sourceCategory, url) &&
      !isCrossCategoryUrl(url, sourceCategory)
    );
    let citationUrls: string[] = [];

    const corroborationUrls = await queryPerplexityForUrls(
      apiKey,
      `Find ${corroborationTarget} real approved article URLs from DIFFERENT approved publications that corroborate the trend "${trend.title}" in ${
        sourceCategory === "beauty"
          ? "beauty, skincare, fragrance, or cosmetics"
          : "home interior design, homeware, decor, interiors, or home lifestyle trends. Exclude beauty, personal-care, cosmetics, and grooming coverage"
      }.

Return a JSON object with:
{
  "citationUrls": ["${corroborationTarget} corroborating article URLs from different approved domains"]
}

Rules:
- Use ONLY HTTPS URLs from the approved source list
- Use at least ${corroborationDomainMinimum} different approved domains
- Do NOT repeat the same article URL
- Prefer broader editorial, market, report, retailer, or trade-analysis coverage over tactical explainers
- Avoid reusing the same narrow ingredient explainer or the same campaign landing page as corroboration unless it is uniquely necessary
- ${isSustained
    ? "For sustained trends, prefer evidence that supports a durable 3-5 year macro shift rather than a single 2026 novelty story"
    : "Prefer strongly relevant recent corroboration"}
- Do NOT invent or guess URLs`
    );

    citationUrls = [
      ...primaryUrls.filter((url) => url !== sourceUrl),
      ...corroborationUrls,
    ].filter((url, index, arr): url is string =>
      isApprovedSourceUrl(sourceCategory, url) &&
      !isCrossCategoryUrl(url, sourceCategory) &&
      arr.indexOf(url) === index
    );

    if (sourceUrl && !isApprovedSourceUrl(sourceCategory, sourceUrl)) {
      sourceUrl = undefined;
    }
    citationUrls = citationUrls.filter((url) =>
      isApprovedSourceUrl(sourceCategory, url) &&
      !isCrossCategoryUrl(url, sourceCategory)
    );

    const evidenceBackedUrls = await filterEvidenceBackedUrls([
      sourceUrl || "",
      ...citationUrls,
    ]);
    const evidenceBackedSet = new Set(evidenceBackedUrls);
    if (sourceUrl && !evidenceBackedSet.has(sourceUrl)) {
      sourceUrl = undefined;
    }
    citationUrls = citationUrls.filter((url) => evidenceBackedSet.has(url));
    if (!sourceUrl && citationUrls.length > 0) {
      sourceUrl = citationUrls[0];
      citationUrls = citationUrls.filter((url) => url !== sourceUrl);
    }

    const distinctDomainsBeforeSupplement = getDistinctDomains([
      sourceUrl || "",
      ...citationUrls,
    ]).length;
    if (
      citationUrls.length < corroborationTarget ||
      distinctDomainsBeforeSupplement < corroborationDomainMinimum
    ) {
      const supplementalProvider = getDefaultSupplementalSearchProvider();
      if (supplementalProvider) {
        try {
          const supplemental = await collectSupplementalEvidence({
            category: sourceCategory,
            trendTitle: trend.title,
            provider: supplementalProvider,
            maxUrls: corroborationTarget + 2,
            approvedOnly: true,
            domainHints: preferredDomains,
          });

          const supplementalUrls = supplemental.records
            .map((record) => record.articleUrl)
            .filter((url) => url !== sourceUrl);

          citationUrls = [
            ...citationUrls,
            ...supplementalUrls,
          ].filter((url, index, arr): url is string =>
            isApprovedSourceUrl(sourceCategory, url) &&
            !isCrossCategoryUrl(url, sourceCategory) &&
            arr.indexOf(url) === index
          );
        } catch (error) {
          console.warn(
            `Supplemental evidence search failed for "${trend.title}":`,
            error
          );
        }
      }
    }

    // HEAD-validate the primary source URL
    if (sourceUrl) {
      const valid = await headValidateUrl(sourceUrl);
      if (!valid) {
        // Try citations as fallback
        for (const url of citationUrls) {
          if (await headValidateUrl(url)) {
            sourceUrl = url;
            citationUrls = citationUrls.filter((u) => u !== url);
            break;
          }
        }
        // If nothing validates, clear sourceUrl
        if (!(await headValidateUrl(sourceUrl))) {
          sourceUrl = undefined;
        }
      }
    }

    // HEAD-validate citation URLs
    const validatedCitations: string[] = [];
    for (const url of citationUrls) {
      if (isApprovedSourceUrl(sourceCategory, url) && (await headValidateUrl(url))) {
        validatedCitations.push(url);
      }
      if (
        validatedCitations.length >= validatedCitationCap &&
        getDistinctDomains(validatedCitations).length >= corroborationDomainMinimum
      ) {
        break;
      }
    }

    if (sourceUrl) {
      validatedCitations.unshift(sourceUrl);
    }
    const dedupedValidatedCitations = validatedCitations.filter(
      (url, index, arr) => arr.indexOf(url) === index
    );
    const corroboratingCitations = dedupedValidatedCitations.filter(
      (url) => url !== sourceUrl
    );
    const distinctDomains = getDistinctDomains(dedupedValidatedCitations);

    const nextSource =
      sourceUrl
        ? deriveSourceLabelFromUrl(sourceUrl) || trend.source
        : sourceApproved && trend.source.trim()
          ? trend.source
          : trend.source;

    return {
      ...trend,
      source: nextSource,
      sourceUrl: sourceUrl || undefined,
      sourceVerifiedAt: sourceUrl ? new Date().toISOString() : undefined,
      citationUrls:
        corroboratingCitations.length >= 2 && distinctDomains.length >= corroborationDomainMinimum
          ? corroboratingCitations.slice(0, validatedCitationCap)
          : undefined,
    };
  } catch (error) {
    console.error(`Source verification failed for "${trend.title}":`, error);
    return trend;
  }
}

/**
 * HEAD-validate a URL. Returns true if reachable (200-299), HTTPS, and not tiny.
 */
export async function headValidateUrl(url: string): Promise<boolean> {
  if (!url || !url.startsWith("https://")) return false;

  try {
    const response = await fetch(url, {
      method: "HEAD",
      headers: URL_VALIDATION_HEADERS,
      signal: AbortSignal.timeout(URL_HEAD_TIMEOUT_MS),
      redirect: "follow",
    });

    if (response.ok) {
      return true;
    }

    if (!HEAD_FALLBACK_TO_GET_STATUSES.has(response.status)) {
      return false;
    }

    const getResponse = await fetch(url, {
      method: "GET",
      headers: URL_VALIDATION_HEADERS,
      signal: AbortSignal.timeout(URL_HEAD_TIMEOUT_MS),
      redirect: "follow",
    });

    if (getResponse.body && typeof getResponse.body.cancel === "function") {
      void getResponse.body.cancel().catch(() => {});
    }

    return getResponse.ok;
  } catch {
    return false;
  }
}

/**
 * Lightweight HEAD-only validation for Agent SDK sections.
 *
 * Unlike verifySourcesForSection, this does NOT replace citations with
 * Perplexity alternatives. It only removes dead URLs (404s) from the
 * existing Agent SDK evidence, preserving the original provenance.
 */
export async function headValidateAgentSdkUrls(
  section: HomeTrendSection
): Promise<HomeTrendSection> {
  const validatedTrends: HomeTrend[] = [];

  for (const trend of section.trends) {
    let { sourceUrl, citationUrls } = trend;

    // HEAD-validate sourceUrl
    if (sourceUrl && !(await headValidateUrl(sourceUrl))) {
      sourceUrl = undefined;
    }

    // HEAD-validate citationUrls
    if (citationUrls && citationUrls.length > 0) {
      const validated: string[] = [];
      for (const url of citationUrls) {
        if (await headValidateUrl(url)) {
          validated.push(url);
        }
      }
      citationUrls = validated.length > 0 ? validated : undefined;
    }

    // If sourceUrl was pruned, promote first surviving citation
    if (!sourceUrl && citationUrls && citationUrls.length > 0) {
      sourceUrl = citationUrls[0];
      citationUrls = citationUrls.slice(1);
      if (citationUrls.length === 0) citationUrls = undefined;
    }

    validatedTrends.push({
      ...trend,
      sourceUrl,
      citationUrls,
    });
  }

  return { ...section, trends: validatedTrends };
}
