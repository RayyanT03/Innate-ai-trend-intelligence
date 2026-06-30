import "server-only";

import { z } from "zod";
import { generateStructuredJSON } from "@/lib/openai";
import { hashPrompt } from "@/lib/data";
import { resolveEditableUserPrompt } from "@/lib/prompts";
import {
  ensureTrendEvidenceIndex,
  extractRelevantSnippet,
  getArticlesByIds,
  getEvidencePreflight,
  getFilteredArticleMetadata,
  runPolicyScrapeRefresh,
  searchArticlesByTerms,
  type EvidenceArticleRecord,
  type EvidencePreflightResult,
  type ScrapeRefreshResult,
} from "@/lib/trend-evidence";
import {
  getTrendGenerationPolicy,
  type TrendGenerationPolicy,
} from "@/lib/trend-policies";

const GroundedSectionResponseSchema = z.record(z.string(), z.unknown());

const DEEP_DIVE_SECTION_KEYWORDS: Record<string, string[]> = {
  proofPoints: ["proof", "signal", "consumer", "insight", "evidence"],
  marketDynamics: ["market", "retail", "consumer", "growth", "shift"],
  palette: ["color", "palette", "tone", "hue", "material"],
  fragranceTrends: ["fragrance", "scent", "notes", "ritual", "wellness"],
  designSignals: ["design", "interior", "decor", "material", "space"],
  lifestyle: ["lifestyle", "culture", "ritual", "hosting", "wellness"],
  newsMedia: ["news", "editorial", "launch", "coverage", "article"],
  retailerObservations: ["retail", "merchandising", "assortment", "store", "launch"],
  tradeShows: ["trade show", "fair", "market", "show", "event"],
  socialTrends: ["social", "tiktok", "instagram", "pinterest", "reddit"],
  socialGallery: ["social", "gallery", "instagram", "tiktok", "pinterest"],
  strategicSoWhat: ["commercial", "opportunity", "implication", "strategy", "consumer"],
  stats: ["metric", "stat", "consumer", "growth", "shift"],
  intelligence: ["report", "insight", "market", "brand", "retail"],
  ingredients: ["ingredient", "formula", "clinical", "efficacy", "active"],
  academicReports: ["journal", "study", "clinical", "research", "ingredient"],
  pressPulse: ["press", "editorial", "coverage", "publication", "headline"],
  socialPulse: ["social", "instagram", "tiktok", "reddit", "creator"],
  retailAudit: ["retail", "store", "shelf", "assortment", "merchandising"],
};

export interface GroundedDeepDiveSectionOptions {
  category: "home" | "beauty";
  sectionKey: string;
  sectionLabel: string;
  trendName: string;
  currentData: Record<string, unknown>;
  model: string;
  temperature: number;
  apiMode?: "auto" | "chat" | "responses";
  reasoningEffort?: "minimal" | "low" | "medium" | "high";
  baseUserPrompt: string;
  promptOverride?: string;
  customInstructions?: string;
  sourceGroups?: string[];
  includeDebugData?: boolean;
}

export interface GroundedDeepDiveSectionResult {
  sectionData: unknown;
  promptHash: string;
  policy: TrendGenerationPolicy;
  preflight: EvidencePreflightResult;
  refreshResult: ScrapeRefreshResult | null;
  debug?: {
    metadataArticles: Awaited<ReturnType<typeof getFilteredArticleMetadata>>;
    evidencePack: EvidenceArticleRecord[];
    evidenceTerms: string[];
  };
}

function tokenizeTerms(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .map((term) => term.trim())
    .filter((term) => term.length >= 3);
}

function getEvidenceTerms(trendName: string, sectionKey: string, sectionLabel: string): string[] {
  return [
    ...tokenizeTerms(trendName),
    ...tokenizeTerms(sectionLabel),
    ...(DEEP_DIVE_SECTION_KEYWORDS[sectionKey] || []),
  ].filter((term, index, arr) => arr.indexOf(term) === index);
}

function getCitationDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function scoreSectionMetadata(
  article: Awaited<ReturnType<typeof getFilteredArticleMetadata>>[number],
  terms: string[]
): number {
  const haystackTitle = article.title.toLowerCase();
  const haystackDescription = (article.description || "").toLowerCase();
  const haystackUrl = article.articleUrl.toLowerCase();

  let score = article.relevanceScore + article.weight * 2;
  for (const term of terms) {
    if (!term) {
      continue;
    }
    if (haystackTitle.includes(term)) {
      score += 6;
    }
    if (haystackDescription.includes(term)) {
      score += 4;
    }
    if (haystackUrl.includes(term)) {
      score += 2;
    }
  }
  return score;
}

function selectDiverseEvidence(
  records: Array<EvidenceArticleRecord & { sectionScore: number }>,
  limit: number
): EvidenceArticleRecord[] {
  const sorted = [...records].sort((a, b) => {
    if (a.sectionScore !== b.sectionScore) {
      return b.sectionScore - a.sectionScore;
    }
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

  for (const record of sorted) {
    const domain = getCitationDomain(record.articleUrl);
    const sourceKey = record.sourceName.toLowerCase();
    if (seenIds.has(record.id)) {
      continue;
    }
    if (
      selected.length < Math.max(4, Math.floor(limit * 0.7)) &&
      (seenDomains.has(domain) || seenSources.has(sourceKey))
    ) {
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

  for (const record of sorted) {
    if (seenIds.has(record.id)) {
      continue;
    }
    selected.push(record);
    seenIds.add(record.id);
    if (selected.length >= limit) {
      break;
    }
  }

  return selected;
}

function formatEvidencePack(
  articles: EvidenceArticleRecord[],
  terms: string[]
): string {
  return articles
    .map((article, index) =>
      [
        `EVIDENCE ${index + 1}`,
        `Source: ${article.sourceName}`,
        `Date: ${article.effectiveDate.slice(0, 10)}`,
        `URL: ${article.articleUrl}`,
        `Title: ${article.title}`,
        `Description: ${article.description || "n/a"}`,
        `Snippet: ${extractRelevantSnippet(article, terms)}`,
        `Images: ${(article.imageUrls || []).slice(0, 4).join(", ") || "none"}`,
      ].join("\n")
    )
    .join("\n\n");
}

export async function generateGroundedDeepDiveSection(
  options: GroundedDeepDiveSectionOptions
): Promise<GroundedDeepDiveSectionResult> {
  const {
    category,
    sectionKey,
    sectionLabel,
    trendName,
    currentData,
    model,
    temperature,
    apiMode,
    reasoningEffort,
    baseUserPrompt,
    promptOverride,
    customInstructions,
    sourceGroups,
    includeDebugData,
  } = options;

  await ensureTrendEvidenceIndex();
  const policy = await getTrendGenerationPolicy({
    surface: "deep-dive",
    category,
    sectionKey,
    sourceGroups,
  });

  const preflight = await getEvidencePreflight(policy);
  let refreshResult: ScrapeRefreshResult | null = null;

  if (!preflight.sufficient) {
    refreshResult = await runPolicyScrapeRefresh(
      policy,
      preflight.refreshSourceNames
    );
  }

  const metadataArticles = await getFilteredArticleMetadata(policy, {
    balanceLimit: 0,
    selectionLimit: Math.max(policy.articleSelectionLimit * 2, 600),
  });
  const evidenceTerms = getEvidenceTerms(trendName, sectionKey, sectionLabel);
  const rankedMetadata = metadataArticles
    .map((article) => ({
      ...article,
      sectionScore: scoreSectionMetadata(article, evidenceTerms),
    }))
    .sort((a, b) => {
      if (a.sectionScore !== b.sectionScore) {
        return b.sectionScore - a.sectionScore;
      }
      if (a.relevanceScore !== b.relevanceScore) {
        return b.relevanceScore - a.relevanceScore;
      }
      if (a.weight !== b.weight) {
        return b.weight - a.weight;
      }
      return b.effectiveDateUnix - a.effectiveDateUnix;
    });

  const hydratedFromMetadata = await getArticlesByIds(
    rankedMetadata.slice(0, 18).map((article) => article.id)
  );
  const strictSearchedArticles = await searchArticlesByTerms(
    policy,
    evidenceTerms,
    18,
    { matchMode: "and" }
  );
  const searchedArticles =
    strictSearchedArticles.length >= 8
      ? strictSearchedArticles
      : [
          ...strictSearchedArticles,
          ...(
            await searchArticlesByTerms(policy, evidenceTerms, 18, {
              matchMode: "or",
            })
          ).filter(
            (article) =>
              !strictSearchedArticles.some((strict) => strict.id === article.id)
          ),
        ];
  const metadataScoreById = new Map(
    rankedMetadata.map((article) => [article.id, article.sectionScore])
  );
  const combinedEvidence = selectDiverseEvidence(
    [...hydratedFromMetadata, ...searchedArticles]
      .map((article) => ({
        ...article,
        sectionScore: metadataScoreById.get(article.id) || article.relevanceScore,
      }))
      .filter((article) => article.articleUrl && article.title),
    Math.max(policy.finalEvidencePerTrend * 2, 10)
  );

  if (combinedEvidence.length === 0) {
    throw new Error(`No evidence articles found for deep-dive ${category}/${sectionKey}`);
  }

  const sectionSnapshot = currentData[sectionKey] ?? {};
  const evidencePack = formatEvidencePack(combinedEvidence, evidenceTerms);
  const groundedPrompt = `${baseUserPrompt}

EVIDENCE PACK
Use only the following retrieved articles as evidence. Every cited URL, articleUrl, citationUrls entry, imageUrl, and source label must come from this evidence pack.

${evidencePack}

GROUNDING RULES
- Do not invent sources, URLs, statistics, headlines, quotes, retailers, journals, or image URLs.
- If a metric or claim cannot be directly supported by the evidence pack, rewrite it as qualitative directional language.
- Prefer cross-source synthesis over repeating one article or one publisher.
- Keep the exact structure of the section snapshot below, but replace weak or generic content with evidence-grounded content.

SECTION SNAPSHOT
${JSON.stringify(sectionSnapshot, null, 2)}`;

  const userPrompt = resolveEditableUserPrompt(
    groundedPrompt,
    promptOverride,
    customInstructions
  );
  const systemPrompt = `You are grounding ONLY the "${sectionLabel}" section of a ${category} deep dive for the trend "${trendName}".

Return JSON only.
Return exactly one top-level key: "${sectionKey}".
Use only evidence-pack URLs and images.
If evidence is insufficient for an exact number or citation, simplify the claim instead of fabricating it.`;

  const promptHash = hashPrompt(systemPrompt + userPrompt);
  const rawData = await generateStructuredJSON({
    model,
    temperature,
    apiMode,
    reasoningEffort,
    systemPrompt,
    userPrompt,
    maxTokens: 8000,
  });
  const parsedData = GroundedSectionResponseSchema.parse(rawData);
  const sectionData = parsedData[sectionKey] ?? Object.values(parsedData)[0];
  if (sectionData === undefined) {
    throw new Error(`Grounded deep-dive output missing ${sectionKey}`);
  }

  return {
    sectionData,
    promptHash,
    policy,
    preflight,
    refreshResult,
    debug: includeDebugData
      ? {
          metadataArticles,
          evidencePack: combinedEvidence,
          evidenceTerms,
        }
      : undefined,
  };
}
