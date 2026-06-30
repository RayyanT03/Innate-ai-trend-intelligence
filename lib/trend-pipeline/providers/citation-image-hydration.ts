import "server-only";

/**
 * Citation-level image hydration pipeline.
 *
 * Ported from codex-research worktree:
 *   llm-interface-testing/run-citation-image-hydration.mjs
 *
 * 3-stage pipeline:
 *   1. Whole-JSON Agent SDK pass — hydrate all citations at once
 *   2. Per-citation Agent SDK repair — strict prompt for missing citations
 *   3. Per-citation webfetch fallback — cheaper Anthropic Messages API
 *
 * Deterministic hero image scoring (not model-trusted).
 */

import Anthropic from "@anthropic-ai/sdk";
import sharp from "sharp";
import { buildClaudeAgentSdkEnv } from "@/lib/trend-pipeline/providers/claude-agent-sdk-auth";
import { runClaudeViaCli } from "@/lib/trend-pipeline/providers/claude-cli-transport";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SeedEvidence {
  source: string;
  url: string;
  date: string;
  finding: string;
  extract?: string;
}

export interface SeedTrend {
  trend_name: string;
  summary: string;
  evidence: SeedEvidence[];
}

export interface ImageInspection {
  requestedUrl: string;
  finalUrl: string | null;
  ok: boolean;
  status: number | null;
  contentType: string | null;
  contentLength: number | null;
  width: number | null;
  height: number | null;
  format: string | null;
  error: string | null;
  provenanceExact: boolean;
  provenancePath: boolean;
  sameHostAsSourcePage: boolean;
  strongVerified: boolean;
}

export interface HydratedImage {
  trend_name: string;
  url: string | null;
  source_page: string | null;
  supporting_citation_url: string;
  from_citation_page: boolean | null;
  why_relevant: string | null;
  inspection?: ImageInspection;
}

export interface CitationSummary {
  source: string;
  url: string;
  date: string;
  finding: string;
  requestedImages: number;
  validImages: number;
  strongVerifiedImages: number;
  images: HydratedImage[];
}

export interface TrendSummary {
  trend_name: string;
  suggestedHeroCitationUrl: string | null;
  hero_image: HeroImageResult | null;
  citations: CitationSummary[];
  validImages: number;
  strongVerifiedImages: number;
  citationsWithValidImage: number;
  citationsWithStrongImage: number;
}

export interface ValidationSummary {
  totalImages: number;
  validImages: number;
  strongVerifiedImages: number;
  citationsWithValidImage: number;
  citationsWithStrongImage: number;
  totalTrends: number;
  totalCitations: number;
  trendsWithHeroImage: number;
  trendSummaries: TrendSummary[];
}

export interface HeroImageResult {
  url: string;
  source_page: string | null;
  citation_url: string;
  source: string;
  date: string;
  why_relevant: string | null;
  inspection: ImageInspection;
}

export interface HydratedTrendImages {
  heroImageUrl: string | null;
  heroImageOriginUrl: string | null;
  citationImages: Array<{
    citationUrl: string;
    imageUrl: string;
    originUrl: string;
    ok: boolean;
    strongVerified: boolean;
  }>;
}

export type RepairStep = "agent" | "webfetch";

const MODEL = "claude-sonnet-4-6";

// ---------------------------------------------------------------------------
// Utility helpers (ported from codex-research)
// ---------------------------------------------------------------------------

function dedupeBy<T>(items: T[], keyFn: (item: T) => string | null): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const key = keyFn(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function parseJsonFromText(text: string | null | undefined): unknown {
  if (!text) return null;
  const fence = text.match(/```json\s*([\s\S]*?)\s*```/i);
  const candidate = fence?.[1]?.trim() ?? text.trim();
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

export function normalizeLooseUrl(value: string): string {
  try {
    return decodeURIComponent(String(value))
      .replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000\s]+/g, " ")
      .toLowerCase();
  } catch {
    return String(value)
      .replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000\s]+/g, " ")
      .toLowerCase();
  }
}

export function extractImageUrlsFromText(text: string): string[] {
  if (!text) return [];
  const matches =
    text.match(
      /https?:\/\/[^\s"'<>]+(?:jpg|jpeg|png|webp|gif|avif)(?:[^\s"'<>]*)?/gi
    ) ?? [];
  const metaMatches: string[] = [];
  for (const re of [
    /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/gi,
    /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)/gi,
  ]) {
    for (const match of text.matchAll(re)) {
      metaMatches.push(match[1]);
    }
  }
  return dedupeBy([...matches, ...metaMatches], (item) => item);
}

export function findReplacementImageUrl(
  requestedUrl: string,
  pageTexts: string[]
): string | null {
  const normalizedRequested = normalizeLooseUrl(requestedUrl);
  const requestedName =
    normalizedRequested.split("/").pop() ?? normalizedRequested;
  const candidates = dedupeBy(
    pageTexts.flatMap((text) => extractImageUrlsFromText(text)),
    (item) => item
  );
  for (const candidate of candidates) {
    const normalizedCandidate = normalizeLooseUrl(candidate);
    const candidateName =
      normalizedCandidate.split("/").pop() ?? normalizedCandidate;
    if (normalizedCandidate === normalizedRequested) return candidate;
    if (candidateName === requestedName) return candidate;
  }
  return null;
}

function shouldRetry(error: unknown): boolean {
  const text = String(
    (error as { stack?: string })?.stack ||
      (error as { message?: string })?.message ||
      error ||
      ""
  );
  return (
    text.includes("overloaded_error") ||
    text.includes("Overloaded") ||
    text.includes("429")
  );
}

async function retryAsync<T>(fn: () => Promise<T>, retries = 3): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error) {
      attempt += 1;
      if (attempt > retries || !shouldRetry(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 5000));
    }
  }
}

// ---------------------------------------------------------------------------
// Page fetching + image inspection
// ---------------------------------------------------------------------------

interface FetchTextResult {
  ok: boolean;
  url: string | null;
  text: string;
  error?: string;
}

async function fetchText(
  url: string | null,
  cache: Map<string, FetchTextResult>
): Promise<FetchTextResult> {
  if (!url) return { ok: false, url: null, text: "" };
  if (cache.has(url)) return cache.get(url)!;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    const response = await fetch(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "user-agent":
          "Mozilla/5.0 (compatible; InnateTrendPilot/1.0; +https://innate.ai)",
      },
    });
    clearTimeout(timer);
    const text = await response.text();
    const value: FetchTextResult = { ok: response.ok, url: response.url, text };
    cache.set(url, value);
    return value;
  } catch (error) {
    const value: FetchTextResult = {
      ok: false,
      url,
      text: "",
      error: String(error),
    };
    cache.set(url, value);
    return value;
  }
}

async function inspectImageUrl(
  imageUrl: string,
  sourcePage: string | null,
  supportingCitationUrl: string | null,
  cache: Map<string, FetchTextResult>
): Promise<ImageInspection> {
  const result: ImageInspection = {
    requestedUrl: imageUrl,
    finalUrl: null,
    ok: false,
    status: null,
    contentType: null,
    contentLength: null,
    width: null,
    height: null,
    format: null,
    error: null,
    provenanceExact: false,
    provenancePath: false,
    sameHostAsSourcePage: false,
    strongVerified: false,
  };

  try {
    const sourceHtml = sourcePage ? await fetchText(sourcePage, cache) : null;
    const citationHtml =
      supportingCitationUrl && supportingCitationUrl !== sourcePage
        ? await fetchText(supportingCitationUrl, cache)
        : null;
    const pageTexts = [sourceHtml?.text ?? "", citationHtml?.text ?? ""];

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    const response = await fetch(imageUrl, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "user-agent":
          "Mozilla/5.0 (compatible; InnateTrendPilot/1.0; +https://innate.ai)",
      },
    });
    clearTimeout(timer);
    result.status = response.status;
    result.finalUrl = response.url;
    result.contentType = response.headers.get("content-type");
    result.contentLength =
      Number(response.headers.get("content-length") || 0) || null;

    if (!response.ok || !(result.contentType || "").startsWith("image/")) {
      const replacement = findReplacementImageUrl(imageUrl, pageTexts);
      if (replacement && replacement !== imageUrl) {
        return inspectImageUrl(
          replacement,
          sourcePage,
          supportingCitationUrl,
          cache
        );
      }
      result.error = `non-image-or-http-${response.status}`;
      return result;
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    const meta = await sharp(buffer, { failOn: "none" }).metadata();
    result.ok = true;
    result.width = meta.width ?? null;
    result.height = meta.height ?? null;
    result.format = meta.format ?? null;

    const finalUrl = result.finalUrl || imageUrl;
    const normalizedFull = finalUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pathName = (() => {
      try {
        return new URL(finalUrl).pathname;
      } catch {
        return "";
      }
    })();
    const sourceText = `${sourceHtml?.text ?? ""}\n${citationHtml?.text ?? ""}`;
    result.provenanceExact = new RegExp(normalizedFull, "i").test(sourceText);
    result.provenancePath = pathName ? sourceText.includes(pathName) : false;
    result.sameHostAsSourcePage =
      sourcePage && finalUrl
        ? (() => {
            try {
              return new URL(sourcePage).host === new URL(finalUrl).host;
            } catch {
              return false;
            }
          })()
        : false;

    const highQuality =
      (result.width ?? 0) >= 800 && (result.height ?? 0) >= 500;
    result.strongVerified = Boolean(
      result.ok &&
        highQuality &&
        (result.provenanceExact || result.provenancePath)
    );
    return result;
  } catch (error) {
    result.error = String(error);
    return result;
  }
}

// ---------------------------------------------------------------------------
// Scoring + hero selection (deterministic)
// ---------------------------------------------------------------------------

export function scoreInspectedImage(image: HydratedImage): number {
  const inspection = image.inspection;
  if (!inspection?.ok) return -1;
  let score = 0;
  if (inspection.strongVerified) score += 1000;
  if (inspection.provenanceExact) score += 250;
  if (inspection.provenancePath) score += 150;
  if (image.from_citation_page) score += 60;
  if (inspection.sameHostAsSourcePage) score += 30;
  score += Math.min((inspection.width ?? 0) / 10, 200);
  score += Math.min((inspection.height ?? 0) / 10, 120);
  return score;
}

export function selectHeroImage(
  citationSummaries: CitationSummary[]
): HeroImageResult | null {
  const candidates: Array<
    HydratedImage & {
      citation_url: string;
      source: string;
      date: string;
      score: number;
    }
  > = [];
  for (const citation of citationSummaries) {
    for (const image of citation.images ?? []) {
      candidates.push({
        ...image,
        citation_url: citation.url,
        source: citation.source,
        date: citation.date,
        score: scoreInspectedImage(image),
      });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates.find((item) => item.inspection?.ok) ?? null;
  if (!best || !best.inspection) return null;
  return {
    url: best.inspection.finalUrl || best.url || "",
    source_page: best.source_page,
    citation_url: best.citation_url,
    source: best.source,
    date: best.date,
    why_relevant: best.why_relevant,
    inspection: best.inspection,
  };
}

// ---------------------------------------------------------------------------
// Normalization + validation
// ---------------------------------------------------------------------------

function citationKey(trendName: string, citationUrl: string | null): string {
  return `${trendName}::${citationUrl ?? ""}`;
}

interface NormalizedTrend {
  trend_name: string;
  hero_image_citation_url: string | null;
  evidence: Map<string, HydratedImage[]>;
}

function normalizeHydration(
  parsed: unknown,
  seedTrends: SeedTrend[]
): Map<string, NormalizedTrend> {
  const trendMap = new Map<string, NormalizedTrend>(
    seedTrends.map((trend) => [
      trend.trend_name,
      {
        trend_name: trend.trend_name,
        hero_image_citation_url: null,
        evidence: new Map(
          (trend.evidence ?? []).map((item) => [item.url, [] as HydratedImage[]])
        ),
      },
    ])
  );

  const asObj = parsed as Record<string, unknown> | null;
  const parsedTrends: unknown[] = Array.isArray(asObj?.trends)
    ? (asObj!.trends as unknown[])
    : Array.isArray(parsed)
      ? (parsed as unknown[])
      : [];

  for (const rawTrend of parsedTrends) {
    const parsedTrend = rawTrend as {
      trend_name?: string;
      hero_image_citation_url?: string;
      evidence?: Array<{
        url?: string;
        images?: Array<{
          url?: string;
          source_page?: string;
          from_citation_page?: boolean;
          why_relevant?: string;
        }>;
      }>;
    };
    const target = trendMap.get(parsedTrend.trend_name ?? "");
    if (!target) continue;
    if (
      parsedTrend.hero_image_citation_url &&
      target.evidence.has(parsedTrend.hero_image_citation_url)
    ) {
      target.hero_image_citation_url = parsedTrend.hero_image_citation_url;
    }
    for (const evidence of parsedTrend.evidence ?? []) {
      if (!evidence.url || !target.evidence.has(evidence.url)) continue;
      const existing = target.evidence.get(evidence.url)!;
      for (const image of evidence.images ?? []) {
        existing.push({
          trend_name: parsedTrend.trend_name ?? "",
          url: image.url ?? null,
          source_page: image.source_page ?? null,
          supporting_citation_url: evidence.url,
          from_citation_page: image.from_citation_page ?? null,
          why_relevant: image.why_relevant ?? null,
        });
      }
    }
  }

  return trendMap;
}

export async function validateHydration({
  parsed,
  seedTrends,
}: {
  parsed: unknown;
  seedTrends: SeedTrend[];
}): Promise<ValidationSummary> {
  const cache = new Map<string, FetchTextResult>();
  const normalized = normalizeHydration(parsed, seedTrends);
  const trendSummaries: TrendSummary[] = [];
  let totalImages = 0;
  let validImages = 0;
  let strongVerifiedImages = 0;
  let citationsWithValidImage = 0;
  let citationsWithStrongImage = 0;

  for (const trend of seedTrends) {
    const trendState = normalized.get(trend.trend_name);
    const citationSummaries: CitationSummary[] = [];

    for (const citation of trend.evidence ?? []) {
      const images = dedupeBy(
        trendState?.evidence.get(citation.url) ?? [],
        (item) => item.url
      );
      const inspected: HydratedImage[] = [];
      for (const image of images) {
        if (!image.url) continue;
        totalImages += 1;
        const inspection = await inspectImageUrl(
          image.url,
          image.source_page,
          image.supporting_citation_url,
          cache
        );
        if (inspection.ok) validImages += 1;
        if (inspection.strongVerified) strongVerifiedImages += 1;
        inspected.push({
          ...image,
          url:
            inspection.ok && inspection.finalUrl
              ? inspection.finalUrl
              : image.url,
          inspection,
        });
      }

      const citationValid = inspected.filter(
        (item) => item.inspection?.ok
      ).length;
      const citationStrong = inspected.filter(
        (item) => item.inspection?.strongVerified
      ).length;
      if (citationValid > 0) citationsWithValidImage += 1;
      if (citationStrong > 0) citationsWithStrongImage += 1;
      citationSummaries.push({
        source: citation.source,
        url: citation.url,
        date: citation.date,
        finding: citation.finding || citation.extract || "",
        requestedImages: images.length,
        validImages: citationValid,
        strongVerifiedImages: citationStrong,
        images: inspected,
      });
    }

    const heroImage = selectHeroImage(citationSummaries);
    trendSummaries.push({
      trend_name: trend.trend_name,
      suggestedHeroCitationUrl: trendState?.hero_image_citation_url ?? null,
      hero_image: heroImage,
      citations: citationSummaries,
      validImages: citationSummaries.reduce(
        (sum, item) => sum + item.validImages,
        0
      ),
      strongVerifiedImages: citationSummaries.reduce(
        (sum, item) => sum + item.strongVerifiedImages,
        0
      ),
      citationsWithValidImage: citationSummaries.filter(
        (item) => item.validImages > 0
      ).length,
      citationsWithStrongImage: citationSummaries.filter(
        (item) => item.strongVerifiedImages > 0
      ).length,
    });
  }

  return {
    totalImages,
    validImages,
    strongVerifiedImages,
    citationsWithValidImage,
    citationsWithStrongImage,
    totalTrends: seedTrends.length,
    totalCitations: seedTrends.reduce(
      (sum, trend) => sum + (trend.evidence?.length ?? 0),
      0
    ),
    trendsWithHeroImage: trendSummaries.filter((item) => item.hero_image)
      .length,
    trendSummaries,
  };
}

// ---------------------------------------------------------------------------
// Merge + repair helpers
// ---------------------------------------------------------------------------

function mergeTrendSummary(
  baseTrend: TrendSummary,
  incomingTrend: TrendSummary
): TrendSummary {
  const citationMap = new Map(
    baseTrend.citations.map((c) => [c.url, c])
  );
  for (const incomingCitation of incomingTrend.citations) {
    const existing = citationMap.get(incomingCitation.url);
    if (!existing) {
      citationMap.set(incomingCitation.url, incomingCitation);
      continue;
    }
    existing.images = dedupeBy(
      [...(existing.images ?? []), ...(incomingCitation.images ?? [])],
      (item) => item.url
    );
    existing.validImages = existing.images.filter(
      (item) => item.inspection?.ok
    ).length;
    existing.strongVerifiedImages = existing.images.filter(
      (item) => item.inspection?.strongVerified
    ).length;
  }
  const mergedCitations = [...citationMap.values()];
  const heroImage = selectHeroImage(mergedCitations);
  return {
    trend_name: baseTrend.trend_name,
    suggestedHeroCitationUrl:
      incomingTrend.suggestedHeroCitationUrl ??
      baseTrend.suggestedHeroCitationUrl ??
      null,
    hero_image: heroImage,
    citations: mergedCitations,
    validImages: mergedCitations.reduce(
      (sum, item) => sum + item.validImages,
      0
    ),
    strongVerifiedImages: mergedCitations.reduce(
      (sum, item) => sum + item.strongVerifiedImages,
      0
    ),
    citationsWithValidImage: mergedCitations.filter(
      (item) => item.validImages > 0
    ).length,
    citationsWithStrongImage: mergedCitations.filter(
      (item) => item.strongVerifiedImages > 0
    ).length,
  };
}

export function mergeValidationSummaries(
  baseSummary: ValidationSummary,
  incomingSummary: ValidationSummary
): ValidationSummary {
  const trendMap = new Map(
    baseSummary.trendSummaries.map((t) => [t.trend_name, t])
  );
  for (const trend of incomingSummary.trendSummaries) {
    const existing = trendMap.get(trend.trend_name);
    trendMap.set(
      trend.trend_name,
      existing ? mergeTrendSummary(existing, trend) : trend
    );
  }
  const trendSummaries = [...trendMap.values()];
  return {
    totalImages: trendSummaries.reduce(
      (sum, t) =>
        sum + t.citations.reduce((inner, c) => inner + c.images.length, 0),
      0
    ),
    validImages: trendSummaries.reduce((sum, t) => sum + t.validImages, 0),
    strongVerifiedImages: trendSummaries.reduce(
      (sum, t) => sum + t.strongVerifiedImages,
      0
    ),
    citationsWithValidImage: trendSummaries.reduce(
      (sum, t) => sum + t.citationsWithValidImage,
      0
    ),
    citationsWithStrongImage: trendSummaries.reduce(
      (sum, t) => sum + t.citationsWithStrongImage,
      0
    ),
    totalTrends: baseSummary.totalTrends,
    totalCitations: baseSummary.totalCitations,
    trendsWithHeroImage: trendSummaries.filter((item) => item.hero_image)
      .length,
    trendSummaries,
  };
}

export function collectMissingCitationKeys(summary: ValidationSummary): Set<string> {
  const missing = new Set<string>();
  for (const trend of summary.trendSummaries) {
    for (const citation of trend.citations) {
      if (citation.validImages === 0) {
        missing.add(citationKey(trend.trend_name, citation.url));
      }
    }
  }
  return missing;
}

// ---------------------------------------------------------------------------
// Prompt building
// ---------------------------------------------------------------------------

export function buildCitationHydrationPrompt({
  strategy,
  payload,
  seedJsonText,
  mode = "whole",
}: {
  strategy: "agent_sdk" | "api_webfetch";
  payload?: unknown;
  seedJsonText?: string;
  mode?: "whole" | "repair";
}): string {
  const preface =
    strategy === "api_webfetch"
      ? "Use the web_fetch tool only. Fetch the provided citation pages directly. Do not use web search."
      : "Use your available web tools to find direct image URLs for the exact cited evidence pages and articles.";
  const repairRules =
    mode === "repair"
      ? [
          "Repair mode:",
          "- You are fixing citations that previously failed or returned weak images.",
          "- For each citation, first inspect the exact citation page and its metadata (`og:image`, `twitter:image`) before doing anything else.",
          "- If the citation page exposes a real direct image URL in metadata or article HTML, copy that exact URL verbatim.",
          "- Do not normalize or simplify filenames. Preserve unusual characters or encoded whitespace exactly as found on page.",
          "- Prefer one best image over multiple weak images.",
          "- Prefer images at least 800x500 if available on the exact citation page.",
          "- If the exact citation page only has weak images, you may use one directly related editorial page from the same source family, but only if clearly relevant and you must set from_citation_page to false.",
          "- Do not return broken variants of the same filename. If a candidate 404s or looks guessed, omit it.",
          "",
        ]
      : [];

  return [
    "You are hydrating image URLs onto evidence citations for a trend JSON artifact.",
    preface,
    "Return JSON only. No markdown.",
    "",
    "Primary rule:",
    "- Attach images to the specific citation they came from.",
    "- Do not attach random trend-level images.",
    "- Keep all evidence items in the output, even if an evidence item has no image.",
    "",
    "Goal:",
    "- For each evidence item, return up to 2 real, high-quality direct image URLs.",
    "- Prefer images that appear on the exact cited evidence page.",
    "- If no good image appears on the exact citation page, you may use a directly related page found from that citation, but mark from_citation_page as false.",
    "- Do not invent or construct URLs.",
    "- Only return URLs that are actual image files or image CDN URLs that resolve directly to an image asset.",
    "",
    ...repairRules,
    "Output schema:",
    `{
  "trends": [
    {
      "trend_name": "string",
      "hero_image_citation_url": "one evidence url from this trend or null",
      "evidence": [
        {
          "source": "string",
          "url": "exact citation url",
          "date": "string",
          "images": [
            {
              "url": "direct image url",
              "source_page": "page where image was found",
              "from_citation_page": true,
              "why_relevant": "one short sentence"
            }
          ]
        }
      ]
    }
  ]
}`,
    "",
    "Rules:",
    "- Do not move images from one citation to a different citation.",
    "- `hero_image_citation_url` must be one of the provided evidence URLs for that trend, or null.",
    "- Prefer hero/editorial/interior/object images over logos, icons, product packshots with white backgrounds, or generic thumbnails.",
    "- If you cannot find a reliable image for a citation, return an empty array for that evidence item.",
    "- Preserve the provided evidence order and URLs exactly.",
    "",
    "Seed trend JSON:",
    seedJsonText ?? JSON.stringify(payload, null, 2),
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Seed trimming + payload building
// ---------------------------------------------------------------------------

function trimSeedTrend(trend: SeedTrend): {
  trend_name: string;
  summary: string;
  evidence: Array<{
    source: string;
    url: string;
    date: string;
    finding: string;
  }>;
} {
  return {
    trend_name: trend.trend_name,
    summary: trend.summary,
    evidence: (trend.evidence ?? []).map((item) => ({
      source: item.source,
      url: item.url,
      date: item.date,
      finding: item.finding || item.extract || "",
    })),
  };
}

function buildWholePayload(seedTrends: SeedTrend[]): unknown {
  return seedTrends.map(trimSeedTrend);
}

function buildCitationPayloads(
  seedTrends: SeedTrend[],
  missingCitationKeys: Set<string>
): Array<{
  id: string;
  trendNames: string[];
  payload: unknown;
}> {
  const items: Array<{
    id: string;
    trendNames: string[];
    payload: unknown;
  }> = [];
  for (const trend of seedTrends) {
    for (const citation of trend.evidence ?? []) {
      const key = citationKey(trend.trend_name, citation.url);
      if (!missingCitationKeys.has(key)) continue;
      items.push({
        id: key,
        trendNames: [trend.trend_name],
        payload: [
          {
            trend_name: trend.trend_name,
            summary: trend.summary,
            evidence: [
              {
                source: citation.source,
                url: citation.url,
                date: citation.date,
                finding: citation.finding || citation.extract || "",
              },
            ],
          },
        ],
      });
    }
  }
  return items;
}

// ---------------------------------------------------------------------------
// LLM runners
// ---------------------------------------------------------------------------

async function runClaudeAgentPrompt({
  prompt,
}: {
  prompt: string;
}): Promise<{ outputText: string; parsed: unknown }> {
  return retryAsync(async () => {
    const result = await runClaudeViaCli({
      prompt,
      model: MODEL,
      allowedTools: ["WebSearch", "WebFetch"],
      env: buildClaudeAgentSdkEnv("innate-beauty-trend-pilot/0.1"),
      maxBudgetUsd: 3,
    });
    const resultRecord = result as { errors?: string[]; result?: string };
    if (result.is_error) {
      throw new Error(
        `Claude Agent SDK hydration error: ${
          Array.isArray(resultRecord.errors) && resultRecord.errors.length > 0
            ? resultRecord.errors.join("; ")
            : "unknown error"
        }`
      );
    }
    const outputText =
      resultRecord.result ??
      (result as { last_assistant_message?: string }).last_assistant_message ??
      "";
    return {
      outputText,
      parsed: parseJsonFromText(outputText),
    };
  });
}

async function runAnthropicToolPrompt({
  prompt,
  maxTokens = 12000,
}: {
  prompt: string;
  maxTokens?: number;
}): Promise<{ outputText: string; parsed: unknown }> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is required for webfetch repair");
  const client = new Anthropic({ apiKey });

  return retryAsync(async () => {
    const stream = await client.messages.stream({
      model: MODEL,
      max_tokens: maxTokens,
      messages: [{ role: "user", content: prompt }],
      tools: [
        {
          type: "web_fetch_20260209",
          name: "web_fetch",
        } as unknown as Anthropic.Tool,
      ],
    });

    let text = "";
    stream.on("text", (delta) => {
      text += delta;
    });

    const finalMessage = await stream.finalMessage();
    const outputText =
      (finalMessage.content ?? [])
        .filter(
          (block): block is Anthropic.TextBlock => block?.type === "text"
        )
        .map((block) => block.text ?? "")
        .join("\n")
        .trim() || text.trim();

    return {
      outputText,
      parsed: parseJsonFromText(outputText),
    };
  });
}

// ---------------------------------------------------------------------------
// Stage runners
// ---------------------------------------------------------------------------

async function runAgentWhole(
  seedTrends: SeedTrend[]
): Promise<ValidationSummary> {
  const prompt = buildCitationHydrationPrompt({
    strategy: "agent_sdk",
    payload: buildWholePayload(seedTrends),
    mode: "whole",
  });
  const response = await runClaudeAgentPrompt({ prompt });
  return validateHydration({ parsed: response.parsed, seedTrends });
}

async function runWebFetchCitationRepair(
  seedTrends: SeedTrend[],
  missingCitationKeys: Set<string>
): Promise<ValidationSummary> {
  const items = buildCitationPayloads(seedTrends, missingCitationKeys);
  let mergedSummary: ValidationSummary = {
    totalImages: 0,
    validImages: 0,
    strongVerifiedImages: 0,
    citationsWithValidImage: 0,
    citationsWithStrongImage: 0,
    totalTrends: seedTrends.length,
    totalCitations: seedTrends.reduce(
      (sum, t) => sum + (t.evidence?.length ?? 0),
      0
    ),
    trendsWithHeroImage: 0,
    trendSummaries: [],
  };

  for (const item of items) {
    const prompt = buildCitationHydrationPrompt({
      strategy: "api_webfetch",
      payload: item.payload,
      mode: "repair",
    });
    const response = await runAnthropicToolPrompt({ prompt });
    const summary = await validateHydration({
      parsed: response.parsed,
      seedTrends: seedTrends.filter((t) =>
        item.trendNames.includes(t.trend_name)
      ),
    });
    mergedSummary = mergeValidationSummaries(mergedSummary, summary);
  }

  return mergedSummary;
}

async function runAgentCitationRepair(
  seedTrends: SeedTrend[],
  missingCitationKeys: Set<string>
): Promise<ValidationSummary> {
  const items = buildCitationPayloads(seedTrends, missingCitationKeys);
  let mergedSummary: ValidationSummary = {
    totalImages: 0,
    validImages: 0,
    strongVerifiedImages: 0,
    citationsWithValidImage: 0,
    citationsWithStrongImage: 0,
    totalTrends: seedTrends.length,
    totalCitations: seedTrends.reduce(
      (sum, t) => sum + (t.evidence?.length ?? 0),
      0
    ),
    trendsWithHeroImage: 0,
    trendSummaries: [],
  };

  for (const item of items) {
    const prompt = buildCitationHydrationPrompt({
      strategy: "agent_sdk",
      payload: item.payload,
      mode: "repair",
    });
    const response = await runClaudeAgentPrompt({ prompt });
    const summary = await validateHydration({
      parsed: response.parsed,
      seedTrends: seedTrends.filter((t) =>
        item.trendNames.includes(t.trend_name)
      ),
    });
    mergedSummary = mergeValidationSummaries(mergedSummary, summary);
  }

  return mergedSummary;
}

// ---------------------------------------------------------------------------
// Public entry point — 3-stage citation-level image hydration
// ---------------------------------------------------------------------------

export interface HydrateCitationImagesResult {
  imagesByTrendName: Map<string, HydratedTrendImages>;
  summary: ValidationSummary;
  debug: {
    stages: Array<{
      stage: "agent_whole" | "agent_repair" | "webfetch_repair";
      missingCitationCountBefore: number;
      repairItemCount: number;
    }>;
    usedAgentRepair: boolean;
    usedWebfetchRepair: boolean;
  };
}

export async function hydrateCitationImagesWithSummary({
  seedTrends,
  repairOrder = ["agent", "webfetch"],
}: {
  seedTrends: SeedTrend[];
  repairOrder?: RepairStep[];
}): Promise<HydrateCitationImagesResult> {
  const stages: HydrateCitationImagesResult["debug"]["stages"] = [];
  // Stage 1: whole-JSON Agent SDK pass
  let finalSummary = await runAgentWhole(seedTrends);
  stages.push({
    stage: "agent_whole",
    missingCitationCountBefore: seedTrends.reduce(
      (sum, trend) => sum + (trend.evidence?.length ?? 0),
      0
    ),
    repairItemCount: seedTrends.length,
  });

  // Stages 2+: repair missing citations
  for (const repairStep of repairOrder) {
    const missing = collectMissingCitationKeys(finalSummary);
    if (missing.size === 0) break;

    if (repairStep === "webfetch") {
      stages.push({
        stage: "webfetch_repair",
        missingCitationCountBefore: missing.size,
        repairItemCount: buildCitationPayloads(seedTrends, missing).length,
      });
      const repairSummary = await runWebFetchCitationRepair(
        seedTrends,
        missing
      );
      finalSummary = mergeValidationSummaries(finalSummary, repairSummary);
      continue;
    }

    if (repairStep === "agent") {
      stages.push({
        stage: "agent_repair",
        missingCitationCountBefore: missing.size,
        repairItemCount: buildCitationPayloads(seedTrends, missing).length,
      });
      const repairSummary = await runAgentCitationRepair(
        seedTrends,
        missing
      );
      finalSummary = mergeValidationSummaries(finalSummary, repairSummary);
      continue;
    }
  }

  // Convert to output format
  const result = new Map<string, HydratedTrendImages>();
  for (const trendSummary of finalSummary.trendSummaries) {
    const citationImages: HydratedTrendImages["citationImages"] = [];
    for (const citation of trendSummary.citations) {
      for (const image of citation.images) {
        if (!image.inspection?.ok || !image.url) continue;
        citationImages.push({
          citationUrl: citation.url,
          imageUrl: image.inspection.finalUrl || image.url,
          originUrl: image.source_page || citation.url,
          ok: true,
          strongVerified: image.inspection.strongVerified,
        });
      }
    }

    result.set(trendSummary.trend_name, {
      heroImageUrl: trendSummary.hero_image?.url ?? null,
      heroImageOriginUrl:
        trendSummary.hero_image?.source_page ??
        trendSummary.hero_image?.citation_url ??
        null,
      citationImages,
    });
  }

  return {
    imagesByTrendName: result,
    summary: finalSummary,
    debug: {
      stages,
      usedAgentRepair: stages.some((stage) => stage.stage === "agent_repair"),
      usedWebfetchRepair: stages.some((stage) => stage.stage === "webfetch_repair"),
    },
  };
}

export async function hydrateCitationImages({
  seedTrends,
  repairOrder = ["agent", "webfetch"],
}: {
  seedTrends: SeedTrend[];
  repairOrder?: RepairStep[];
}): Promise<Map<string, HydratedTrendImages>> {
  const result = await hydrateCitationImagesWithSummary({
    seedTrends,
    repairOrder,
  });
  return result.imagesByTrendName;
}
