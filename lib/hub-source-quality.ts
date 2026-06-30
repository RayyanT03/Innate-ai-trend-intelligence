import type {
  CardPool,
  CitationMetadata,
  HomeTrend,
  HomeTrendSection,
  ManagedCard,
  TrendImage,
} from "@/types/home";
import {
  deriveSourceLabelFromUrl,
  extractSourceClaimAtoms,
  sourceLabelMatchesUrl,
  stripUnsupportedClaimAtoms,
  textContainsClaimAtom,
} from "@/lib/source-quality-claim-support";
import {
  resolveSourceQualityFreshnessPolicy,
  type SourceQualityFreshnessPolicyOptions,
} from "@/lib/source-quality-freshness-policy";
import {
  clientContentExclusionReasonForTrendLike,
  isClientContentExcludedTrendLike,
} from "@/lib/client-content-policy";

const DIRECT_ASSET_RE = /\.(?:jpe?g|png|gif|webp|avif|svg|pdf)(?:[?#].*)?$/i;
const YEAR_RE = /\b(20[0-2]\d)\b/g;
const NUMERIC_DATE_RE = /\b(20[0-2]\d)[/-](\d{1,2})(?:[/-](\d{1,2}))?\b/g;
const MONTH_DATE_RE =
  /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2}),?\s+(20[0-2]\d)\b/gi;
type HubUrlClass =
  | "article"
  | "product"
  | "allowed-category"
  | "generic-category"
  | "landing-or-event"
  | "direct-asset"
  | "invalid";

interface HubSourceQualityOptions extends SourceQualityFreshnessPolicyOptions {
  demoteEmptyCards?: boolean;
  dropEmptyTrends?: boolean;
  dropClientExcludedTrends?: boolean;
}

interface HubClaimSupportOptions {
  enabled?: boolean;
  timeoutMs?: number;
}

interface StaleAssessment {
  stale: boolean;
  reason?: string;
}

const FUTURE_FRESHNESS_TOLERANCE_MS = 2 * 24 * 60 * 60 * 1000;

export function normalizeHubSourceUrl(value?: string): string {
  if (!value || !/^https?:\/\//i.test(value.trim())) {
    return "";
  }
  try {
    const parsed = new URL(value.trim());
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return "";
  }
}

function minFreshnessMs(options?: HubSourceQualityOptions): number {
  return resolveSourceQualityFreshnessPolicy(options).minFreshnessMs;
}

function minFreshnessYear(options?: HubSourceQualityOptions): number {
  return new Date(minFreshnessMs(options)).getUTCFullYear();
}

function minFreshnessDateLabel(options?: HubSourceQualityOptions): string {
  return resolveSourceQualityFreshnessPolicy(options).minFreshnessDate.slice(0, 10);
}

function maxFreshnessMs(options?: SourceQualityFreshnessPolicyOptions): number {
  return (
    Date.parse(resolveSourceQualityFreshnessPolicy(options).nowIso) +
    FUTURE_FRESHNESS_TOLERANCE_MS
  );
}

function maxFreshnessDateLabel(options?: SourceQualityFreshnessPolicyOptions): string {
  return resolveSourceQualityFreshnessPolicy(options).nowIso.slice(0, 10);
}

function safeDateMs(
  value?: string,
  options?: SourceQualityFreshnessPolicyOptions
): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return null;
  const year = new Date(parsed).getUTCFullYear();
  if (year < 2000 || year > 2030) return null;
  if (parsed > maxFreshnessMs(options)) return null;
  return parsed;
}

function hasFreshMetadata(
  metadata: CitationMetadata | undefined,
  options?: HubSourceQualityOptions
): boolean | null {
  if (!metadata) return null;
  const minMs = minFreshnessMs(options);
  const dates = [
    metadata.modifiedAt,
    metadata.effectiveDate,
    metadata.publishedAt,
  ]
    .map((value) => safeDateMs(value, options))
    .filter((value): value is number => value !== null);
  if (dates.length === 0) return null;
  return Math.max(...dates) >= minMs;
}

function hasFutureMetadataDate(
  metadata: CitationMetadata | undefined,
  options?: HubSourceQualityOptions
): boolean {
  if (!metadata) return false;
  const maxMs = maxFreshnessMs(options);
  return [metadata.modifiedAt, metadata.effectiveDate, metadata.publishedAt].some(
    (value) => {
      if (!value) return false;
      const parsed = Date.parse(value);
      return Number.isFinite(parsed) && parsed > maxMs;
    }
  );
}

function yearSignals(value: string): number[] {
  return [...value.matchAll(YEAR_RE)]
    .map((match) => Number(match[1]))
    .filter((year) => Number.isFinite(year));
}

function monthNameToNumber(value: string): number {
  const months = [
    "jan",
    "feb",
    "mar",
    "apr",
    "may",
    "jun",
    "jul",
    "aug",
    "sep",
    "oct",
    "nov",
    "dec",
  ];
  return months.findIndex((month) => value.toLowerCase().startsWith(month)) + 1;
}

function exactDateSignalMs(
  value: string,
  options?: SourceQualityFreshnessPolicyOptions
): number[] {
  const dates: number[] = [];
  for (const match of value.matchAll(NUMERIC_DATE_RE)) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3] || "1");
    const ms = Date.UTC(year, month - 1, day);
    if (
      Number.isFinite(ms) &&
      ms <= maxFreshnessMs(options) &&
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= 31
    ) {
      dates.push(ms);
    }
  }
  for (const match of value.matchAll(MONTH_DATE_RE)) {
    const month = monthNameToNumber(match[1]);
    const day = Number(match[2]);
    const year = Number(match[3]);
    const ms = Date.UTC(year, month - 1, day);
    if (
      Number.isFinite(ms) &&
      ms <= maxFreshnessMs(options) &&
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= 31
    ) {
      dates.push(ms);
    }
  }
  return dates;
}

function hasOnlyOldYearSignals(
  value: string,
  options?: HubSourceQualityOptions
): boolean {
  const years = yearSignals(value);
  if (years.length === 0) return false;
  return Math.max(...years) < minFreshnessYear(options);
}

function sourceHostPath(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}${parsed.pathname}`.toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

function isDirectAssetUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (DIRECT_ASSET_RE.test(parsed.pathname)) return true;
    const proxiedUrl = parsed.searchParams.get("url");
    return Boolean(proxiedUrl && DIRECT_ASSET_RE.test(new URL(proxiedUrl).pathname));
  } catch {
    return DIRECT_ASSET_RE.test(url);
  }
}

function isLocalUploadedImageUrl(url: string | undefined): boolean {
  return Boolean(url?.startsWith("/uploads/"));
}

function classifyHubSourceUrl(url: string): HubUrlClass {
  const normalized = normalizeHubSourceUrl(url);
  if (!normalized) return "invalid";
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return "invalid";
  }
  const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
  const pathname = parsed.pathname.toLowerCase();
  if (
    DIRECT_ASSET_RE.test(pathname) ||
    isDirectAssetUrl(normalized) ||
    pathname.startsWith("/images/") ||
    host.startsWith("assets.") ||
    host.includes(".assets.")
  ) {
    return "direct-asset";
  }
  if (
    pathname.includes("/events/") ||
    pathname.includes("/event/") ||
    pathname.includes("/webinar")
  ) {
    return "landing-or-event";
  }
  if (pathname.includes("/products/") || pathname.includes("/product/")) {
    return "product";
  }
  if (host === "marksandspencer.com" && /\/p\/hbp\d+/i.test(pathname)) {
    return "product";
  }
  if (
    host === "gov.uk" &&
    pathname.startsWith("/government/collections/plastic-packaging-tax")
  ) {
    return "allowed-category";
  }
  if (
    pathname.includes("/collections/diffuser-refills") ||
    pathname.includes("/collections/refillables")
  ) {
    return "allowed-category";
  }
  if (
    pathname.startsWith("/collections/") ||
    pathname.includes("/collections/") ||
    pathname.startsWith("/c/") ||
    pathname.includes("/specialbuys/") ||
    pathname.startsWith("/category/") ||
    pathname.includes("/category/")
  ) {
    return "generic-category";
  }
  return "article";
}

function metadataByUrl(trend: HomeTrend): Map<string, CitationMetadata> {
  const result = new Map<string, CitationMetadata>();
  for (const metadata of trend.citationMetadata || []) {
    const keys = [
      normalizeHubSourceUrl(metadata.url),
      normalizeHubSourceUrl(metadata.canonicalUrl),
    ].filter(Boolean);
    for (const key of keys) result.set(key, metadata);
  }
  return result;
}

export function assessHubSourceFreshness(options: {
  url: string;
  metadata?: CitationMetadata;
  title?: string;
} & SourceQualityFreshnessPolicyOptions): StaleAssessment {
  const normalized = normalizeHubSourceUrl(options.url);
  if (!normalized) {
    return { stale: true, reason: "invalid-url" };
  }
  const urlClass = classifyHubSourceUrl(normalized);
  if (urlClass === "direct-asset") {
    return { stale: true, reason: "direct-asset-used-as-source" };
  }
  if (urlClass === "landing-or-event") {
    return { stale: true, reason: "landing-or-event-used-as-source" };
  }
  if (urlClass === "generic-category") {
    return { stale: true, reason: "generic-category-used-as-source" };
  }
  const qualityOptions = options;
  const metadataFresh = hasFreshMetadata(options.metadata, qualityOptions);
  if (metadataFresh === true) return { stale: false };
  if (metadataFresh === null && hasFutureMetadataDate(options.metadata, qualityOptions)) {
    return { stale: true, reason: `metadata-after-${maxFreshnessDateLabel(qualityOptions)}` };
  }
  if (metadataFresh === false) {
    return { stale: true, reason: `metadata-before-${minFreshnessDateLabel(qualityOptions)}` };
  }

  const exactSignals = exactDateSignalMs(
    `${sourceHostPath(normalized)} ${options.title || ""}`,
    qualityOptions
  );
  if (exactSignals.length > 0) {
    return Math.max(...exactSignals) >= minFreshnessMs(qualityOptions)
      ? { stale: false }
      : { stale: true, reason: `date-signal-before-${minFreshnessDateLabel(qualityOptions)}` };
  }

  if (hasOnlyOldYearSignals(sourceHostPath(normalized), qualityOptions)) {
    return { stale: true, reason: `url-year-before-${minFreshnessDateLabel(qualityOptions)}` };
  }
  if (
    /\b2024\b/i.test(sourceHostPath(normalized)) &&
    /\b(?:into|to|-)?\s*2025\b/i.test(sourceHostPath(normalized))
  ) {
    return { stale: true, reason: "mixed-old-year-framing" };
  }
  if (
    options.title &&
    hasOnlyOldYearSignals(options.title, qualityOptions)
  ) {
    return { stale: true, reason: `title-year-before-${minFreshnessDateLabel(qualityOptions)}` };
  }

  return { stale: false };
}

export function hasFreshHubSourceDateEvidence(options: {
  url: string;
  metadata?: CitationMetadata;
  title?: string;
} & SourceQualityFreshnessPolicyOptions): boolean {
  const normalized = normalizeHubSourceUrl(options.url);
  if (!normalized) return false;
  const urlClass = classifyHubSourceUrl(normalized);
  if (
    urlClass === "direct-asset" ||
    urlClass === "landing-or-event" ||
    urlClass === "generic-category"
  ) {
    return false;
  }

  const qualityOptions = options;
  if (hasFreshMetadata(options.metadata, qualityOptions) === true) {
    return true;
  }

  const exactSignals = exactDateSignalMs(
    `${sourceHostPath(normalized)} ${options.title || ""}`,
    qualityOptions
  );
  return exactSignals.length > 0 && Math.max(...exactSignals) >= minFreshnessMs(qualityOptions);
}

function dedupeUrls(urls: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const url of urls) {
    const normalized = normalizeHubSourceUrl(url);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

function ensurePrimaryCitationUrl(
  primaryUrl: string | undefined,
  citationUrls: string[]
): string[] {
  const citations = dedupeUrls(citationUrls);
  const primary = normalizeHubSourceUrl(primaryUrl);
  if (!primary) return citations;
  const primaryKey = primary.toLowerCase();
  if (citations.some((url) => url.toLowerCase() === primaryKey)) {
    return citations;
  }
  return [primary, ...citations];
}

function sourceLabelFromUrl(
  url: string,
  metadata?: CitationMetadata,
  currentLabel?: string
): string {
  try {
    if (currentLabel && sourceLabelMatchesUrl(currentLabel, url)) {
      return currentLabel;
    }
    if (metadata?.source && sourceLabelMatchesUrl(metadata.source, url)) {
      return metadata.source;
    }
    return deriveSourceLabelFromUrl(url);
  } catch {
    return metadata?.source || "Verified source";
  }
}

function filterCitationMetadata(
  metadata: CitationMetadata[] | undefined,
  keptUrls: string[]
): CitationMetadata[] | undefined {
  if (!metadata?.length) return metadata;
  const kept = new Set(keptUrls.map(normalizeHubSourceUrl).filter(Boolean));
  return metadata.filter((entry) => {
    const keys = [
      normalizeHubSourceUrl(entry.url),
      normalizeHubSourceUrl(entry.canonicalUrl),
    ].filter(Boolean);
    return keys.some((key) => kept.has(key));
  });
}

function filterAlternativeImages(
  images: TrendImage[] | undefined,
  metadata: Map<string, CitationMetadata>,
  staleSourceUrls: Set<string>,
  keptEvidenceUrls: Set<string>,
  options?: HubSourceQualityOptions
): { kept: TrendImage[] | undefined; removedImageUrls: Set<string>; removedCount: number } {
  if (!images?.length) {
    return {
      kept: images,
      removedImageUrls: new Set(),
      removedCount: 0,
    };
  }

  const removedImageUrls = new Set<string>();
  const kept = images.filter((image) => {
    if (isLocalUploadedImageUrl(image.imageUrl)) return true;
    const originUrl = normalizeHubSourceUrl(image.originUrl);
    if (!originUrl) return true;
    const originIsCurrentEvidence = keptEvidenceUrls.has(originUrl);
    const originMetadata = metadata.get(originUrl);
    if (originMetadata?.fetchStatus === "not_found" && !originIsCurrentEvidence) {
      removedImageUrls.add(image.imageUrl);
      return false;
    }
    const assessment = assessHubSourceFreshness({
      url: originUrl,
      metadata: originMetadata,
      ...options,
    });
    if (assessment.stale) {
      removedImageUrls.add(image.imageUrl);
      return false;
    }
    const metadataFresh = hasFreshMetadata(originMetadata, options);
    const shouldReviewOrigin =
      staleSourceUrls.has(originUrl) ||
      metadataFresh === false ||
      hasOnlyOldYearSignals(sourceHostPath(originUrl), options);
    if (!shouldReviewOrigin) return true;
    return true;
  });

  return {
    kept,
    removedImageUrls,
    removedCount: images.length - kept.length,
  };
}

function filterProofSummary(
  proofSummary: HomeTrend["proofSummary"],
  options?: HubSourceQualityOptions
): { kept: HomeTrend["proofSummary"]; removedCount: number } {
  if (!proofSummary?.length) {
    return { kept: proofSummary, removedCount: 0 };
  }
  const kept = proofSummary.filter((proof) => {
    const timestamp = proof.timestamp || "";
    const timestampMs = safeDateMs(timestamp, options);
    if (timestampMs !== null) return timestampMs >= minFreshnessMs(options);
    if (!timestamp) return true;
    return !hasOnlyOldYearSignals(timestamp, options);
  });
  return { kept, removedCount: proofSummary.length - kept.length };
}

export function sanitizeHubTrendSources(
  trend: HomeTrend,
  options: HubSourceQualityOptions = {}
): HomeTrend {
  const metadata = metadataByUrl(trend);
  const sourceUrl = normalizeHubSourceUrl(trend.sourceUrl);
  const citationUrls = dedupeUrls(trend.citationUrls || []);
  const staleSourceUrls = new Set<string>();
  const originalEvidenceCount = [sourceUrl, ...citationUrls].filter(Boolean).length;
  let removedCount = 0;

  const keptCitationUrls = citationUrls.filter((url) => {
    const assessment = assessHubSourceFreshness({
      url,
      metadata: metadata.get(url),
      title: metadata.get(url)?.title,
      ...options,
    });
    if (!assessment.stale) return true;
    removedCount += 1;
    staleSourceUrls.add(url);
    return false;
  });

  const primaryAssessment = sourceUrl
      ? assessHubSourceFreshness({
          url: sourceUrl,
          metadata: metadata.get(sourceUrl),
          title: metadata.get(sourceUrl)?.title,
          ...options,
        })
    : { stale: false };
  if (sourceUrl && primaryAssessment.stale) {
    removedCount += 1;
    staleSourceUrls.add(sourceUrl);
  }

  const nextSourceUrl =
    sourceUrl && !primaryAssessment.stale
      ? sourceUrl
      : keptCitationUrls[0] || undefined;
  const keptEvidenceUrls = new Set(dedupeUrls([nextSourceUrl, ...keptCitationUrls]));

  const alternatives = filterAlternativeImages(
    trend.alternativeImages,
    metadata,
    staleSourceUrls,
    keptEvidenceUrls,
    options
  );
  removedCount += alternatives.removedCount;

  const proofSummary = filterProofSummary(trend.proofSummary, options);
  removedCount += proofSummary.removedCount;

  const visibleCitationUrls = ensurePrimaryCitationUrl(
    nextSourceUrl,
    keptCitationUrls
  );
  const keptSourceUrls = dedupeUrls([nextSourceUrl, ...visibleCitationUrls]);
  const nextMetadata = filterCitationMetadata(trend.citationMetadata, keptSourceUrls);
  const selectedImageWasRemoved =
    Boolean(trend.imageUrl) &&
    !isLocalUploadedImageUrl(trend.imageUrl) &&
    alternatives.removedImageUrls.has(trend.imageUrl);
  const nextImageUrl = selectedImageWasRemoved
    ? alternatives.kept?.[0]?.imageUrl || ""
    : trend.imageUrl;
  const hadSourceEvidence = originalEvidenceCount > 0;
  const hasRemainingSourceEvidence =
    Boolean(nextSourceUrl) || keptCitationUrls.length > 0;
  const shouldMarkRefresh =
    hadSourceEvidence && removedCount > 0 && !hasRemainingSourceEvidence;

  const sanitized: HomeTrend = {
    ...trend,
    imageUrl: nextImageUrl,
    sourceUrl: nextSourceUrl,
  };
  if (trend.citationUrls || visibleCitationUrls.length > 0) {
    sanitized.citationUrls = visibleCitationUrls;
  } else {
    delete sanitized.citationUrls;
  }
  if (nextMetadata?.length) {
    sanitized.citationMetadata = nextMetadata;
  } else {
    delete sanitized.citationMetadata;
  }
  if (trend.alternativeImages || alternatives.kept?.length) {
    sanitized.alternativeImages = alternatives.kept;
  } else {
    delete sanitized.alternativeImages;
  }
  if (trend.proofSummary || proofSummary.kept?.length) {
    sanitized.proofSummary = proofSummary.kept;
  } else {
    delete sanitized.proofSummary;
  }

  if (nextSourceUrl) {
    sanitized.source = sourceLabelFromUrl(
      nextSourceUrl,
      metadata.get(nextSourceUrl),
      trend.source
    );
  }

  if (shouldMarkRefresh) {
    sanitized.sourceQualityStatus = "needs-source-refresh";
    sanitized.sourceQualityDemotedAt =
      trend.sourceQualityDemotedAt || new Date().toISOString();
    sanitized.sourceQualityReason =
      "All visible hub-card source URLs were stale or invalid.";
  } else if (trend.sourceQualityStatus === "needs-source-refresh" && hasRemainingSourceEvidence) {
    delete sanitized.sourceQualityStatus;
    delete sanitized.sourceQualityDemotedAt;
    delete sanitized.sourceQualityReason;
  }

  return sanitized;
}

function sanitizeManagedCard(
  card: ManagedCard,
  options: HubSourceQualityOptions
): ManagedCard {
  const sanitized = sanitizeHubTrendSources(card, options) as ManagedCard;
  const exclusionReason = clientContentExclusionReasonForTrendLike(card);
  if (exclusionReason && !options.dropClientExcludedTrends) {
    return {
      ...sanitized,
      status: "hidden",
      sourceQualityStatus: "needs-source-refresh",
      sourceQualityDemotedAt:
        sanitized.sourceQualityDemotedAt || new Date().toISOString(),
      sourceQualityReason: `Client feedback excluded content: ${exclusionReason}.`,
    };
  }
  if (
    options.demoteEmptyCards &&
    sanitized.sourceQualityStatus === "needs-source-refresh" &&
    (sanitized.status === "promoted" || sanitized.status === "pending")
  ) {
    return {
      ...sanitized,
      status: "hidden",
    };
  }
  return sanitized;
}

export function sanitizeHubCardPoolSources(
  pool: CardPool,
  options: HubSourceQualityOptions = {}
): CardPool {
  const rawCards = options.dropClientExcludedTrends
    ? pool.cards.filter((card) => !isClientContentExcludedTrendLike(card))
    : pool.cards;
  return {
    ...pool,
    cards: rawCards.map((card) => sanitizeManagedCard(card, options)),
  };
}

export function sanitizeHubSectionSources(
  section: HomeTrendSection,
  options: HubSourceQualityOptions = {}
): HomeTrendSection {
  const trends = section.trends.map((trend) =>
    sanitizeHubTrendSources(trend, options)
  );
  const visibleTrends = trends.filter((trend) => {
    if (
      options.dropClientExcludedTrends &&
      isClientContentExcludedTrendLike(trend)
    ) {
      return false;
    }
    if (options.dropEmptyTrends && trend.sourceQualityStatus === "needs-source-refresh") {
      return false;
    }
    return true;
  });
  return {
    ...section,
    trends:
      options.dropEmptyTrends || options.dropClientExcludedTrends
        ? visibleTrends
        : trends,
  };
}

export function sanitizeHubSectionPayload<T>(data: T): T {
  if (
    data &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    Array.isArray((data as { trends?: unknown }).trends)
  ) {
    return sanitizeHubSectionSources(data as unknown as HomeTrendSection, {
      dropClientExcludedTrends: true,
    }) as T;
  }
  return data;
}

function trendToManagedCard(trend: HomeTrend, index: number): ManagedCard {
  return {
    ...trend,
    cardId: trend.cardId || trend.slug || `trend-${index + 1}`,
    status: "promoted",
    addedAt: trend.addedAt || new Date(0).toISOString(),
    refreshBatchId: "section-finalizer",
    refreshType: "seed",
  };
}

function managedCardToTrend(card: ManagedCard): HomeTrend {
  const {
    cardId,
    status,
    addedAt,
    refreshBatchId,
    refreshType,
    ...trend
  } = card;
  return trend;
}

export async function finalizeHubSectionSourceQuality(
  section: HomeTrendSection,
  options: HubSourceQualityOptions & HubClaimSupportOptions = {}
): Promise<HomeTrendSection> {
  const pool = await finalizeHubCardPoolSourceQuality(
    {
      sectionMeta: {
        id: section.id,
        title: section.title,
        subtitle: section.subtitle,
        variant: section.variant,
      },
      cards: section.trends.map(trendToManagedCard),
      imageQualityCache: section.imageQualityCache,
    },
    {
      ...options,
      demoteEmptyCards: options.dropEmptyTrends ?? options.demoteEmptyCards,
    }
  );
  const trends = pool.cards
    .filter(
      (card) =>
        !options.dropEmptyTrends ||
        card.sourceQualityStatus !== "needs-source-refresh"
    )
    .map(managedCardToTrend);
  return {
    ...section,
    trends,
    imageQualityCache: pool.imageQualityCache || section.imageQualityCache,
  };
}

export async function finalizeHubSectionPayloadSourceQuality<T>(
  data: T,
  options: HubSourceQualityOptions & HubClaimSupportOptions = {}
): Promise<T> {
  if (Array.isArray(data)) {
    const finalized = await Promise.all(
      data.map((item) =>
        item &&
        typeof item === "object" &&
        Array.isArray((item as { trends?: unknown }).trends)
          ? finalizeHubSectionSourceQuality(
              item as unknown as HomeTrendSection,
              options
            )
          : item
      )
    );
    return finalized as T;
  }
  if (
    data &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    Array.isArray((data as { trends?: unknown }).trends)
  ) {
    return (await finalizeHubSectionSourceQuality(
      data as unknown as HomeTrendSection,
      options
    )) as T;
  }
  return data;
}

function claimTextForTrend(trend: HomeTrend): string {
  return [
    trend.title,
    trend.description,
    trend.whyItMatters,
    trend.quote,
    ...(trend.proofSummary || []).map((proof) => proof.claim),
    ...(trend.retailerLens || []).map((lens) => `${lens.retailer} ${lens.angle}`),
  ]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .join(" ");
}

function applyUnsupportedAtomsToTrend(
  trend: HomeTrend,
  unsupportedAtoms: string[]
): HomeTrend {
  if (unsupportedAtoms.length === 0) return trend;
  const next: HomeTrend = { ...trend };
  next.description = stripUnsupportedClaimAtoms(next.description, unsupportedAtoms) || next.description;
  if (typeof next.whyItMatters === "string") {
    const stripped = stripUnsupportedClaimAtoms(next.whyItMatters, unsupportedAtoms);
    if (stripped) next.whyItMatters = stripped;
    else delete next.whyItMatters;
  }
  if (typeof next.quote === "string") {
    const stripped = stripUnsupportedClaimAtoms(next.quote, unsupportedAtoms);
    if (stripped) next.quote = stripped;
    else delete next.quote;
  }
  if (next.proofSummary?.length) {
    next.proofSummary = next.proofSummary
      .map((proof) => ({
        ...proof,
        claim: stripUnsupportedClaimAtoms(proof.claim, unsupportedAtoms),
      }))
      .filter((proof) => proof.claim.trim().length > 0);
  }
  if (next.retailerLens?.length) {
    next.retailerLens = next.retailerLens
      .map((lens) => ({
        ...lens,
        angle: stripUnsupportedClaimAtoms(lens.angle, unsupportedAtoms),
      }))
      .filter((lens) => lens.angle.trim().length > 0);
  }
  return next;
}

async function fetchHubSourceText(
  url: string,
  timeoutMs: number
): Promise<{
  reachable: boolean;
  status?: number;
  text: string;
}> {
  const { fetchSourceForAudit } = await import("@/lib/source-audit");
  const fetched = await fetchSourceForAudit(url, timeoutMs);
  return {
    reachable: fetched.reachable,
    status: fetched.status,
    text: [fetched.title, fetched.description, fetched.excerpt]
      .filter(Boolean)
      .join(" "),
  };
}

function shouldRunHubClaimSupport(options: HubClaimSupportOptions): boolean {
  if (options.enabled !== undefined) return options.enabled;
  if (process.env.NODE_ENV === "test") return false;
  if (process.env.SOURCE_QUALITY_HUB_CLAIM_GATE === "0") return false;
  return process.env.NODE_ENV === "production" || process.env.SOURCE_QUALITY_HUB_CLAIM_GATE === "1";
}

function cardEvidenceUrls(card: ManagedCard): string[] {
  return dedupeUrls([card.sourceUrl, ...(card.citationUrls || [])]);
}

export async function finalizeHubCardPoolSourceQuality(
  pool: CardPool,
  options: HubSourceQualityOptions & HubClaimSupportOptions = {}
): Promise<CardPool> {
  const sanitized = sanitizeHubCardPoolSources(pool, {
    ...options,
    dropClientExcludedTrends: options.dropClientExcludedTrends ?? true,
  });
  if (!shouldRunHubClaimSupport(options)) {
    return sanitized;
  }

  const timeoutMs = options.timeoutMs ?? 8_000;
  const fetchCache = new Map<string, Awaited<ReturnType<typeof fetchHubSourceText>>>();
  const cards: ManagedCard[] = [];

  for (const card of sanitized.cards) {
    if (card.status !== "promoted" && card.status !== "pending") {
      cards.push(card);
      continue;
    }

    const urls = cardEvidenceUrls(card);
    if (urls.length === 0) {
      cards.push(card);
      continue;
    }

    const fetchedByUrl = new Map<string, Awaited<ReturnType<typeof fetchHubSourceText>>>();
    for (const url of urls) {
      let fetched = fetchCache.get(url);
      if (!fetched) {
        try {
          fetched = await fetchHubSourceText(url, timeoutMs);
        } catch {
          fetched = { reachable: false, text: "" };
        }
        fetchCache.set(url, fetched);
      }
      fetchedByUrl.set(url, fetched);
    }

    const hardFailedUrls = new Set(
      [...fetchedByUrl.entries()]
        .filter(([, fetched]) => fetched.status === 404 || fetched.status === 410)
        .map(([url]) => url)
    );
    const readableText = [...fetchedByUrl.values()]
      .filter((fetched) => fetched.reachable && fetched.text.trim().length > 0)
      .map((fetched) => fetched.text)
      .join(" ");
    const unresolvedEvidenceUrls = urls.filter((url) => {
      if (hardFailedUrls.has(url)) return false;
      const fetched = fetchedByUrl.get(url);
      return !fetched?.reachable || fetched.text.trim().length === 0;
    });

    let nextCard: ManagedCard = {
      ...card,
      citationUrls: (card.citationUrls || []).filter(
        (url) => !hardFailedUrls.has(normalizeHubSourceUrl(url))
      ),
      alternativeImages: card.alternativeImages?.filter(
        (image) => !hardFailedUrls.has(normalizeHubSourceUrl(image.originUrl))
      ),
    };
    if (nextCard.sourceUrl && hardFailedUrls.has(normalizeHubSourceUrl(nextCard.sourceUrl))) {
      nextCard.sourceUrl = nextCard.citationUrls?.[0];
      if (nextCard.sourceUrl) {
        nextCard.source = sourceLabelFromUrl(nextCard.sourceUrl, undefined, nextCard.source);
      }
    }

    if (readableText && unresolvedEvidenceUrls.length === 0) {
      const atoms = extractSourceClaimAtoms(claimTextForTrend(nextCard)).map(
        (atom) => atom.value
      );
      const unsupportedAtoms = atoms.filter(
        (atom) => !textContainsClaimAtom(readableText, atom)
      );
      nextCard = applyUnsupportedAtomsToTrend(nextCard, unsupportedAtoms) as ManagedCard;
    }

    if (!nextCard.sourceUrl && (nextCard.citationUrls?.length || 0) === 0) {
      nextCard = {
        ...nextCard,
        status:
          options.demoteEmptyCards && (nextCard.status === "promoted" || nextCard.status === "pending")
            ? "hidden"
            : nextCard.status,
        sourceQualityStatus: "needs-source-refresh",
        sourceQualityDemotedAt: nextCard.sourceQualityDemotedAt || new Date().toISOString(),
        sourceQualityReason:
          "All visible hub-card source URLs failed final source-quality checks.",
      };
    }

    cards.push(nextCard);
  }

  return {
    ...sanitized,
    cards,
  };
}
