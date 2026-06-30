import type { EvidenceArticleRecord } from "@/lib/trend-evidence";
import {
  stripUnsupportedClaimAtoms,
  textContainsClaimAtom,
} from "@/lib/source-quality-claim-support";
import {
  resolveSourceQualityFreshnessPolicy,
  type SourceQualityFreshnessPolicyOptions,
} from "@/lib/source-quality-freshness-policy";

export type DeepDiveSourceAction = "keep" | "review" | "remove";
export type DeepDiveSourceRole =
  | "hero"
  | "key-source"
  | "metric"
  | "editorial"
  | "product-example"
  | "ingredient"
  | "social"
  | "thread"
  | "unknown";

export type DeepDiveUrlClass =
  | "article"
  | "gated-report"
  | "product"
  | "category"
  | "landing-or-event"
  | "direct-asset"
  | "invalid";

export interface DeepDiveSourcePolicy extends SourceQualityFreshnessPolicyOptions {
  keepReviewSources?: boolean;
  decisionOverrides?: Map<string, DeepDiveSourceAction>;
  claimEdits?: Map<string, DeepDiveSourceClaimEdit>;
}

export interface DeepDiveSourceClaimEdit {
  unsupportedAtoms: string[];
  replacementText?: string;
}

export interface DeepDiveFreshness {
  date?: string;
  basis:
    | "updated"
    | "published"
    | "current-context-undated"
    | "missing";
  passes: boolean;
  reason?: string;
}

export interface DeepDiveSourceDecision {
  action: DeepDiveSourceAction;
  reasons: string[];
  urlClass: DeepDiveUrlClass;
  freshness: DeepDiveFreshness;
}

export interface DeepDiveSourceAssessmentInput {
  url: string;
  role?: DeepDiveSourceRole;
  trendTitle?: string;
  trendDescription?: string;
  claimText?: string;
  article?: Partial<EvidenceArticleRecord>;
  policy?: DeepDiveSourcePolicy;
}

export interface VisibleDeepDiveSourceItem {
  path: string;
  role: DeepDiveSourceRole;
  title: string;
  claimText: string;
  urls: string[];
}

export interface ApplyDeepDiveSourceQualityResult<T> {
  data: T;
  visibleSourceCount: number;
  keptSourceCount: number;
  reviewSourceCount: number;
  removedSourceCount: number;
  removedItems: Array<{
    path: string;
    title: string;
    urls: string[];
    decisions: Array<{ url: string; decision: DeepDiveSourceDecision }>;
  }>;
  decisions: Array<{
    path: string;
    title: string;
    role: DeepDiveSourceRole;
    url: string;
    decision: DeepDiveSourceDecision;
  }>;
}

const CURRENT_CONTEXT_YEAR_RE = /\b202[5-7]\b/;
const DIRECT_ASSET_RE =
  /\.(?:jpe?g|png|gif|webp|avif|svg|pdf)(?:[?#].*)?$/i;
const FUTURE_FRESHNESS_TOLERANCE_MS = 2 * 24 * 60 * 60 * 1000;

function minFreshnessMs(policy?: DeepDiveSourcePolicy): number {
  return resolveSourceQualityFreshnessPolicy(policy).minFreshnessMs;
}

function minFreshnessDateLabel(policy?: DeepDiveSourcePolicy): string {
  return resolveSourceQualityFreshnessPolicy(policy).minFreshnessDate.slice(0, 10);
}

function maxFreshnessMs(policy?: DeepDiveSourcePolicy): number {
  return (
    Date.parse(resolveSourceQualityFreshnessPolicy(policy).nowIso) +
    FUTURE_FRESHNESS_TOLERANCE_MS
  );
}

export function normalizeDeepDiveSourceUrl(value: string): string {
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

export function sourceQualityDecisionKey(path: string, url: string): string {
  return `${path}\n${normalizeDeepDiveSourceUrl(url) || url}`;
}

function safeDate(
  value?: string,
  policy?: DeepDiveSourcePolicy
): string | undefined {
  if (!value) return undefined;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return undefined;
  const date = new Date(parsed);
  const year = date.getUTCFullYear();
  if (year < 2000 || year > 2030) return undefined;
  if (parsed > maxFreshnessMs(policy)) return undefined;
  return date.toISOString();
}

function normalizedText(value: string): string {
  return value
    .toLowerCase()
    .replace(/&[^;\s]+;/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function wordSet(value: string): Set<string> {
  return new Set(
    normalizedText(value)
      .split(" ")
      .filter((word) => word.length >= 4)
  );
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

function toIsoFromDateParts(
  day: string,
  month: string,
  year: string,
  policy?: DeepDiveSourcePolicy
): string | undefined {
  const monthNumber = monthNameToNumber(month);
  if (!monthNumber) return undefined;
  const iso = `${year}-${String(monthNumber).padStart(2, "0")}-${String(
    Number(day)
  ).padStart(2, "0")}T00:00:00.000Z`;
  return safeDate(iso, policy);
}

export function extractUpdatedFreshnessDate(
  text: string,
  policy?: DeepDiveSourcePolicy
): string | undefined {
  const candidates: string[] = [];
  const normalized = text.replace(/\s+/g, " ");
  const updateMarker =
    /(?:last\s+updated|updated|date\s+updated|modified|revised|reviewed)(?:\s+on|:)?\s+([A-Z][a-z]+)\s+(\d{1,2}),?\s+(202[5-7])|(?:last\s+updated|updated|date\s+updated|modified|revised|reviewed)(?:\s+on|:)?\s+(\d{1,2})\s+([A-Z][a-z]+)\s+(202[5-7])|(?:last\s+updated|updated|date\s+updated|modified|revised|reviewed)(?:\s+on|:)?\s+(202[5-7]-\d{1,2}-\d{1,2})/gi;
  for (const match of normalized.matchAll(updateMarker)) {
    if (match[1] && match[2] && match[3]) {
      const iso = toIsoFromDateParts(match[2], match[1], match[3], policy);
      if (iso) candidates.push(iso);
    } else if (match[4] && match[5] && match[6]) {
      const iso = toIsoFromDateParts(match[4], match[5], match[6], policy);
      if (iso) candidates.push(iso);
    } else if (match[7]) {
      const iso = safeDate(match[7], policy);
      if (iso) candidates.push(iso);
    }
  }
  return candidates.sort((a, b) => Date.parse(b) - Date.parse(a))[0];
}

// Path segments that mark a gated download / lead-magnet asset page rather than editorial.
const GATED_DOWNLOAD_PATH_FRAGMENTS = [
  "/download",
  "/downloads",
  "/ebook",
  "/e-book",
  "/whitepaper",
  "/white-paper",
  "/gated",
  "/lead-magnet",
];

// Strong call-to-action phrases marking a gated/promotional "download our report/ebook"
// page that gives no real insight (e.g. "Annual Fragrance Trends Report - Download it now").
const GATED_DOWNLOAD_CTA_PHRASES = [
  "download it now",
  "download now",
  "download our",
  "download your",
  "download the report",
  "download the full",
  "download this report",
  "free ebook",
  "free e-book",
  "free report",
  "free download",
  "free guide",
  "get the report",
  "request the report",
  "register to download",
];

function hasGatedDownloadCta(article?: Partial<EvidenceArticleRecord>): boolean {
  if (!article) return false;
  const text = [article.title, article.description].filter(Boolean).join(" ").toLowerCase();
  if (!text) return false;
  return GATED_DOWNLOAD_CTA_PHRASES.some((phrase) => text.includes(phrase));
}

export function classifyDeepDiveSourceUrl(url: string): DeepDiveUrlClass {
  const normalized = normalizeDeepDiveSourceUrl(url);
  if (!normalized) return "invalid";
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return "invalid";
  }

  const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
  const pathname = parsed.pathname.toLowerCase();

  const proxiedUrl = parsed.searchParams.get("url");
  let proxiedAsset = false;
  if (proxiedUrl) {
    try {
      proxiedAsset = DIRECT_ASSET_RE.test(new URL(proxiedUrl).pathname);
    } catch {
      proxiedAsset = DIRECT_ASSET_RE.test(proxiedUrl);
    }
  }
  if (
    DIRECT_ASSET_RE.test(pathname) ||
    proxiedAsset
  ) {
    return "direct-asset";
  }
  if (
    (host === "knowledge-sourcing.com" || host.endsWith(".knowledge-sourcing.com")) &&
    pathname.startsWith("/report/")
  ) {
    return "gated-report";
  }
  if (host === "market.us" && pathname.startsWith("/report/")) {
    return "gated-report";
  }
  if (host === "nielseniq.com" && pathname.includes("/report/")) {
    return "gated-report";
  }
  if (
    GATED_DOWNLOAD_PATH_FRAGMENTS.some((fragment) => pathname.includes(fragment))
  ) {
    return "gated-report";
  }
  if (pathname.includes("/events/") || pathname.includes("/event/")) {
    return "landing-or-event";
  }
  if (
    pathname.includes("/campaign") ||
    pathname.includes("campaign") ||
    pathname.startsWith("/campaigns/") ||
    pathname === "/adpro/directory"
  ) {
    return "landing-or-event";
  }
  if (host === "gov.uk" && pathname.startsWith("/government/collections/")) {
    return "category";
  }
  if (pathname.startsWith("/collections/") || pathname.includes("/collections/")) {
    return "category";
  }
  if (host === "aldi.co.uk" && pathname.startsWith("/c/")) {
    return "category";
  }
  if (host === "marksandspencer.com" && /\/p\/hbp\d+/i.test(pathname)) {
    return "product";
  }
  if (pathname.includes("/products/") || pathname.includes("/product/")) {
    return "product";
  }
  return "article";
}

function textForFreshness(article?: Partial<EvidenceArticleRecord>): string {
  return [article?.title, article?.description, article?.body].filter(Boolean).join(" ");
}

export function getDeepDiveSourceFreshness(
  article: Partial<EvidenceArticleRecord> | undefined,
  policy?: DeepDiveSourcePolicy
): DeepDiveFreshness {
  const minMs = minFreshnessMs(policy);
  const text = textForFreshness(article);
  const updated = extractUpdatedFreshnessDate(text, policy);
  const effective = safeDate(article?.effectiveDate, policy);
  const datedCandidates = [
    updated ? { date: updated, basis: "updated" as const } : null,
    effective ? { date: effective, basis: "published" as const } : null,
  ].filter((item): item is { date: string; basis: "updated" | "published" } =>
    Boolean(item)
  );
  if (datedCandidates.length > 0) {
    const latest = datedCandidates.sort(
      (a, b) => Date.parse(b.date) - Date.parse(a.date)
    )[0];
    if (Date.parse(latest.date) >= minMs) {
      return { date: latest.date, basis: latest.basis, passes: true };
    }
    return {
      date: latest.date,
      basis: latest.basis,
      passes: false,
      reason: `source date is before ${minFreshnessDateLabel(policy)}`,
    };
  }

  if (CURRENT_CONTEXT_YEAR_RE.test(text)) {
    return {
      basis: "current-context-undated",
      passes: false,
      reason: "source has current-year context but no reliable date",
    };
  }

  return {
    basis: "missing",
    passes: false,
    reason: "source has no reliable freshness date",
  };
}

function hasLexicalSupport(input: DeepDiveSourceAssessmentInput): boolean {
  const sourceWords = wordSet(
    `${input.article?.title || ""} ${input.article?.description || ""} ${
      input.article?.body || ""
    }`.slice(0, 4_000)
  );
  if (sourceWords.size === 0) return false;
  const claimWords = wordSet(
    `${input.trendTitle || ""} ${input.trendDescription || ""} ${
      input.claimText || ""
    }`
  );
  if (claimWords.size === 0) return true;
  const overlap = [...claimWords].filter((word) => sourceWords.has(word));
  return overlap.length >= 2;
}

export function assessDeepDiveSource(
  input: DeepDiveSourceAssessmentInput
): DeepDiveSourceDecision {
  const url = normalizeDeepDiveSourceUrl(input.url);
  const urlClass = classifyDeepDiveSourceUrl(input.url);
  const freshness = getDeepDiveSourceFreshness(input.article, input.policy);
  const role = input.role || "unknown";
  const reasons: string[] = [];

  if (!url || urlClass === "invalid") {
    return { action: "remove", reasons: ["invalid-url"], urlClass, freshness };
  }
  if (urlClass === "direct-asset") {
    return { action: "remove", reasons: ["direct-asset"], urlClass, freshness };
  }
  // Promotional "download our report / ebook" pages give no extractable insight; drop them
  // outright (the URL alone often looks like a normal article, so we check title/description).
  if (hasGatedDownloadCta(input.article)) {
    return { action: "remove", reasons: ["gated-download-promo"], urlClass, freshness };
  }
  if (urlClass === "gated-report") {
    reasons.push("gated-report-review");
  }
  if (urlClass === "landing-or-event") {
    return { action: "remove", reasons: ["landing-or-event"], urlClass, freshness };
  }
  if ((urlClass === "product" || urlClass === "category") && role !== "product-example") {
    return {
      action: "remove",
      reasons: [`${urlClass}-used-as-${role}`],
      urlClass,
      freshness,
    };
  }

  if (!freshness.passes) {
    if (freshness.basis === "current-context-undated" || freshness.basis === "missing") {
      reasons.push("needs-date-review");
    } else {
      return {
        action: "remove",
        reasons: ["stale-source"],
        urlClass,
        freshness,
      };
    }
  }

  if (input.article && !hasLexicalSupport(input)) {
    reasons.push("needs-relevance-review");
  }

  if (reasons.length > 0) {
    return { action: "review", reasons, urlClass, freshness };
  }
  return { action: "keep", reasons: [], urlClass, freshness };
}

export function filterEvidenceArticlesForDeepDive(options: {
  articles: EvidenceArticleRecord[];
  trendTitle: string;
  trendDescription?: string;
  policy?: DeepDiveSourcePolicy;
}): {
  keptArticles: EvidenceArticleRecord[];
  decisions: Array<{ article: EvidenceArticleRecord; decision: DeepDiveSourceDecision }>;
} {
  const decisions = options.articles.map((article) => ({
    article,
    decision: assessDeepDiveSource({
      url: article.articleUrl,
      role: "key-source",
      trendTitle: options.trendTitle,
      trendDescription: options.trendDescription,
      claimText: article.title,
      article,
      policy: options.policy,
    }),
  }));
  return {
    keptArticles: decisions
      .filter((item) => item.decision.action === "keep")
      .map((item) => item.article),
    decisions,
  };
}

function addVisibleItem(
  items: VisibleDeepDiveSourceItem[],
  path: string,
  role: DeepDiveSourceRole,
  title: unknown,
  claimText: unknown,
  urls: unknown
): void {
  const normalizedUrls = Array.isArray(urls)
    ? urls.map((url) => (typeof url === "string" ? normalizeDeepDiveSourceUrl(url) : ""))
    : typeof urls === "string"
      ? [normalizeDeepDiveSourceUrl(urls)]
      : [];
  const filtered = [...new Set(normalizedUrls.filter(Boolean))];
  if (filtered.length === 0) return;
  items.push({
    path,
    role,
    title: typeof title === "string" ? title : path,
    claimText: typeof claimText === "string" ? claimText : typeof title === "string" ? title : "",
    urls: filtered,
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function getDeepDivePayloadData<T = unknown>(payload: T): T {
  if (
    isRecord(payload) &&
    isRecord(payload.data) &&
    (typeof payload.generatedAt === "string" ||
      typeof payload.promptHash === "string" ||
      typeof payload.data.title === "string" ||
      typeof payload.data.slug === "string")
  ) {
    return payload.data as T;
  }
  return payload;
}

export function extractVisibleDeepDiveSourceItems(payload: unknown): VisibleDeepDiveSourceItem[] {
  const data = getDeepDivePayloadData(payload);
  const d = isRecord(data) ? data : {};
  const items: VisibleDeepDiveSourceItem[] = [];

  addVisibleItem(items, "heroCitationUrls", "hero", d.title, d.heroDescription || d.heroSubtitle, d.heroCitationUrls);

  for (const sectionKey of [
    "keyProofPoints",
    "industryIntelligence",
    "academicReports",
    "pressNews",
  ]) {
    const section = d[sectionKey];
    if (!isRecord(section) || !Array.isArray(section.items)) continue;
    section.items.forEach((item, index) => {
      if (!isRecord(item)) return;
      addVisibleItem(
        items,
        `${sectionKey}.items[${index}]`,
        sectionKey === "pressNews" ? "editorial" : "key-source",
        item.title || item.sourceLabel,
        item.summary || item.title,
        item.citationUrls
      );
    });
  }

  const productImpacts = d.productImpacts;
  if (isRecord(productImpacts) && Array.isArray(productImpacts.items)) {
    productImpacts.items.forEach((item, index) => {
      if (!isRecord(item)) return;
      addVisibleItem(
        items,
        `productImpacts.items[${index}]`,
        "product-example",
        item.title || item.sourceLabel,
        item.summary || item.title,
        item.citationUrls
      );
    });
  }

  const ingredientTrends = d.ingredientTrends;
  if (isRecord(ingredientTrends) && Array.isArray(ingredientTrends.items)) {
    ingredientTrends.items.forEach((item, index) => {
      if (!isRecord(item)) return;
      addVisibleItem(
        items,
        `ingredientTrends.items[${index}]`,
        "ingredient",
        item.ingredient || item.sourceLabel,
        item.summary || item.ingredient,
        item.citationUrls
      );
    });
  }

  const marketDynamics = d.marketDynamics;
  if (isRecord(marketDynamics) && Array.isArray(marketDynamics.metrics)) {
    marketDynamics.metrics.forEach((metric, index) => {
      if (!isRecord(metric)) return;
      addVisibleItem(
        items,
        `marketDynamics.metrics[${index}]`,
        "metric",
        `${metric.label || "Metric"} ${metric.value || ""}`.trim(),
        metric.description || metric.label,
        metric.citationUrls
      );
    });
  }

  const homeArraySections: Array<[string, string, DeepDiveSourceRole, string, string]> = [
    ["designSignals", "signals", "key-source", "title", "description"],
    ["lifestyle", "items", "editorial", "title", "quote"],
    ["retailerObservations", "items", "product-example", "retailer", "observation"],
    ["socialGallery", "images", "social", "platform", "platform"],
  ];
  for (const [sectionKey, arrayKey, role, titleKey, claimKey] of homeArraySections) {
    const section = d[sectionKey];
    if (!isRecord(section) || !Array.isArray(section[arrayKey])) continue;
    section[arrayKey].forEach((item, index) => {
      if (!isRecord(item)) return;
      addVisibleItem(
        items,
        `${sectionKey}.${arrayKey}[${index}]`,
        role,
        item[titleKey],
        item[claimKey],
        item.citationUrls
      );
    });
  }

  const newsMedia = d.newsMedia;
  if (isRecord(newsMedia) && Array.isArray(newsMedia.items)) {
    newsMedia.items.forEach((item, index) => {
      if (!isRecord(item)) return;
      addVisibleItem(
        items,
        `newsMedia.items[${index}]`,
        "editorial",
        item.source || item.linkText,
        item.quote || item.calloutDescription || item.source,
        item.articleUrl || item.citationUrls
      );
    });
  }

  const socialPulse = d.socialPulse;
  if (isRecord(socialPulse)) {
    const instagram = socialPulse.instagram;
    if (isRecord(instagram) && Array.isArray(instagram.images)) {
      instagram.images.forEach((image, index) => {
        if (!isRecord(image)) return;
        addVisibleItem(
          items,
          `socialPulse.instagram.images[${index}]`,
          "social",
          image.alt,
          instagram.caption,
          image.citationUrls
        );
      });
    }
    const tiktok = socialPulse.tiktok;
    if (isRecord(tiktok)) {
      addVisibleItem(
        items,
        "socialPulse.tiktok",
        "social",
        tiktok.username,
        tiktok.stats,
        tiktok.citationUrls
      );
    }
    const reddit = socialPulse.reddit;
    if (isRecord(reddit) && Array.isArray(reddit.threads)) {
      reddit.threads.forEach((thread, index) => {
        if (!isRecord(thread)) return;
        addVisibleItem(
          items,
          `socialPulse.reddit.threads[${index}]`,
          "thread",
          thread.title,
          thread.title,
          thread.threadUrl
        );
      });
    }
  }

  return items;
}

function sourceTextForItem(item: Record<string, unknown>): string {
  return [
    item.title,
    item.summary,
    item.description,
    item.quote,
    item.observation,
    item.retailer,
    item.platform,
    item.alt,
    item.username,
    item.stats,
    item.sourceLabel,
    item.source,
    item.label,
    item.value,
  ]
    .filter((value): value is string => typeof value === "string")
    .join(" ");
}

function filterUrlList(options: {
  urls: string[];
  role: DeepDiveSourceRole;
  path: string;
  title: string;
  claimText: string;
  trendTitle?: string;
  trendDescription?: string;
  articlesByUrl?: Map<string, Partial<EvidenceArticleRecord>>;
  policy?: DeepDiveSourcePolicy;
  decisions: ApplyDeepDiveSourceQualityResult<unknown>["decisions"];
}): { keptUrls: string[]; decisions: Array<{ url: string; decision: DeepDiveSourceDecision }> } {
  const keepReviews = options.policy?.keepReviewSources ?? false;
  const decisions = options.urls.map((url) => {
    const normalized = normalizeDeepDiveSourceUrl(url);
    const article = options.articlesByUrl?.get(normalized);
    const decision = assessDeepDiveSource({
      url: normalized || url,
      role: options.role,
      trendTitle: options.trendTitle,
      trendDescription: options.trendDescription,
      claimText: options.claimText,
      article,
      policy: options.policy,
    });
    const override = options.policy?.decisionOverrides?.get(
      sourceQualityDecisionKey(options.path, normalized || url)
    );
    const finalDecision = override
      ? {
          ...decision,
          action: override,
          reasons:
            override === decision.action
              ? decision.reasons
              : [`llm-${override}`, ...decision.reasons],
        }
      : decision;
    options.decisions.push({
      path: options.path,
      title: options.title,
      role: options.role,
      url: normalized || url,
      decision: finalDecision,
    });
    return { url: normalized || url, decision: finalDecision };
  });
  return {
    keptUrls: decisions
      .filter((item) => item.decision.action === "keep" || (keepReviews && item.decision.action === "review"))
      .map((item) => item.url),
    decisions,
  };
}

function claimEditForPath(
  policy: DeepDiveSourcePolicy | undefined,
  path: string
): DeepDiveSourceClaimEdit | undefined {
  const edit = policy?.claimEdits?.get(path);
  if (!edit || edit.unsupportedAtoms.length === 0) return undefined;
  return edit;
}

function applyClaimEditToField(
  item: Record<string, unknown>,
  key: string,
  edit: DeepDiveSourceClaimEdit,
  preferReplacement: boolean
): boolean {
  const current = typeof item[key] === "string" ? item[key] : "";
  if (!current) return false;
  const next = preferReplacement && edit.replacementText?.trim()
    ? edit.replacementText.trim()
    : stripUnsupportedClaimAtoms(current, edit.unsupportedAtoms);
  item[key] = next;
  return next.trim().length > 0;
}

function applyClaimEditToItem(
  item: Record<string, unknown>,
  edit: DeepDiveSourceClaimEdit
): boolean {
  const targetKeys = [
    "summary",
    "description",
    "quote",
    "observation",
    "calloutDescription",
    "stats",
  ];
  let edited = false;
  for (const key of targetKeys) {
    const value = typeof item[key] === "string" ? item[key] : "";
    if (!value || !edit.unsupportedAtoms.some((atom) => textContainsClaimAtom(value, atom))) {
      continue;
    }
    const stillHasText = applyClaimEditToField(item, key, edit, !edited);
    edited = true;
    if (!stillHasText) return false;
  }
  return true;
}

function metricValueHasUnsupportedAtom(
  metric: Record<string, unknown>,
  edit: DeepDiveSourceClaimEdit
): boolean {
  const metricIdentity = [metric.value, metric.label]
    .filter((value): value is string => typeof value === "string")
    .join(" ");
  return edit.unsupportedAtoms.some((atom) =>
    textContainsClaimAtom(metricIdentity, atom)
  );
}

function pruneCardItems(options: {
  section: unknown;
  sectionPath: string;
  role: DeepDiveSourceRole;
  trendTitle?: string;
  trendDescription?: string;
  articlesByUrl?: Map<string, Partial<EvidenceArticleRecord>>;
  policy?: DeepDiveSourcePolicy;
  decisions: ApplyDeepDiveSourceQualityResult<unknown>["decisions"];
  removedItems: ApplyDeepDiveSourceQualityResult<unknown>["removedItems"];
}): void {
  if (!isRecord(options.section) || !Array.isArray(options.section.items)) return;
  options.section.items = options.section.items.filter((item, index) => {
    if (!isRecord(item)) return true;
    const urls = Array.isArray(item.citationUrls)
      ? item.citationUrls.filter((url): url is string => typeof url === "string")
      : [];
    const title = String(item.title || item.ingredient || item.sourceLabel || `${options.sectionPath}[${index}]`);
    if (urls.length === 0) {
      options.removedItems.push({
        path: `${options.sectionPath}.items[${index}]`,
        title,
        urls,
        decisions: [],
      });
      return false;
    }
    const filtered = filterUrlList({
      urls,
      role: options.role,
      path: `${options.sectionPath}.items[${index}]`,
      title,
      claimText: sourceTextForItem(item),
      trendTitle: options.trendTitle,
      trendDescription: options.trendDescription,
      articlesByUrl: options.articlesByUrl,
      policy: options.policy,
      decisions: options.decisions,
    });
    item.citationUrls = filtered.keptUrls;
    const edit = claimEditForPath(options.policy, `${options.sectionPath}.items[${index}]`);
    if (filtered.keptUrls.length > 0 && edit && !applyClaimEditToItem(item, edit)) {
      options.removedItems.push({
        path: `${options.sectionPath}.items[${index}]`,
        title,
        urls,
        decisions: filtered.decisions,
      });
      return false;
    }
    if (filtered.keptUrls.length > 0) return true;
    options.removedItems.push({
      path: `${options.sectionPath}.items[${index}]`,
      title,
      urls,
      decisions: filtered.decisions,
    });
    return false;
  });
}

function titleForItem(item: Record<string, unknown>, fallback: string): string {
  for (const value of [
    item.title,
    item.ingredient,
    item.sourceLabel,
    item.retailer,
    item.platform,
    item.source,
    item.linkText,
    item.username,
    item.alt,
  ]) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return fallback;
}

function citationUrlsForItem(item: Record<string, unknown>): string[] {
  return Array.isArray(item.citationUrls)
    ? item.citationUrls.filter((url): url is string => typeof url === "string")
    : [];
}

function pruneCitationUrlArrayItems(options: {
  section: unknown;
  arrayKey: string;
  itemPathPrefix: string;
  role: DeepDiveSourceRole;
  trendTitle?: string;
  trendDescription?: string;
  articlesByUrl?: Map<string, Partial<EvidenceArticleRecord>>;
  policy?: DeepDiveSourcePolicy;
  decisions: ApplyDeepDiveSourceQualityResult<unknown>["decisions"];
  removedItems: ApplyDeepDiveSourceQualityResult<unknown>["removedItems"];
}): void {
  if (!isRecord(options.section)) return;
  const items = options.section[options.arrayKey];
  if (!Array.isArray(items)) return;
  options.section[options.arrayKey] = items.filter((item: unknown, index: number) => {
    if (!isRecord(item)) return true;
    const urls = citationUrlsForItem(item);
    const path = `${options.itemPathPrefix}[${index}]`;
    const title = titleForItem(item, path);
    if (urls.length === 0) {
      options.removedItems.push({
        path,
        title,
        urls,
        decisions: [],
      });
      return false;
    }
    const filtered = filterUrlList({
      urls,
      role: options.role,
      path,
      title,
      claimText: sourceTextForItem(item),
      trendTitle: options.trendTitle,
      trendDescription: options.trendDescription,
      articlesByUrl: options.articlesByUrl,
      policy: options.policy,
      decisions: options.decisions,
    });
    item.citationUrls = filtered.keptUrls;
    const edit = claimEditForPath(options.policy, path);
    if (filtered.keptUrls.length > 0 && edit && !applyClaimEditToItem(item, edit)) {
      options.removedItems.push({
        path,
        title,
        urls,
        decisions: filtered.decisions,
      });
      return false;
    }
    if (filtered.keptUrls.length > 0) return true;
    options.removedItems.push({
      path,
      title,
      urls,
      decisions: filtered.decisions,
    });
    return false;
  });
}

function pruneNewsMediaItems(options: {
  section: unknown;
  trendTitle?: string;
  trendDescription?: string;
  articlesByUrl?: Map<string, Partial<EvidenceArticleRecord>>;
  policy?: DeepDiveSourcePolicy;
  decisions: ApplyDeepDiveSourceQualityResult<unknown>["decisions"];
  removedItems: ApplyDeepDiveSourceQualityResult<unknown>["removedItems"];
}): void {
  if (!isRecord(options.section) || !Array.isArray(options.section.items)) return;
  options.section.items = options.section.items.filter((item, index) => {
    if (!isRecord(item)) return true;
    const usesArticleUrl = typeof item.articleUrl === "string";
    const urls = usesArticleUrl
      ? [item.articleUrl as string]
      : citationUrlsForItem(item);
    const path = `newsMedia.items[${index}]`;
    const title = titleForItem(item, path);
    if (urls.length === 0) {
      options.removedItems.push({
        path,
        title,
        urls,
        decisions: [],
      });
      return false;
    }
    const filtered = filterUrlList({
      urls,
      role: "editorial",
      path,
      title,
      claimText: sourceTextForItem(item),
      trendTitle: options.trendTitle,
      trendDescription: options.trendDescription,
      articlesByUrl: options.articlesByUrl,
      policy: options.policy,
      decisions: options.decisions,
    });
    if (usesArticleUrl) {
      item.articleUrl = filtered.keptUrls[0] || "";
    } else {
      item.citationUrls = filtered.keptUrls;
    }
    const edit = claimEditForPath(options.policy, path);
    if (filtered.keptUrls.length > 0 && edit && !applyClaimEditToItem(item, edit)) {
      options.removedItems.push({
        path,
        title,
        urls,
        decisions: filtered.decisions,
      });
      return false;
    }
    if (filtered.keptUrls.length > 0) return true;
    options.removedItems.push({
      path,
      title,
      urls,
      decisions: filtered.decisions,
    });
    return false;
  });
}

function pruneThreadUrlArrayItems(options: {
  section: unknown;
  arrayKey: string;
  itemPathPrefix: string;
  trendTitle?: string;
  trendDescription?: string;
  articlesByUrl?: Map<string, Partial<EvidenceArticleRecord>>;
  policy?: DeepDiveSourcePolicy;
  decisions: ApplyDeepDiveSourceQualityResult<unknown>["decisions"];
  removedItems: ApplyDeepDiveSourceQualityResult<unknown>["removedItems"];
}): void {
  if (!isRecord(options.section)) return;
  const items = options.section[options.arrayKey];
  if (!Array.isArray(items)) return;
  options.section[options.arrayKey] = items.filter((item: unknown, index: number) => {
    if (!isRecord(item) || typeof item.threadUrl !== "string") return true;
    const path = `${options.itemPathPrefix}[${index}]`;
    const title = titleForItem(item, path);
    const urls = [item.threadUrl];
    const filtered = filterUrlList({
      urls,
      role: "thread",
      path,
      title,
      claimText: sourceTextForItem(item),
      trendTitle: options.trendTitle,
      trendDescription: options.trendDescription,
      articlesByUrl: options.articlesByUrl,
      policy: options.policy,
      decisions: options.decisions,
    });
    item.threadUrl = filtered.keptUrls[0] || "";
    const edit = claimEditForPath(options.policy, path);
    if (filtered.keptUrls.length > 0 && edit && !applyClaimEditToItem(item, edit)) {
      options.removedItems.push({
        path,
        title,
        urls,
        decisions: filtered.decisions,
      });
      return false;
    }
    if (filtered.keptUrls.length > 0) return true;
    options.removedItems.push({
      path,
      title,
      urls,
      decisions: filtered.decisions,
    });
    return false;
  });
}

function pruneSingleCitationObject(options: {
  item: unknown;
  path: string;
  role: DeepDiveSourceRole;
  trendTitle?: string;
  trendDescription?: string;
  articlesByUrl?: Map<string, Partial<EvidenceArticleRecord>>;
  policy?: DeepDiveSourcePolicy;
  decisions: ApplyDeepDiveSourceQualityResult<unknown>["decisions"];
  removedItems: ApplyDeepDiveSourceQualityResult<unknown>["removedItems"];
}): boolean {
  if (!isRecord(options.item)) return true;
  const urls = citationUrlsForItem(options.item);
  const title = titleForItem(options.item, options.path);
  if (urls.length === 0) {
    options.removedItems.push({
      path: options.path,
      title,
      urls,
      decisions: [],
    });
    return false;
  }
  const filtered = filterUrlList({
    urls,
    role: options.role,
    path: options.path,
    title,
    claimText: sourceTextForItem(options.item),
    trendTitle: options.trendTitle,
    trendDescription: options.trendDescription,
    articlesByUrl: options.articlesByUrl,
    policy: options.policy,
    decisions: options.decisions,
  });
  options.item.citationUrls = filtered.keptUrls;
  const edit = claimEditForPath(options.policy, options.path);
  if (filtered.keptUrls.length > 0 && edit && !applyClaimEditToItem(options.item, edit)) {
    options.removedItems.push({
      path: options.path,
      title,
      urls,
      decisions: filtered.decisions,
    });
    return false;
  }
  if (filtered.keptUrls.length > 0) return true;
  options.removedItems.push({
    path: options.path,
    title,
    urls,
    decisions: filtered.decisions,
  });
  return false;
}

export function applyDeepDiveSourceQuality<T>(
  payload: T,
  options: {
    trendTitle?: string;
    trendDescription?: string;
    articlesByUrl?: Map<string, Partial<EvidenceArticleRecord>>;
    policy?: DeepDiveSourcePolicy;
  } = {}
): ApplyDeepDiveSourceQualityResult<T> {
  const next = JSON.parse(JSON.stringify(payload)) as T;
  const data = getDeepDivePayloadData(next) as Record<string, unknown>;
  const decisions: ApplyDeepDiveSourceQualityResult<unknown>["decisions"] = [];
  const removedItems: ApplyDeepDiveSourceQualityResult<unknown>["removedItems"] = [];
  const trendTitle = options.trendTitle || (typeof data.title === "string" ? data.title : undefined);
  const trendDescription =
    options.trendDescription ||
    (typeof data.heroDescription === "string"
      ? data.heroDescription
      : typeof data.heroSubtitle === "string"
        ? data.heroSubtitle
        : undefined);

  if (Array.isArray(data.heroCitationUrls)) {
    const filtered = filterUrlList({
      urls: data.heroCitationUrls.filter((url): url is string => typeof url === "string"),
      role: "hero",
      path: "heroCitationUrls",
      title: trendTitle || "Hero",
      claimText: trendDescription || trendTitle || "",
      trendTitle,
      trendDescription,
      articlesByUrl: options.articlesByUrl,
      policy: options.policy,
      decisions,
    });
    data.heroCitationUrls = filtered.keptUrls;
    const edit = claimEditForPath(options.policy, "heroCitationUrls");
    if (filtered.keptUrls.length > 0 && edit) {
      const heroKey = typeof data.heroDescription === "string"
        ? "heroDescription"
        : typeof data.heroSubtitle === "string"
          ? "heroSubtitle"
          : "";
      if (heroKey) {
        const next = edit.replacementText?.trim()
          ? edit.replacementText.trim()
          : stripUnsupportedClaimAtoms(String(data[heroKey]), edit.unsupportedAtoms);
        if (next) data[heroKey] = next;
      }
    }
  }

  for (const [sectionKey, role] of [
    ["keyProofPoints", "key-source"],
    ["industryIntelligence", "key-source"],
    ["academicReports", "key-source"],
    ["pressNews", "editorial"],
    ["productImpacts", "product-example"],
    ["ingredientTrends", "ingredient"],
  ] as const) {
    pruneCardItems({
      section: data[sectionKey],
      sectionPath: sectionKey,
      role,
      trendTitle,
      trendDescription,
      articlesByUrl: options.articlesByUrl,
      policy: options.policy,
      decisions,
      removedItems,
    });
  }

  const marketDynamics = data.marketDynamics;
  if (isRecord(marketDynamics) && Array.isArray(marketDynamics.metrics)) {
    marketDynamics.metrics = marketDynamics.metrics.filter((metric, index) => {
      if (!isRecord(metric)) return true;
      const urls = Array.isArray(metric.citationUrls)
        ? metric.citationUrls.filter((url): url is string => typeof url === "string")
        : [];
      const title = `${metric.label || "Metric"} ${metric.value || ""}`.trim();
      if (urls.length === 0) {
        removedItems.push({
          path: `marketDynamics.metrics[${index}]`,
          title,
          urls,
          decisions: [],
        });
        return false;
      }
      const filtered = filterUrlList({
        urls,
        role: "metric",
        path: `marketDynamics.metrics[${index}]`,
        title,
        claimText: sourceTextForItem(metric),
        trendTitle,
        trendDescription,
        articlesByUrl: options.articlesByUrl,
        policy: options.policy,
        decisions,
      });
      metric.citationUrls = filtered.keptUrls;
      const edit = claimEditForPath(options.policy, `marketDynamics.metrics[${index}]`);
      if (filtered.keptUrls.length > 0 && edit) {
        if (metricValueHasUnsupportedAtom(metric, edit)) {
          removedItems.push({
            path: `marketDynamics.metrics[${index}]`,
            title,
            urls,
            decisions: filtered.decisions,
          });
          return false;
        }
        if (!applyClaimEditToItem(metric, edit)) {
          removedItems.push({
            path: `marketDynamics.metrics[${index}]`,
            title,
            urls,
            decisions: filtered.decisions,
          });
          return false;
        }
      }
      if (filtered.keptUrls.length > 0) return true;
      removedItems.push({
        path: `marketDynamics.metrics[${index}]`,
        title,
        urls,
        decisions: filtered.decisions,
      });
      return false;
    });
  }

  for (const [sectionKey, arrayKey, role] of [
    ["designSignals", "signals", "key-source"],
    ["lifestyle", "items", "editorial"],
    ["retailerObservations", "items", "product-example"],
    ["socialGallery", "images", "social"],
  ] as const) {
    pruneCitationUrlArrayItems({
      section: data[sectionKey],
      arrayKey,
      itemPathPrefix: `${sectionKey}.${arrayKey}`,
      role,
      trendTitle,
      trendDescription,
      articlesByUrl: options.articlesByUrl,
      policy: options.policy,
      decisions,
      removedItems,
    });
  }

  pruneNewsMediaItems({
    section: data.newsMedia,
    trendTitle,
    trendDescription,
    articlesByUrl: options.articlesByUrl,
    policy: options.policy,
    decisions,
    removedItems,
  });

  const socialPulse = data.socialPulse;
  if (isRecord(socialPulse)) {
    const instagram = socialPulse.instagram;
    if (isRecord(instagram)) {
      pruneCitationUrlArrayItems({
        section: instagram,
        arrayKey: "images",
        itemPathPrefix: "socialPulse.instagram.images",
        role: "social",
        trendTitle,
        trendDescription,
        articlesByUrl: options.articlesByUrl,
        policy: options.policy,
        decisions,
        removedItems,
      });
    }
    if (
      isRecord(socialPulse.tiktok) &&
      !pruneSingleCitationObject({
        item: socialPulse.tiktok,
        path: "socialPulse.tiktok",
        role: "social",
        trendTitle,
        trendDescription,
        articlesByUrl: options.articlesByUrl,
        policy: options.policy,
        decisions,
        removedItems,
      })
    ) {
      delete socialPulse.tiktok;
    }
    const reddit = socialPulse.reddit;
    if (isRecord(reddit)) {
      pruneThreadUrlArrayItems({
        section: reddit,
        arrayKey: "threads",
        itemPathPrefix: "socialPulse.reddit.threads",
        trendTitle,
        trendDescription,
        articlesByUrl: options.articlesByUrl,
        policy: options.policy,
        decisions,
        removedItems,
      });
    }
  }

  const visibleSourceCount = extractVisibleDeepDiveSourceItems(next).reduce(
    (sum, item) => sum + item.urls.length,
    0
  );
  return {
    data: next,
    visibleSourceCount,
    keptSourceCount: decisions.filter((item) => item.decision.action === "keep").length,
    reviewSourceCount: decisions.filter((item) => item.decision.action === "review").length,
    removedSourceCount: decisions.filter((item) => item.decision.action === "remove").length,
    removedItems,
    decisions,
  };
}
