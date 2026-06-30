import Anthropic from "@anthropic-ai/sdk";
import type { HomeTrend, ManagedCard } from "@/types/home";

export type TrendDuplicateVerdict =
  | "unique"
  | "duplicate"
  | "too_similar"
  | "uncertain";

export interface TrendDuplicateCandidate {
  id: string;
  title: string;
  description?: string;
  slug?: string;
}

export interface TrendDuplicateReference extends TrendDuplicateCandidate {
  status?: ManagedCard["status"];
  cardId?: string;
}

export interface TrendDuplicateDecision {
  candidateId: string;
  verdict: TrendDuplicateVerdict;
  confidence: number;
  reason: string;
  duplicateOf?: string;
  source: "deterministic" | "anthropic" | "fallback";
}

export interface TrendDuplicatePairCandidate {
  pairId: string;
  left: TrendDuplicateReference;
  right: TrendDuplicateReference;
  signal?: string;
}

export interface TrendDuplicatePairDecision {
  pairId: string;
  verdict: TrendDuplicateVerdict;
  confidence: number;
  reason: string;
  source: "anthropic" | "fallback";
}

export interface TrendDuplicateFilterResult<T extends HomeTrend> {
  accepted: T[];
  rejected: T[];
  decisions: TrendDuplicateDecision[];
  model?: string;
}

const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "into",
  "this",
  "that",
  "trend",
  "trends",
  "home",
  "beauty",
  "new",
  "signal",
  "signals",
]);

let anthropicClient: Anthropic | null = null;

function getAnthropicClient(): Anthropic {
  if (!anthropicClient) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey || apiKey === "your-api-key-here") {
      throw new Error("ANTHROPIC_API_KEY is not configured");
    }
    anthropicClient = new Anthropic({ apiKey });
  }
  return anthropicClient;
}

function parseJsonObject(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    const objectMatch = text.match(/\{[\s\S]*\}/);
    if (objectMatch) {
      return JSON.parse(objectMatch[0]) as Record<string, unknown>;
    }
    throw new Error("Model did not return JSON");
  }
}

export function normalizeTrendText(value: string | undefined): string {
  return String(value || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizeTrendSlug(value: string | undefined): string {
  return normalizeTrendText(value).replace(/\s+/g, "-");
}

function tokenSet(value: string | undefined): Set<string> {
  return new Set(
    normalizeTrendText(value)
      .split(" ")
      .filter((token) => token.length > 2 && !STOPWORDS.has(token))
  );
}

function jaccard(a: string | undefined, b: string | undefined): number {
  const left = tokenSet(a);
  const right = tokenSet(b);
  if (left.size === 0 || right.size === 0) {
    return 0;
  }
  let intersection = 0;
  for (const token of left) {
    if (right.has(token)) {
      intersection += 1;
    }
  }
  return intersection / (left.size + right.size - intersection);
}

export function trendToDuplicateCandidate(
  trend: HomeTrend,
  index: number
): TrendDuplicateCandidate {
  return {
    id: trend.slug || `candidate-${index}`,
    title: trend.title,
    description: trend.description,
    slug: trend.slug,
  };
}

export function cardToDuplicateReference(
  card: ManagedCard
): TrendDuplicateReference {
  return {
    id: card.cardId || card.slug || card.title,
    cardId: card.cardId,
    status: card.status,
    title: card.title,
    description: card.description,
    slug: card.slug,
  };
}

export function deterministicDuplicateDecision(
  candidate: TrendDuplicateCandidate,
  existing: TrendDuplicateReference[]
): TrendDuplicateDecision | null {
  const candidateSlug = normalizeTrendSlug(candidate.slug || candidate.title);
  const candidateTitle = normalizeTrendText(candidate.title);
  const candidateCombined = `${candidate.title}\n${candidate.description || ""}`;

  for (const reference of existing) {
    const referenceSlug = normalizeTrendSlug(reference.slug || reference.title);
    const referenceTitle = normalizeTrendText(reference.title);
    if (candidateSlug && referenceSlug && candidateSlug === referenceSlug) {
      return {
        candidateId: candidate.id,
        verdict: "duplicate",
        confidence: 1,
        duplicateOf: reference.id,
        reason: `Exact slug match with "${reference.title}"`,
        source: "deterministic",
      };
    }
    if (candidateTitle && referenceTitle && candidateTitle === referenceTitle) {
      return {
        candidateId: candidate.id,
        verdict: "duplicate",
        confidence: 1,
        duplicateOf: reference.id,
        reason: `Exact title match with "${reference.title}"`,
        source: "deterministic",
      };
    }

    const titleSimilarity = jaccard(candidate.title, reference.title);
    const descriptionSimilarity = jaccard(
      candidate.description,
      reference.description
    );
    const combinedSimilarity = jaccard(
      candidateCombined,
      `${reference.title}\n${reference.description || ""}`
    );
    const titleContains =
      candidateTitle.length > 0 &&
      referenceTitle.length > 0 &&
      (candidateTitle.includes(referenceTitle) ||
        referenceTitle.includes(candidateTitle));

    if (
      titleSimilarity >= 0.72 ||
      descriptionSimilarity >= 0.82 ||
      combinedSimilarity >= 0.78 ||
      (titleContains && titleSimilarity >= 0.5)
    ) {
      return {
        candidateId: candidate.id,
        verdict: "too_similar",
        confidence: Math.max(
          titleSimilarity,
          descriptionSimilarity,
          combinedSimilarity,
          0.78
        ),
        duplicateOf: reference.id,
        reason: `High text overlap with "${reference.title}"`,
        source: "deterministic",
      };
    }
  }

  return null;
}

async function judgeTrendDuplicatesWithAnthropic(args: {
  candidates: TrendDuplicateCandidate[];
  existing: TrendDuplicateReference[];
  model?: string;
}): Promise<{ decisions: TrendDuplicateDecision[]; model: string }> {
  if (args.candidates.length === 0 || args.existing.length === 0) {
    return { decisions: [], model: args.model || "" };
  }

  const model =
    args.model ||
    process.env.ANTHROPIC_DUPLICATE_CHECK_MODEL ||
    process.env.SOURCE_AUDIT_ANTHROPIC_MODEL ||
    "claude-haiku-4-5";
  const client = getAnthropicClient();
  const response = await client.messages.create({
    model,
    max_tokens: 1200,
    temperature: 0,
    system:
      "You judge whether proposed trend cards are duplicates or materially too similar to existing cards in the same category. Be conservative: only reject when the user would see it as the same trend, a renamed version, or the same core consumer/commercial signal. Return only JSON.",
    messages: [
      {
        role: "user",
        content: JSON.stringify({
          existing: args.existing.map((item) => ({
            id: item.id,
            title: item.title,
            description: item.description,
            status: item.status,
          })),
          candidates: args.candidates.map((item) => ({
            id: item.id,
            title: item.title,
            description: item.description,
          })),
          outputContract: {
            decisions: [
              {
                candidateId: "candidate id",
                verdict: "unique | duplicate | too_similar | uncertain",
                duplicateOf: "existing id when duplicate or too_similar",
                confidence: "number from 0 to 1",
                reason: "short user-readable reason",
              },
            ],
          },
        }),
      },
    ],
  });
  const content = response.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n");
  const parsed = parseJsonObject(content);
  const rawDecisions = Array.isArray(parsed.decisions)
    ? parsed.decisions
    : [];
  const candidateIds = new Set(args.candidates.map((candidate) => candidate.id));

  return {
    model,
    decisions: rawDecisions
      .map((item) => item as Record<string, unknown>)
      .filter((item) => candidateIds.has(String(item.candidateId || "")))
      .map((item) => {
        const verdict =
          item.verdict === "unique" ||
          item.verdict === "duplicate" ||
          item.verdict === "too_similar" ||
          item.verdict === "uncertain"
            ? item.verdict
            : "uncertain";
        return {
          candidateId: String(item.candidateId),
          verdict,
          confidence: Math.max(0, Math.min(1, Number(item.confidence ?? 0.5))),
          duplicateOf:
            typeof item.duplicateOf === "string"
              ? item.duplicateOf
              : undefined,
          reason: String(item.reason || "No reason provided"),
          source: "anthropic" as const,
        };
      }),
  };
}

export async function judgeTrendDuplicatePairsWithAnthropic(args: {
  pairs: TrendDuplicatePairCandidate[];
  model?: string;
}): Promise<{ decisions: TrendDuplicatePairDecision[]; model: string }> {
  if (args.pairs.length === 0) {
    return { decisions: [], model: args.model || "" };
  }

  const model =
    args.model ||
    process.env.ANTHROPIC_DUPLICATE_CHECK_MODEL ||
    process.env.SOURCE_AUDIT_ANTHROPIC_MODEL ||
    "claude-haiku-4-5";
  const client = getAnthropicClient();
  const response = await client.messages.create({
    model,
    max_tokens: 4000,
    temperature: 0,
    system:
      "You judge whether two trend cards in the same dashboard category are duplicates or materially too similar. Mark duplicate or too_similar only when a client reviewing the board would experience them as the same trend, a renamed version, or the same core consumer/commercial signal. Do not reject merely adjacent trends. Return only JSON.",
    messages: [
      {
        role: "user",
        content: JSON.stringify({
          pairs: args.pairs.map((pair) => ({
            pairId: pair.pairId,
            signal: pair.signal,
            left: {
              id: pair.left.id,
              title: pair.left.title,
              description: pair.left.description,
              status: pair.left.status,
            },
            right: {
              id: pair.right.id,
              title: pair.right.title,
              description: pair.right.description,
              status: pair.right.status,
            },
          })),
          outputContract: {
            decisions: [
              {
                pairId: "pair id",
                verdict: "unique | duplicate | too_similar | uncertain",
                confidence: "number from 0 to 1",
                reason: "short user-readable reason",
              },
            ],
          },
        }),
      },
    ],
  });
  const content = response.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n");
  const parsed = parseJsonObject(content);
  const rawDecisions = Array.isArray(parsed.decisions)
    ? parsed.decisions
    : [];
  const pairIds = new Set(args.pairs.map((pair) => pair.pairId));

  return {
    model,
    decisions: rawDecisions
      .map((item) => item as Record<string, unknown>)
      .filter((item) => pairIds.has(String(item.pairId || "")))
      .map((item) => {
        const verdict =
          item.verdict === "unique" ||
          item.verdict === "duplicate" ||
          item.verdict === "too_similar" ||
          item.verdict === "uncertain"
            ? item.verdict
            : "uncertain";
        return {
          pairId: String(item.pairId),
          verdict,
          confidence: Math.max(0, Math.min(1, Number(item.confidence ?? 0.5))),
          reason: String(item.reason || "No reason provided"),
          source: "anthropic" as const,
        };
      }),
  };
}

function shouldReject(decision: TrendDuplicateDecision): boolean {
  return (
    (decision.verdict === "duplicate" || decision.verdict === "too_similar") &&
    decision.confidence >= 0.72
  );
}

export async function filterDuplicateTrendCandidates<T extends HomeTrend>({
  trends,
  existingCards,
  useAnthropic = true,
  model,
}: {
  trends: T[];
  existingCards: ManagedCard[];
  useAnthropic?: boolean;
  model?: string;
}): Promise<TrendDuplicateFilterResult<T>> {
  const existing = existingCards.map(cardToDuplicateReference);
  const accepted: T[] = [];
  const rejected: T[] = [];
  const decisions: TrendDuplicateDecision[] = [];
  const provisionalReferences: TrendDuplicateReference[] = [];
  const anthropicCandidates: Array<{
    trend: T;
    candidate: TrendDuplicateCandidate;
  }> = [];

  for (let index = 0; index < trends.length; index += 1) {
    const trend = trends[index];
    const candidate = trendToDuplicateCandidate(trend, index);
    const deterministic = deterministicDuplicateDecision(candidate, [
      ...existing,
      ...provisionalReferences,
    ]);
    if (deterministic) {
      decisions.push(deterministic);
      rejected.push(trend);
      continue;
    }
    provisionalReferences.push({
      ...candidate,
      status: "pending",
    });
    anthropicCandidates.push({ trend, candidate });
  }

  let anthropicDecisionById = new Map<string, TrendDuplicateDecision>();
  let resolvedModel: string | undefined;
  if (useAnthropic && anthropicCandidates.length > 0 && existing.length > 0) {
    try {
      const judged = await judgeTrendDuplicatesWithAnthropic({
        candidates: anthropicCandidates.map((item) => item.candidate),
        existing,
        model,
      });
      resolvedModel = judged.model;
      anthropicDecisionById = new Map(
        judged.decisions.map((decision) => [decision.candidateId, decision])
      );
    } catch (error) {
      for (const { candidate } of anthropicCandidates) {
        anthropicDecisionById.set(candidate.id, {
          candidateId: candidate.id,
          verdict: "unique",
          confidence: 0.5,
          reason: `Kept after duplicate-check model fallback: ${
            error instanceof Error ? error.message : "unknown error"
          }`,
          source: "fallback",
        });
      }
    }
  }

  for (const { trend, candidate } of anthropicCandidates) {
    const decision =
      anthropicDecisionById.get(candidate.id) || {
        candidateId: candidate.id,
        verdict: "unique" as const,
        confidence: 1,
        reason: "No duplicate found by deterministic checks",
        source: "deterministic" as const,
      };
    decisions.push(decision);
    if (shouldReject(decision)) {
      rejected.push(trend);
    } else {
      accepted.push(trend);
    }
  }

  return {
    accepted,
    rejected,
    decisions,
    model: resolvedModel,
  };
}
