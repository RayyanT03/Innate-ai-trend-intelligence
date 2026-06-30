export type SectionVariant = "default" | "tinted" | "mindset" | "retailer";

export interface TrendImage {
  imageUrl: string;
  originUrl: string; // article/page where image was found
  provider: string; // "perplexity" | "openai"
  uploadedAt?: string;
}

export interface CitationMetadata {
  url: string;
  canonicalUrl?: string;
  title?: string;
  source?: string;
  publishedAt?: string;
  modifiedAt?: string;
  effectiveDate?: string;
  dateConfidence?: "high" | "medium" | "low";
  fetchedAt?: string;
  fetchStatus?: "resolved" | "not_found" | "failed";
  error?: string;
}

export interface HomeTrend {
  title: string;
  description: string;
  source: string;
  imageUrl: string;
  imageAlt: string;
  slug: string; // kebab-case of title
  // Only for mindset variant:
  badge?: string;
  // Only for retailer variant:
  quote?: string;
  status?: string;
  // Source verification fields:
  sourceUrl?: string; // verified article URL
  sourceVerifiedAt?: string; // ISO timestamp
  citationUrls?: string[]; // additional source URLs
  citationMetadata?: CitationMetadata[]; // structured source/article dates
  // Image provenance:
  alternativeImages?: TrendImage[]; // image options with provenance
  imagePinned?: boolean; // preserve manually selected primary image across refresh
  mainImageUrl?: string; // per-user edit helper: inherited main-hub image
  personalizedFields?: string[]; // per-user edit helper: fields overridden by user
  hasPersonalizedOverlay?: boolean;
  cardId?: string;
  addedAt?: string;
  sourceQualityStatus?: "needs-source-refresh";
  sourceQualityDemotedAt?: string;
  sourceQualityReason?: string;
  // Enriched fields (from client brief — all optional):
  hasGeneratedDeepDive?: boolean;
  deepDiveStatus?: "absent" | "pending" | "ready" | "failed";
  whyItMatters?: string;
  retailerLens?: { retailer: string; angle: string }[];
  horizon?: string; // e.g. "3-5 years" | "12-18 months" | "0-3 months"
  confidence?: string; // e.g. "High" | "Medium" | "Low"
  proofSummary?: {
    type: string;
    claim: string;
    source: string;
    timestamp: string;
  }[];
  notesForDeepDive?: string;
  rankWithinCategory?: number;
}

export interface HomeTrendSection {
  id: string;
  title: string;
  subtitle: string;
  variant: SectionVariant;
  trends: HomeTrend[];
  activeVersion?: string;
  /**
   * Internal server-side render hint copied from card-pool sections so image
   * normalization can respect image-quality verifier decisions. It is stripped
   * before hub data is returned to the client.
   */
  imageQualityCache?: Record<string, CachedImageQualityVerdict>;
  generationMetadata?: {
    surface: "hub" | "deep-dive";
    category: string;
    sectionKey: string;
    sourceCategory: "home" | "beauty";
    sourceGroups?: string[];
    promptOverrideHash?: string;
    promptHash?: string;
    generatedAtUtc: string;
  };
}

export type HomeData = HomeTrendSection[];

// --- Card-level management (incremental refresh) ---

export type CardStatus = "promoted" | "hidden" | "pending" | "queued";

export interface ManagedCard extends HomeTrend {
  cardId: string;
  status: CardStatus;
  addedAt: string;
  refreshBatchId: string;
  refreshType: "full" | "incremental" | "seed";
}

/**
 * Per-image-URL verdict cache produced by the image quality verifier
 * (`lib/image-quality-verifier.ts`). Keyed by SHA-256(image_url) prefix.
 * Stored at section-pool level so duplicate URLs across cards in a section
 * only get classified once. Forwards-compatible — pre-Phase-2 pools simply
 * omit the field.
 */
export interface CachedImageQualityVerdict {
  verdict: {
    is_low_quality: boolean;
    quality_score: number;
    primary_reason: string;
    details: string;
    flags: string[];
  };
  classified_at: string;
  model: string;
  attempt: "url" | "bytes";
}

export interface CardPool {
  sectionMeta: {
    id: string;
    title: string;
    subtitle: string;
    variant: SectionVariant;
  };
  cards: ManagedCard[];
  lastRefreshedAt?: string;
  /**
   * Optional verdict cache for the image quality verifier. Each key is a
   * SHA-256(image_url) prefix. Cached verdicts skip re-classification when
   * the same URL is encountered on a future refresh. Cache misses on a
   * different model id force re-classification (so a model upgrade
   * invalidates stale verdicts implicitly).
   */
  imageQualityCache?: Record<string, CachedImageQualityVerdict>;
}
