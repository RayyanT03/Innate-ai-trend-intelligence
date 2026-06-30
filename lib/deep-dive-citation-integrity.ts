import {
  classifyDeepDiveSourceUrl,
  getDeepDivePayloadData,
  normalizeDeepDiveSourceUrl,
  type DeepDiveSourceRole,
} from "@/lib/deep-dive-source-quality";

export interface DeepDiveCitationIntegrityEntry {
  path: string;
  role: DeepDiveSourceRole;
  title: string;
  sourceLabel?: string;
  urls: string[];
  originUrls: string[];
}

export interface DeepDiveCitationIntegrityRecovered {
  path: string;
  title: string;
  sourceLabel?: string;
  urls: string[];
  recoveredFrom: "alternativeImages.originUrl" | "heroAlternativeImages.originUrl";
}

export interface DeepDiveCitationIntegrityViolation {
  path: string;
  title: string;
  sourceLabel?: string;
  role: DeepDiveSourceRole;
  reason: "missing-visible-citation-url";
}

export interface DeepDiveCitationIntegrityResult<T> {
  data: T;
  recovered: DeepDiveCitationIntegrityRecovered[];
  violations: DeepDiveCitationIntegrityViolation[];
}

interface MutableCitationEntry extends DeepDiveCitationIntegrityEntry {
  setUrls?: (urls: string[]) => void;
  recoveredFrom: DeepDiveCitationIntegrityRecovered["recoveredFrom"];
}

interface CitationIntegrityOptions {
  includeHero?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeUrlList(values: unknown[]): string[] {
  return [
    ...new Set(
      values
        .map((value) =>
          typeof value === "string" ? normalizeDeepDiveSourceUrl(value) : ""
        )
        .filter(Boolean)
    ),
  ];
}

function citationUrlsFromValue(value: unknown): string[] {
  if (Array.isArray(value)) return normalizeUrlList(value);
  if (typeof value === "string") return normalizeUrlList([value]);
  return [];
}

function recoverableOriginUrls(item: Record<string, unknown>): string[] {
  const origins = Array.isArray(item.alternativeImages)
    ? item.alternativeImages
        .filter(isRecord)
        .map((image) => image.originUrl)
    : [];
  return normalizeUrlList(origins).filter((url) => {
    const urlClass = classifyDeepDiveSourceUrl(url);
    return urlClass !== "invalid" && urlClass !== "direct-asset";
  });
}

function titleForItem(item: Record<string, unknown>, fallback: string): string {
  for (const value of [
    item.title,
    item.headline,
    item.ingredient,
    item.label,
    item.sourceLabel,
    item.source,
    item.publication,
    item.retailer,
    item.platform,
    item.username,
    item.alt,
    item.linkText,
  ]) {
    const text = stringValue(value);
    if (text) return text;
  }
  return fallback;
}

function sourceLabelForItem(item: Record<string, unknown>): string | undefined {
  for (const value of [
    item.sourceLabel,
    item.source,
    item.publication,
    item.retailer,
    item.platform,
    item.username,
  ]) {
    const text = stringValue(value);
    if (text) return text;
  }
  return undefined;
}

function addCitationArrayEntry(
  entries: MutableCitationEntry[],
  item: unknown,
  path: string,
  role: DeepDiveSourceRole
): void {
  if (!isRecord(item)) return;
  const urls = citationUrlsFromValue(item.citationUrls);
  entries.push({
    path,
    role,
    title: titleForItem(item, path),
    sourceLabel: sourceLabelForItem(item),
    urls,
    originUrls: recoverableOriginUrls(item),
    recoveredFrom: "alternativeImages.originUrl",
    setUrls: (nextUrls) => {
      item.citationUrls = nextUrls;
    },
  });
}

function addSingleUrlEntry(
  entries: MutableCitationEntry[],
  item: unknown,
  path: string,
  role: DeepDiveSourceRole,
  key: "articleUrl" | "threadUrl"
): void {
  if (!isRecord(item)) return;
  entries.push({
    path,
    role,
    title: titleForItem(item, path),
    sourceLabel: sourceLabelForItem(item),
    urls: citationUrlsFromValue(item[key]),
    originUrls: recoverableOriginUrls(item),
    recoveredFrom: "alternativeImages.originUrl",
    setUrls: (nextUrls) => {
      if (nextUrls[0]) item[key] = nextUrls[0];
    },
  });
}

function addArraySectionEntries(
  entries: MutableCitationEntry[],
  section: unknown,
  arrayKey: string,
  pathPrefix: string,
  role: DeepDiveSourceRole
): void {
  if (!isRecord(section) || !Array.isArray(section[arrayKey])) return;
  section[arrayKey].forEach((item, index) => {
    addCitationArrayEntry(entries, item, `${pathPrefix}[${index}]`, role);
  });
}

function collectMutableEntries(
  payload: unknown,
  options: CitationIntegrityOptions = {}
): MutableCitationEntry[] {
  const data = getDeepDivePayloadData(payload);
  const d = isRecord(data) ? data : {};
  const entries: MutableCitationEntry[] = [];

  if (options.includeHero) {
    const heroOriginUrls = Array.isArray(d.heroAlternativeImages)
      ? normalizeUrlList(
          d.heroAlternativeImages
            .filter(isRecord)
            .map((image) => image.originUrl)
        ).filter((url) => {
          const urlClass = classifyDeepDiveSourceUrl(url);
          return urlClass !== "invalid" && urlClass !== "direct-asset";
        })
      : [];
    entries.push({
      path: "heroCitationUrls",
      role: "hero",
      title: stringValue(d.title) || "Hero",
      sourceLabel: stringValue(d.trendLabel) || undefined,
      urls: citationUrlsFromValue(d.heroCitationUrls),
      originUrls: heroOriginUrls,
      recoveredFrom: "heroAlternativeImages.originUrl",
      setUrls: (urls) => {
        d.heroCitationUrls = urls;
      },
    });
  }

  for (const [sectionKey, role] of [
    ["keyProofPoints", "key-source"],
    ["industryIntelligence", "key-source"],
    ["academicReports", "key-source"],
    ["pressNews", "editorial"],
    ["productImpacts", "product-example"],
  ] as const) {
    addArraySectionEntries(
      entries,
      d[sectionKey],
      "items",
      `${sectionKey}.items`,
      role
    );
  }

  addArraySectionEntries(
    entries,
    d.ingredientTrends,
    "items",
    "ingredientTrends.items",
    "ingredient"
  );

  if (isRecord(d.marketDynamics) && Array.isArray(d.marketDynamics.metrics)) {
    d.marketDynamics.metrics.forEach((metric, index) => {
      addCitationArrayEntry(
        entries,
        metric,
        `marketDynamics.metrics[${index}]`,
        "metric"
      );
    });
  }

  for (const [sectionKey, arrayKey, role] of [
    ["designSignals", "signals", "key-source"],
    ["lifestyle", "items", "editorial"],
    ["retailerObservations", "items", "product-example"],
    ["socialGallery", "images", "social"],
  ] as const) {
    addArraySectionEntries(
      entries,
      d[sectionKey],
      arrayKey,
      `${sectionKey}.${arrayKey}`,
      role
    );
  }

  if (isRecord(d.newsMedia) && Array.isArray(d.newsMedia.items)) {
    d.newsMedia.items.forEach((item, index) => {
      addSingleUrlEntry(
        entries,
        item,
        `newsMedia.items[${index}]`,
        "editorial",
        "articleUrl"
      );
    });
  }

  if (isRecord(d.stats)) {
    addArraySectionEntries(entries, d.stats, "items", "stats.items", "metric");
  }
  if (isRecord(d.intelligence)) {
    addArraySectionEntries(
      entries,
      d.intelligence,
      "reports",
      "intelligence.reports",
      "key-source"
    );
  }
  if (isRecord(d.pressPulse) && Array.isArray(d.pressPulse.items)) {
    d.pressPulse.items.forEach((item, index) => {
      if (!isRecord(item)) return;
      const urls = citationUrlsFromValue(item.citationUrls);
      if (urls.length > 0 || typeof item.articleUrl !== "string") {
        addCitationArrayEntry(
          entries,
          item,
          `pressPulse.items[${index}]`,
          "editorial"
        );
      } else {
        addSingleUrlEntry(
          entries,
          item,
          `pressPulse.items[${index}]`,
          "editorial",
          "articleUrl"
        );
      }
    });
  }
  if (isRecord(d.socialPulse)) {
    const instagram = d.socialPulse.instagram;
    if (isRecord(instagram)) {
      addArraySectionEntries(
        entries,
        instagram,
        "images",
        "socialPulse.instagram.images",
        "social"
      );
    }
    if (isRecord(d.socialPulse.tiktok)) {
      addCitationArrayEntry(
        entries,
        d.socialPulse.tiktok,
        "socialPulse.tiktok",
        "social"
      );
    }
    const reddit = d.socialPulse.reddit;
    if (isRecord(reddit) && Array.isArray(reddit.threads)) {
      reddit.threads.forEach((thread, index) => {
        addSingleUrlEntry(
          entries,
          thread,
          `socialPulse.reddit.threads[${index}]`,
          "thread",
          "threadUrl"
        );
      });
    }
  }
  if (isRecord(d.retailAudit)) {
    addArraySectionEntries(
      entries,
      d.retailAudit,
      "cards",
      "retailAudit.cards",
      "product-example"
    );
  }

  return entries;
}

export function collectDeepDiveCitationIntegrityEntries(
  payload: unknown,
  options: CitationIntegrityOptions = {}
): DeepDiveCitationIntegrityEntry[] {
  return collectMutableEntries(payload, options).map((entry) => ({
    path: entry.path,
    role: entry.role,
    title: entry.title,
    sourceLabel: entry.sourceLabel,
    urls: [...entry.urls],
    originUrls: [...entry.originUrls],
  }));
}

export function normalizeDeepDiveCitationIntegrity<T>(
  payload: T,
  options: CitationIntegrityOptions = {}
): DeepDiveCitationIntegrityResult<T> {
  const next = JSON.parse(JSON.stringify(payload)) as T;
  const recovered: DeepDiveCitationIntegrityRecovered[] = [];

  for (const entry of collectMutableEntries(next, options)) {
    if (entry.urls.length > 0) {
      entry.setUrls?.(entry.urls);
      continue;
    }
    const recoveredUrls = [...new Set(entry.originUrls)];
    if (recoveredUrls.length === 0) continue;
    entry.setUrls?.(recoveredUrls);
    recovered.push({
      path: entry.path,
      title: entry.title,
      sourceLabel: entry.sourceLabel,
      urls: recoveredUrls,
      recoveredFrom: entry.recoveredFrom,
    });
  }

  const violations = collectMutableEntries(next, options)
    .filter((entry) => entry.urls.length === 0)
    .map((entry) => ({
      path: entry.path,
      title: entry.title,
      sourceLabel: entry.sourceLabel,
      role: entry.role,
      reason: "missing-visible-citation-url" as const,
    }));

  return {
    data: next,
    recovered,
    violations,
  };
}
