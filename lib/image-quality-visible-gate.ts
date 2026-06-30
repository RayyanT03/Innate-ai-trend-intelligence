import {
  getCuratedDefaultImageUrl,
  isImageQualityVerifierConfigured,
  verifyAndSelectImage,
  type ImageQualityCache,
  type ImageQualityHub,
  type VerifyResult,
  type VerifyTrend,
} from "@/lib/image-quality-verifier";
import { isRejectedPrimaryAuditImage } from "@/lib/image-quality-audit";
import type { CardPool, HomeTrend, ManagedCard, TrendImage } from "@/types/home";

type VisibleGateRole =
  | VerifyResult["chosenRole"]
  | "audit-default"
  | "audit-replacement";

export interface VisibleImageGateDecision {
  cardId?: string;
  title: string;
  status?: string;
  previousImageUrl: string;
  candidatePrimaryUrl?: string;
  chosenImageUrl: string;
  chosenRole: VisibleGateRole;
  chosenAltIndex: number | null;
  changed: boolean;
  skippedRejectedPrimaryAudit: boolean;
  modelCalls: number;
  cacheHits: number;
  finalScore?: number;
}

export interface VisibleImageGateResult<T extends HomeTrend> {
  trends: T[];
  cache: ImageQualityCache;
  cacheUpdates: ImageQualityCache;
  decisions: VisibleImageGateDecision[];
  changedCount: number;
}

export interface VisibleImageGateOptions {
  hub: ImageQualityHub;
  sectionId: string;
  cache?: ImageQualityCache;
  trace?: (line: string) => void;
}

export interface CardPoolVisibleImageGateResult {
  pool: CardPool;
  cacheUpdates: ImageQualityCache;
  decisions: VisibleImageGateDecision[];
  changedCount: number;
}

function imageKey(image: Pick<TrendImage, "imageUrl" | "originUrl" | "provider">): string {
  return `${image.imageUrl}::${image.originUrl}::${image.provider}`;
}

function dedupeImages(images: TrendImage[]): TrendImage[] {
  const seen = new Set<string>();
  const out: TrendImage[] = [];
  for (const image of images) {
    if (!image.imageUrl) continue;
    const key = imageKey(image);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(image);
  }
  return out;
}

function firstFinalScore(result: VerifyResult): number | undefined {
  const chosen = result.candidates.find(
    (candidate) => candidate.image_url === result.chosenImageUrl
  );
  const verdict = chosen?.result.final_verdict;
  return verdict ? verdict.quality_score : undefined;
}

function auditImageForRejectedPrimary(
  trend: HomeTrend,
  chosenRole: VisibleGateRole
): TrendImage {
  return {
    imageUrl: trend.imageUrl,
    originUrl: trend.sourceUrl ?? trend.imageUrl,
    provider:
      chosenRole === "default" || chosenRole === "audit-default"
        ? "rejected-primary-curated-default-used"
        : "rejected-primary",
  };
}

function getAuditImageForCurrentPrimary(trend: HomeTrend): TrendImage | undefined {
  return (trend.alternativeImages ?? []).find(
    (image) =>
      image.imageUrl === trend.imageUrl && isRejectedPrimaryAuditImage(image)
  );
}

function buildVerifierTrend(
  trend: HomeTrend
): {
  verifierTrend: VerifyTrend | null;
  primaryWasRejectedAudit: boolean;
} {
  const alternatives = trend.alternativeImages ?? [];
  const rejectedAuditUrls = new Set(
    alternatives
      .filter(isRejectedPrimaryAuditImage)
      .map((image) => image.imageUrl)
  );
  const usableAlternatives = alternatives.filter(
    (image) => Boolean(image.imageUrl) && !isRejectedPrimaryAuditImage(image)
  );
  const primaryWasRejectedAudit =
    Boolean(trend.imageUrl) && rejectedAuditUrls.has(trend.imageUrl);

  if (primaryWasRejectedAudit) {
    const replacementPrimary = usableAlternatives[0];
    if (!replacementPrimary) {
      return { verifierTrend: null, primaryWasRejectedAudit };
    }
    return {
      verifierTrend: {
        imageUrl: replacementPrimary.imageUrl,
        imageAlt: trend.imageAlt,
        alternativeImages: usableAlternatives.slice(1),
        imagePinned: trend.imagePinned,
        title: trend.title,
      },
      primaryWasRejectedAudit,
    };
  }

  if (!trend.imageUrl) {
    return { verifierTrend: null, primaryWasRejectedAudit };
  }

  return {
    verifierTrend: {
      imageUrl: trend.imageUrl,
      imageAlt: trend.imageAlt,
      alternativeImages: usableAlternatives,
      imagePinned: trend.imagePinned,
      title: trend.title,
    },
    primaryWasRejectedAudit,
  };
}

function applyChosenImage<T extends HomeTrend>(
  trend: T,
  chosenImageUrl: string,
  chosenRole: VisibleGateRole
): T {
  if (chosenImageUrl === trend.imageUrl) {
    return trend;
  }

  const alternatives: TrendImage[] = [];
  if (trend.imageUrl) {
    alternatives.push(
      getAuditImageForCurrentPrimary(trend) ??
        auditImageForRejectedPrimary(trend, chosenRole)
    );
  }

  for (const image of trend.alternativeImages ?? []) {
    if (image.imageUrl === chosenImageUrl) continue;
    alternatives.push(image);
  }

  return {
    ...trend,
    imageUrl: chosenImageUrl,
    imageAlt: `${trend.title} visual`,
    alternativeImages: dedupeImages(alternatives),
  };
}

function decisionFor(
  trend: HomeTrend,
  chosenImageUrl: string,
  chosenRole: VisibleGateRole,
  chosenAltIndex: number | null,
  primaryWasRejectedAudit: boolean,
  result?: VerifyResult,
  candidatePrimaryUrl?: string
): VisibleImageGateDecision {
  return {
    cardId: trend.cardId,
    title: trend.title,
    status: trend.status,
    previousImageUrl: trend.imageUrl,
    candidatePrimaryUrl,
    chosenImageUrl,
    chosenRole,
    chosenAltIndex,
    changed: chosenImageUrl !== trend.imageUrl,
    skippedRejectedPrimaryAudit: primaryWasRejectedAudit,
    modelCalls: result?.modelCalls ?? 0,
    cacheHits: result?.cacheHits ?? 0,
    finalScore: result ? firstFinalScore(result) : undefined,
  };
}

export async function verifyTrendImagesForVisibility<T extends HomeTrend>(
  trends: T[],
  options: VisibleImageGateOptions
): Promise<VisibleImageGateResult<T>> {
  const cache: ImageQualityCache = { ...(options.cache ?? {}) };
  const cacheUpdates: ImageQualityCache = {};
  const decisions: VisibleImageGateDecision[] = [];
  const out: T[] = [];

  for (const trend of trends) {
    const { verifierTrend, primaryWasRejectedAudit } = buildVerifierTrend(trend);

    if (!verifierTrend) {
      const chosenImageUrl = getCuratedDefaultImageUrl(options.hub);
      const chosenRole: VisibleGateRole = primaryWasRejectedAudit
        ? "audit-default"
        : "default";
      out.push(applyChosenImage(trend, chosenImageUrl, chosenRole));
      decisions.push(
        decisionFor(
          trend,
          chosenImageUrl,
          chosenRole,
          null,
          primaryWasRejectedAudit
        )
      );
      continue;
    }

    const result = await verifyAndSelectImage(
      verifierTrend,
      { hub: options.hub, section: options.sectionId },
      {
        cache,
        trace: options.trace,
        forceEnabled: true,
        failClosedOnPrimaryInconclusive: true,
      }
    );
    Object.assign(cacheUpdates, result.cacheUpdates);

    const chosenRole: VisibleGateRole =
      result.chosenRole === "primary" && primaryWasRejectedAudit
        ? "audit-replacement"
        : result.chosenRole;
    const chosenImageUrl = result.chosenImageUrl;
    out.push(applyChosenImage(trend, chosenImageUrl, chosenRole));
    decisions.push(
      decisionFor(
        trend,
        chosenImageUrl,
        chosenRole,
        result.chosenAltIndex,
        primaryWasRejectedAudit,
        result,
        verifierTrend.imageUrl
      )
    );
  }

  return {
    trends: out,
    cache,
    cacheUpdates,
    decisions,
    changedCount: decisions.filter((decision) => decision.changed).length,
  };
}

export async function verifyCardPoolImagesForVisibility(
  pool: CardPool,
  options: VisibleImageGateOptions & { onlyCardIds?: string[] }
): Promise<CardPoolVisibleImageGateResult> {
  const only = options.onlyCardIds ? new Set(options.onlyCardIds) : null;
  const selectedCards = only
    ? pool.cards.filter((card) => only.has(card.cardId))
    : pool.cards;

  if (selectedCards.length === 0) {
    return {
      pool,
      cacheUpdates: {},
      decisions: [],
      changedCount: 0,
    };
  }

  // The image-quality gate needs an LLM key. Where none is configured (e.g.
  // local/dev), fall open so the core promote/accept flow still works instead
  // of hard-failing. Production configures the key and keeps the gate active.
  if (!isImageQualityVerifierConfigured()) {
    console.warn(
      "[image-quality-gate] ANTHROPIC_API_KEY not configured — skipping image quality verification for promote (gate falls open)."
    );
    return {
      pool,
      cacheUpdates: {},
      decisions: [],
      changedCount: 0,
    };
  }

  const result = await verifyTrendImagesForVisibility<ManagedCard>(
    selectedCards,
    {
      hub: options.hub,
      sectionId: options.sectionId,
      cache: options.cache ?? pool.imageQualityCache,
      trace: options.trace,
    }
  );
  const byCardId = new Map(
    result.trends.map((card) => [card.cardId, card] as const)
  );

  return {
    pool: {
      ...pool,
      cards: pool.cards.map((card) => byCardId.get(card.cardId) ?? card),
      imageQualityCache: result.cache,
    },
    cacheUpdates: result.cacheUpdates,
    decisions: result.decisions,
    changedCount: result.changedCount,
  };
}
