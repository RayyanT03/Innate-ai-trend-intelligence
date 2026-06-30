import "server-only";

import type { HomeTrend, HomeTrendSection, TrendImage } from "@/types/home";
import type {
  DeepDiveHomeData,
  DesignSignal,
  GalleryImage,
  LifestyleItem,
  MarketMetric,
  NewsItem,
  PaletteColor,
  ProofPoint,
  RetailerObservation,
  SocialPlatform,
  StrategicTakeaway,
  TradeShow,
  FragranceColumn,
} from "@/types/deep-dive-home";
import type { SectionGenerationMetadataEntry } from "@/types/regeneration";
import { getSectionData, hashPrompt } from "@/lib/data";
import {
  getArticlesByUrls,
  searchArticlesByTerms,
  type EvidenceArticleRecord,
} from "@/lib/trend-evidence";
import { getTrendGenerationPolicy } from "@/lib/trend-policies";
import { isApprovedSourceUrl, normalizeSourceName } from "@/lib/sources";
import { isLowSignalImageUrl } from "@/lib/image-sourcing";
import {
  countHomeDeepDiveTermMatches,
  normalizeHomeDeepDiveText,
  tokenizeHomeCoreTrend,
  tokenizeHomeTrend,
} from "@/lib/home-deep-dive-topic";
import {
  mergeHomeDeepDiveArticles,
  resolveHomeDeepDiveSectionPool,
  resolveHomeSectionSeedArticles,
} from "@/lib/home-deep-dive-section-strategy";

const HOME_HUB_SECTION_IDS = [
  "sustained",
  "emerging",
  "point-in-time",
  "mindset",
  "retailer",
] as const;

const HOME_TREND_LABELS: Record<(typeof HOME_HUB_SECTION_IDS)[number], string> = {
  sustained: "Sustained Trend",
  emerging: "Emerging Trend",
  "point-in-time": "Point-in-Time Trend",
  mindset: "Customer Mindset",
  retailer: "Retailer Trend",
};

const RETAILER_KEYWORDS = [
  "anthropologie",
  "marks and spencer",
  "m and s",
  "next",
  "tesco",
  "liberty",
  "west elm",
  "zara home",
  "h m home",
  "hm home",
  "arket",
  "wolf and badger",
  "oliver bonas",
];

const TRADE_SHOW_KEYWORDS = [
  "maison",
  "objet",
  "ambiente",
  "milan",
  "top drawer",
  "autumn fair",
  "atlanta market",
  "shoppe object",
];

const SOCIAL_KEYWORDS = [
  "pinterest",
  "instagram",
  "tiktok",
  "reddit",
];

function uniq<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function summarizeText(value: string, maxLength = 220): string {
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLength) {
    return cleaned;
  }
  return `${cleaned.slice(0, maxLength - 1).trimEnd()}…`;
}

function getExcerpt(article: EvidenceArticleRecord): string {
  const description = (article.description || "").trim();
  if (description) {
    return summarizeText(description);
  }
  const body = (article.body || "")
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .slice(0, 2)
    .join(" ")
    .trim();
  return summarizeText(body || article.title);
}

function collectAlternativeImages(
  article: EvidenceArticleRecord,
  limit = 6
): TrendImage[] {
  return uniq(article.imageUrls.filter(Boolean))
    .filter((imageUrl) => !isLowSignalImageUrl(imageUrl))
    .slice(0, limit)
    .map((imageUrl) => ({
      imageUrl,
      originUrl: article.articleUrl,
      provider: "scraped",
    }));
}

function getPrimaryImage(article: EvidenceArticleRecord): {
  imageUrl?: string;
  alternativeImages?: TrendImage[];
} {
  const alternativeImages = collectAlternativeImages(article);
  const primary = alternativeImages[0];
  if (!primary) {
    return {};
  }
  return {
    imageUrl: primary.imageUrl,
    alternativeImages,
  };
}

function isStrongSectionArticle(
  article: EvidenceArticleRecord,
  coreTerms: string[]
): boolean {
  const matches = countHomeDeepDiveTermMatches(article, coreTerms);
  const minMatches = coreTerms.length >= 2 ? 2 : Math.min(1, coreTerms.length);
  return matches >= minMatches;
}

function scoreArticle(article: EvidenceArticleRecord, terms: string[], preferredUrls: Set<string>): number {
  const haystack = normalizeHomeDeepDiveText(
    `${article.title} ${article.description} ${article.body.slice(0, 500)}`
  );
  let score = article.relevanceScore + article.weight * 2;
  for (const term of terms) {
    if (haystack.includes(term)) {
      score += 4;
    }
  }
  if (preferredUrls.has(article.articleUrl)) {
    score += 20;
  }
  if (article.imageUrls.some((imageUrl) => !isLowSignalImageUrl(imageUrl))) {
    score += 4;
  }
  return score;
}

function sortArticles(
  articles: EvidenceArticleRecord[],
  terms: string[],
  preferredUrls: Set<string>
): EvidenceArticleRecord[] {
  return [...articles].sort((a, b) => {
    const scoreDiff = scoreArticle(b, terms, preferredUrls) - scoreArticle(a, terms, preferredUrls);
    if (scoreDiff !== 0) {
      return scoreDiff;
    }
    return b.effectiveDateUnix - a.effectiveDateUnix;
  });
}

function sortHeroArticles(
  articles: EvidenceArticleRecord[],
  heroPriorityUrls: Set<string>,
  coreTerms: string[],
  terms: string[],
  preferredUrls: Set<string>
): EvidenceArticleRecord[] {
  return [...articles].sort((a, b) => {
    const heroPriorityDiff =
      Number(heroPriorityUrls.has(b.articleUrl)) - Number(heroPriorityUrls.has(a.articleUrl));
    if (heroPriorityDiff !== 0) {
      return heroPriorityDiff;
    }
    const coreDiff =
      countHomeDeepDiveTermMatches(b, coreTerms) -
      countHomeDeepDiveTermMatches(a, coreTerms);
    if (coreDiff !== 0) {
      return coreDiff;
    }
    const preferredDiff =
      Number(preferredUrls.has(b.articleUrl)) - Number(preferredUrls.has(a.articleUrl));
    if (preferredDiff !== 0) {
      return preferredDiff;
    }
    const scoreDiff =
      scoreArticle(b, terms, preferredUrls) - scoreArticle(a, terms, preferredUrls);
    if (scoreDiff !== 0) {
      return scoreDiff;
    }
    return b.effectiveDateUnix - a.effectiveDateUnix;
  });
}

function isWeakHomeArticleUrl(url: string): boolean {
  try {
    const pathname = new URL(url).pathname
      .split("/")
      .map((segment) => segment.trim().toLowerCase())
      .filter(Boolean);
    if (pathname.length < 2) {
      return true;
    }
    if (
      pathname.includes("product") ||
      pathname.includes("products") ||
      pathname.includes("collection") ||
      pathname.includes("collections") ||
      pathname.includes("shop")
    ) {
      return true;
    }
    const joined = pathname.join("/");
    if (
      joined === "real-estate" ||
      joined === "lifestyle" ||
      joined === "news" ||
      joined === "shopping"
    ) {
      return true;
    }
  } catch {
    return true;
  }
  return false;
}

function isUsableHomeArticle(article: EvidenceArticleRecord): boolean {
  return (
    isApprovedSourceUrl("home", article.articleUrl) &&
    !isWeakHomeArticleUrl(article.articleUrl)
  );
}

function selectDistinctArticles(
  articles: EvidenceArticleRecord[],
  limit: number,
  assignedUrls: Set<string>,
  preferredUrls: Set<string>
): EvidenceArticleRecord[] {
  const selected: EvidenceArticleRecord[] = [];
  const seenSources = new Set<string>();
  for (const article of articles) {
    if (assignedUrls.has(article.articleUrl)) {
      continue;
    }
    const normalizedSource = normalizeSourceName(article.sourceName);
    if (
      seenSources.has(normalizedSource) &&
      !preferredUrls.has(article.articleUrl) &&
      selected.length < limit - 1
    ) {
      continue;
    }
    selected.push(article);
    assignedUrls.add(article.articleUrl);
    seenSources.add(normalizedSource);
    if (selected.length >= limit) {
      break;
    }
  }
  return selected;
}

async function getSectionArticles(
  sectionKey: string,
  terms: string[],
  coreTerms: string[]
): Promise<EvidenceArticleRecord[]> {
  const policy = await getTrendGenerationPolicy({
    surface: "deep-dive",
    category: "home",
    sectionKey,
  });
  return (
    await searchArticlesByTerms(policy, terms, 24, {
      allowWeakFallback: false,
    })
  )
    .filter(isUsableHomeArticle)
    .filter((article) => isStrongSectionArticle(article, coreTerms));
}

function groupTimestamp(articles: EvidenceArticleRecord[]): string {
  const latest = [...articles]
    .sort((a, b) => b.effectiveDateUnix - a.effectiveDateUnix)[0]
    ?.effectiveDate;
  return latest || new Date().toISOString();
}

function buildMetadata(sectionKey: string): SectionGenerationMetadataEntry {
  return {
    surface: "deep-dive",
    category: "home",
    sectionKey,
    sourceCategory: "home",
    promptHash: hashPrompt(`home-deep-dive-builder:${sectionKey}:scraped-evidence`),
    generatedAtUtc: new Date().toISOString(),
  };
}

function buildProofPoints(articles: EvidenceArticleRecord[]): ProofPoint[] {
  const selected = articles.slice(0, 3);
  return selected.map((article, index) => ({
    source: article.sourceName,
    sourceType: index === 2 ? "icon" : "text",
    sourceIcon: index === 2 ? "insights" : undefined,
    quote: getExcerpt(article),
    citation: `${article.sourceName}: ${article.title}`,
  }));
}

function buildMetricUrls(
  articles: EvidenceArticleRecord[],
  limit: number,
  assignedUrls: Set<string>
): string[] {
  const selected: string[] = [];
  for (const article of articles) {
    if (selected.length >= limit) {
      break;
    }
    if (assignedUrls.has(article.articleUrl)) {
      continue;
    }
    assignedUrls.add(article.articleUrl);
    selected.push(article.articleUrl);
  }
  return selected;
}

function buildMetrics(
  articles: EvidenceArticleRecord[],
  strongArticles: EvidenceArticleRecord[],
  timestamp: string,
  assignedUrls: Set<string>
): MarketMetric[] {
  const supportingArticles = strongArticles.length > 0 ? strongArticles : articles;
  const distinctSources = new Set(
    supportingArticles.map((article) => normalizeSourceName(article.sourceName))
  ).size;
  const recent90 = supportingArticles.filter(
    (article) => Date.now() - article.effectiveDateUnix <= 90 * 24 * 60 * 60 * 1000
  );
  const imageRich = supportingArticles.filter((article) =>
    article.imageUrls.some((imageUrl) => !isLowSignalImageUrl(imageUrl))
  );

  return [
    {
      label: "Relevant articles",
      value: String(supportingArticles.length),
      description: "Scraped Home articles currently supporting this trend.",
      sourceLabel: "Scraped evidence",
      asOf: timestamp,
      citationUrls: buildMetricUrls(supportingArticles, 2, assignedUrls),
      variant: "dark",
      chartType: "progress",
      progressWidth: `${Math.min(100, Math.max(30, supportingArticles.length * 8))}%`,
      progressColor: "var(--forest)",
    },
    {
      label: "Distinct sources",
      value: String(distinctSources),
      description: "Approved Home publications represented in the evidence pack.",
      sourceLabel: "Source diversity",
      asOf: timestamp,
      citationUrls: buildMetricUrls(
        supportingArticles.filter((article, index, arr) => {
          const source = normalizeSourceName(article.sourceName);
          return arr.findIndex((candidate) => normalizeSourceName(candidate.sourceName) === source) === index;
        }),
        2,
        assignedUrls
      ),
      variant: "light",
      chartType: "line-up",
      svgPath: "M0 80 L 25 60 L 50 40 L 75 28 L 100 20",
    },
    {
      label: "Last 90 days",
      value: String(recent90.length),
      description: "Recent supporting coverage in the latest 90-day window.",
      sourceLabel: "Freshness",
      asOf: timestamp,
      citationUrls: buildMetricUrls(recent90, 2, assignedUrls),
      variant: "light",
      chartType: "line-zigzag",
      svgPath: "M0 68 L 18 52 L 38 58 L 60 32 L 80 38 L 100 20",
    },
    {
      label: "Image-rich sources",
      value: String(imageRich.length),
      description: "Supporting articles with usable editorial imagery for the client surface.",
      sourceLabel: "Visual quality",
      asOf: timestamp,
      citationUrls: buildMetricUrls(imageRich, 2, assignedUrls),
      variant: "dark",
      chartType: "progress-colored",
      progressWidth: `${Math.min(100, Math.max(25, imageRich.length * 8))}%`,
      progressColor: "var(--ochre)",
    },
  ];
}

function buildPalette(trend: HomeTrend): PaletteColor[] {
  const normalized = normalizeHomeDeepDiveText(`${trend.title} ${trend.description}`);
  const presets: Array<[string, string, string, "--forest" | "--clay" | "--ochre" | "--slate-green"]> =
    /(biophilic|garden|botanical|wellness|outdoor|sanctuary)/.test(normalized)
      ? [
          ["Forest Mist", "IA-01", "#5b6d5f", "--forest"],
          ["Soft Clay", "IA-02", "#b47d5a", "--clay"],
          ["Sunwashed Oat", "IA-03", "#d3b08d", "--ochre"],
          ["Moss Slate", "IA-04", "#65756d", "--slate-green"],
        ]
      : /(luxury|minimal|neutral|antique|vintage|heritage)/.test(normalized)
        ? [
            ["Stone Linen", "IA-01", "#d7d0c6", "--forest"],
            ["Warm Taupe", "IA-02", "#b4967b", "--clay"],
            ["Soft Ochre", "IA-03", "#d4aa72", "--ochre"],
            ["Weathered Slate", "IA-04", "#69706d", "--slate-green"],
          ]
        : [
            ["Forest Tint", "IA-01", "#667661", "--forest"],
            ["Clay Accent", "IA-02", "#bd7f61", "--clay"],
            ["Muted Ochre", "IA-03", "#d6ac74", "--ochre"],
            ["Soft Slate", "IA-04", "#6c7570", "--slate-green"],
          ];

  return presets.map(([name, code, hex, cssVar]) => ({ name, code, hex, cssVar }));
}

function buildFragranceColumns(
  trend: HomeTrend,
  articles: EvidenceArticleRecord[]
): FragranceColumn[] {
  const normalized = normalizeHomeDeepDiveText(`${trend.title} ${trend.description}`);
  if (!/(fragrance|scent|candle|aroma|olfactive|ritual)/.test(normalized)) {
    return [];
  }
  const selected = articles
    .filter((article) =>
      /(fragrance|scent|candle|aroma|olfactive|ritual)/.test(
        normalizeHomeDeepDiveText(
          `${article.title} ${article.description} ${article.body.slice(0, 320)}`
        )
      )
    )
    .slice(0, 4);
  if (selected.length < 2) {
    return [];
  }
  const toItem = (article: EvidenceArticleRecord) => {
    const image = getPrimaryImage(article);
    return {
      name: article.title.split(":")[0].slice(0, 56),
      description: getExcerpt(article),
      imageUrl: image.imageUrl,
      imagePlaceholder: article.sourceName,
    };
  };
  return [
    {
      category: "Editorial Signals",
      items: selected.slice(0, 2).map(toItem),
    },
    {
      category: "Commercial Cues",
      items: selected.slice(2, 4).map(toItem),
    },
  ].filter((column) => column.items.length > 0);
}

function simplifyArticleTitle(title: string): string {
  return title
    .replace(/\s*[-|:]\s*.*$/, "")
    .trim()
    .slice(0, 72);
}

function buildDesignSignals(articles: EvidenceArticleRecord[]): DesignSignal[] {
  return articles.slice(0, 4).map((article, index) => {
    const image = getPrimaryImage(article);
    return {
      title: simplifyArticleTitle(article.title),
      description: getExcerpt(article),
      imageUrl: image.imageUrl || article.imageUrls.find((url) => !isLowSignalImageUrl(url)) || "",
      staggered: index % 2 === 1,
      alternativeImages: image.alternativeImages || [],
      citationUrls: [article.articleUrl],
    };
  }).filter((item) => Boolean(item.imageUrl));
}

function buildLifestyleItems(articles: EvidenceArticleRecord[]): LifestyleItem[] {
  const selected = articles.slice(0, 3);
  return selected.map((article, index) => {
    const image = getPrimaryImage(article);
    return {
      source: article.sourceName,
      title: simplifyArticleTitle(article.title),
      quote: getExcerpt(article),
      imageUrl: index === 2 ? undefined : image.imageUrl,
      staggerClass: index === 1 ? "md:pt-12" : index === 2 ? "md:pt-24" : "",
      isCard: index === 2,
      ctaText: index === 2 ? "View Full Digest" : undefined,
      alternativeImages: image.alternativeImages || [],
      citationUrls: [article.articleUrl],
    };
  });
}

function buildNewsItems(articles: EvidenceArticleRecord[]): NewsItem[] {
  return articles.slice(0, 3).map((article) => ({
    source: article.sourceName,
    quote: getExcerpt(article),
    linkText: "Read Article",
    articleUrl: article.articleUrl,
  }));
}

function detectRetailer(article: EvidenceArticleRecord): string | null {
  const haystack = normalizeHomeDeepDiveText(
    `${article.title} ${article.description} ${article.body.slice(0, 320)}`
  );
  for (const term of RETAILER_KEYWORDS) {
    if (haystack.includes(term)) {
      return term
        .split(" ")
        .map((token) => token.charAt(0).toUpperCase() + token.slice(1))
        .join(" ")
        .replace("M And S", "M&S")
        .replace("Hm", "H&M");
    }
  }
  return null;
}

function buildRetailerObservations(
  trend: HomeTrend,
  articles: EvidenceArticleRecord[]
): RetailerObservation[] {
  const selected = articles
    .map((article) => ({ article, retailer: detectRetailer(article) }))
    .filter((entry) => Boolean(entry.retailer))
    .slice(0, 2);

  if (selected.length === 0 && trend.retailerLens?.length) {
    return trend.retailerLens.slice(0, 2).map((lens, index) => ({
      retailer: lens.retailer,
      type: "Retailer Lens",
      observation: lens.angle,
      imageUrl:
        articles[index]?.imageUrls.find((url) => !isLowSignalImageUrl(url)) ||
        trend.imageUrl,
      alternativeImages: collectAlternativeImages(articles[index] || articles[0]).slice(0, 6),
      citationUrls: articles[index]?.articleUrl ? [articles[index].articleUrl] : trend.citationUrls || [],
    }));
  }

  return selected.map(({ article, retailer }) => ({
    retailer: retailer || article.sourceName,
    type: "Retailer Observation",
    observation: getExcerpt(article),
    imageUrl:
      article.imageUrls.find((url) => !isLowSignalImageUrl(url)) || trend.imageUrl,
    alternativeImages: collectAlternativeImages(article),
    citationUrls: [article.articleUrl],
  }));
}

function detectTradeShow(article: EvidenceArticleRecord): string | null {
  const haystack = normalizeHomeDeepDiveText(`${article.title} ${article.description}`);
  for (const keyword of TRADE_SHOW_KEYWORDS) {
    if (haystack.includes(keyword)) {
      return simplifyArticleTitle(article.title);
    }
  }
  return null;
}

function buildTradeShows(articles: EvidenceArticleRecord[]): TradeShow[] {
  const selected = articles
    .map((article) => ({ article, label: detectTradeShow(article) }))
    .filter((entry) => Boolean(entry.label))
    .slice(0, 2);

  return selected.map(({ article, label }, index) => ({
    location: article.sourceName,
    name: label || article.title,
    images: collectAlternativeImages(article, 2).map((image) => image.imageUrl),
    insights: [
      {
        number: "01",
        title: "Directional signal",
        description: getExcerpt(article),
      },
      {
        number: "02",
        title: "Why it matters",
        description: summarizeText(article.description || article.title),
      },
    ],
    layoutOrder: index % 2 === 0 ? ("images-first" as const) : ("text-first" as const),
  })).filter((show) => show.images.length > 0);
}

function buildSocialTrends(articles: EvidenceArticleRecord[]): SocialPlatform[] {
  const platforms = SOCIAL_KEYWORDS.map((platform) => ({
    platform,
    articles: articles.filter((article) =>
      normalizeHomeDeepDiveText(
        `${article.title} ${article.description} ${article.body.slice(0, 320)}`
      ).includes(platform)
    ),
  })).filter((entry) => entry.articles.length > 0);

  return platforms.slice(0, 4).map((entry) => ({
    platform:
      entry.platform === "tiktok"
        ? "TikTok"
        : entry.platform === "instagram"
          ? "Instagram"
          : entry.platform === "pinterest"
            ? "Pinterest"
            : "Reddit",
    keywords: entry.articles.slice(0, 2).map((article, index) => ({
      term: simplifyArticleTitle(article.title),
      change: index === 0 ? "Active" : "Watch",
      isPositive: true,
    })),
  }));
}

function buildSocialGallery(articles: EvidenceArticleRecord[]): GalleryImage[] {
  const selected = articles
    .map((article) => {
      const image = collectAlternativeImages(article, 1)[0];
      return image ? { article, image } : null;
    })
    .filter((entry): entry is { article: EvidenceArticleRecord; image: TrendImage } => Boolean(entry))
    .slice(0, 8);

  return selected.map(({ article, image }) => {
    const normalized = normalizeHomeDeepDiveText(`${article.title} ${article.description}`);
    const platform = normalized.includes("instagram")
      ? "Instagram"
      : normalized.includes("tiktok")
        ? "TikTok"
        : "Pinterest";
    return {
      imageUrl: image.imageUrl,
      platform,
      platformIcon:
        platform === "Instagram"
          ? "camera_alt"
          : platform === "TikTok"
            ? "play_circle"
            : "push_pin",
      platformIconColor:
        platform === "Instagram"
          ? "text-pink-500"
          : platform === "TikTok"
            ? "text-black"
            : "text-red-600",
      alternativeImages: collectAlternativeImages(article),
      citationUrls: [article.articleUrl],
    };
  });
}

function buildStrategicTakeaways(trend: HomeTrend): StrategicTakeaway[] {
  return [
    {
      number: "01",
      text:
        trend.whyItMatters ||
        `Use ${trend.title.toLowerCase()} as an evidence-backed Home signal rather than a generic editorial theme.`,
    },
    {
      number: "02",
      text:
        trend.notesForDeepDive ||
        `Track which approved Home sources are reinforcing ${trend.title.toLowerCase()} through product, retail, and editorial coverage.`,
    },
    {
      number: "03",
      text:
        trend.horizon
          ? `Keep the commercial framing aligned with its ${trend.horizon} horizon and recheck the evidence mix as fresh Home scraping lands.`
          : "Re-run the page as new Home evidence lands so citations, images, and section fit stay current.",
    },
  ];
}

async function getHomeTrendBySlug(
  slug: string
): Promise<
  | {
      sectionId: (typeof HOME_HUB_SECTION_IDS)[number];
      trend: HomeTrend;
      matches: Array<{
        sectionId: (typeof HOME_HUB_SECTION_IDS)[number];
        trend: HomeTrend;
      }>;
    }
  | null
> {
  const matches: Array<{
    sectionId: (typeof HOME_HUB_SECTION_IDS)[number];
    trend: HomeTrend;
  }> = [];

  for (const sectionId of HOME_HUB_SECTION_IDS) {
    const section = await getSectionData<HomeTrendSection>(sectionId, "home-overview");
    const trend = section?.data?.trends?.find((item) => item.slug === slug);
    if (trend) {
      matches.push({ sectionId, trend });
    }
  }

  if (matches.length === 0) {
    return null;
  }

  return {
    sectionId: matches[0].sectionId,
    trend: matches[0].trend,
    matches,
  };
}

export async function buildHomeDeepDiveData(
  slug: string
): Promise<DeepDiveHomeData | null> {
  const located = await getHomeTrendBySlug(slug);
  if (!located) {
    return null;
  }

  const { sectionId, trend, matches } = located;
  const coreTerms = tokenizeHomeCoreTrend(trend);
  const heroPriorityUrls = new Set(
    uniq(
      matches
        .map(({ trend: matchedTrend }) => matchedTrend.sourceUrl)
        .filter(Boolean)
        .filter((url) => isApprovedSourceUrl("home", String(url))) as string[]
    )
  );
  const anchorUrls = new Set(
    uniq(
      matches.flatMap(({ trend: matchedTrend }) =>
        [
          matchedTrend.sourceUrl,
          ...((matchedTrend.alternativeImages || []).map((image) => image.originUrl)),
        ]
          .filter(Boolean)
          .filter((url) => isApprovedSourceUrl("home", String(url)))
      ) as string[]
    )
  );
  const rawPreferredUrls = new Set(
    uniq(
      matches.flatMap(({ trend: matchedTrend }) =>
        [
          matchedTrend.sourceUrl,
          ...(matchedTrend.citationUrls || []),
          ...((matchedTrend.alternativeImages || []).map((image) => image.originUrl)),
        ]
          .filter(Boolean)
          .filter((url) => isApprovedSourceUrl("home", String(url)))
      ) as string[]
    )
  );
  const terms = tokenizeHomeTrend(trend);
  const citedArticles = (await getArticlesByUrls([...rawPreferredUrls]))
    .filter(isUsableHomeArticle)
    .filter(
      (article) =>
        anchorUrls.has(article.articleUrl) ||
        isStrongSectionArticle(article, coreTerms)
    );
  const strongCitedArticles = citedArticles.filter((article) =>
    isStrongSectionArticle(article, coreTerms)
  );
  const preferredUrls = new Set(citedArticles.map((article) => article.articleUrl));
  const proofMatches = await getSectionArticles("proofPoints", terms, coreTerms);
  const designMatches = await getSectionArticles("designSignals", terms, coreTerms);
  const lifestyleMatches = await getSectionArticles("lifestyle", terms, coreTerms);
  const newsMatches = await getSectionArticles("newsMedia", terms, coreTerms);
  const retailerMatches = await getSectionArticles("retailerObservations", terms, coreTerms);
  const tradeMatches = await getSectionArticles("tradeShows", terms, coreTerms);
  const socialTrendMatches = await getSectionArticles("socialTrends", terms, coreTerms);
  const socialGalleryMatches = await getSectionArticles("socialGallery", terms, coreTerms);
  const fragranceMatches = await getSectionArticles("fragranceTrends", terms, coreTerms);

  const allArticles = sortArticles(
    mergeHomeDeepDiveArticles(
      citedArticles,
      strongCitedArticles,
      proofMatches,
      designMatches,
      lifestyleMatches,
      newsMatches,
      retailerMatches,
      tradeMatches,
      socialTrendMatches,
      socialGalleryMatches,
      fragranceMatches
    ),
    terms,
    preferredUrls
  );
  const strongAllArticles = allArticles.filter((article) =>
    isStrongSectionArticle(article, coreTerms)
  );
  const sectionSeedArticles = resolveHomeSectionSeedArticles(
    citedArticles,
    strongCitedArticles
  );
  const allowExpandedSectionSearch = sectionSeedArticles.length < 2;

  const heroArticle =
    sortHeroArticles(
      mergeHomeDeepDiveArticles(citedArticles, strongAllArticles, strongCitedArticles),
      heroPriorityUrls,
      coreTerms,
      terms,
      preferredUrls
    )[0] ||
    sortArticles(citedArticles, terms, preferredUrls)[0] ||
    allArticles[0] ||
    null;
  const heroImage = heroArticle ? getPrimaryImage(heroArticle) : {};
  const assignedUrls = new Set<string>();
  if (heroArticle) {
    assignedUrls.add(heroArticle.articleUrl);
  }

  const proofArticles = selectDistinctArticles(
    sortArticles(
      resolveHomeDeepDiveSectionPool({
        sectionKey: "proofPoints",
        sectionSeedArticles,
        primaryMatches: proofMatches,
        allowExpandedSectionSearch,
        extraArticles: newsMatches,
      }),
      terms,
      preferredUrls
    ),
    3,
    assignedUrls,
    preferredUrls
  );
  const designArticles = selectDistinctArticles(
    sortArticles(
      resolveHomeDeepDiveSectionPool({
        sectionKey: "designSignals",
        sectionSeedArticles,
        primaryMatches: designMatches,
        allowExpandedSectionSearch,
      }),
      terms,
      preferredUrls
    ),
    4,
    assignedUrls,
    preferredUrls
  );
  const lifestyleArticles = selectDistinctArticles(
    sortArticles(
      resolveHomeDeepDiveSectionPool({
        sectionKey: "lifestyle",
        sectionSeedArticles,
        primaryMatches: lifestyleMatches,
        allowExpandedSectionSearch,
      }),
      terms,
      preferredUrls
    ),
    3,
    assignedUrls,
    preferredUrls
  );
  const newsArticles = selectDistinctArticles(
    sortArticles(
      resolveHomeDeepDiveSectionPool({
        sectionKey: "newsMedia",
        sectionSeedArticles,
        primaryMatches: newsMatches,
        allowExpandedSectionSearch,
      }),
      terms,
      preferredUrls
    ),
    3,
    assignedUrls,
    preferredUrls
  );
  const retailerArticles = selectDistinctArticles(
    sortArticles(
      resolveHomeDeepDiveSectionPool({
        sectionKey: "retailerObservations",
        sectionSeedArticles,
        primaryMatches: retailerMatches,
        allowExpandedSectionSearch,
      }),
      terms,
      preferredUrls
    ),
    2,
    assignedUrls,
    preferredUrls
  );
  const tradeArticles = selectDistinctArticles(
    sortArticles(
      resolveHomeDeepDiveSectionPool({
        sectionKey: "tradeShows",
        sectionSeedArticles,
        primaryMatches: tradeMatches,
        allowExpandedSectionSearch,
      }),
      terms,
      preferredUrls
    ),
    2,
    assignedUrls,
    preferredUrls
  );
  const socialTrendArticles = selectDistinctArticles(
    sortArticles(
      resolveHomeDeepDiveSectionPool({
        sectionKey: "socialTrends",
        sectionSeedArticles,
        primaryMatches: socialTrendMatches,
        allowExpandedSectionSearch,
      }),
      terms,
      preferredUrls
    ),
    4,
    assignedUrls,
    preferredUrls
  );
  const socialGalleryArticles = selectDistinctArticles(
    sortArticles(
      resolveHomeDeepDiveSectionPool({
        sectionKey: "socialGallery",
        sectionSeedArticles,
        primaryMatches: socialGalleryMatches,
        allowExpandedSectionSearch,
      }),
      terms,
      preferredUrls
    ),
    8,
    assignedUrls,
    preferredUrls
  );
  const fragranceArticles = selectDistinctArticles(
    sortArticles(
      resolveHomeDeepDiveSectionPool({
        sectionKey: "fragranceTrends",
        sectionSeedArticles,
        primaryMatches: fragranceMatches,
        allowExpandedSectionSearch,
      }),
      terms,
      preferredUrls
    ),
    4,
    assignedUrls,
    preferredUrls
  );

  const selectedSupportArticles = sortArticles(
    mergeHomeDeepDiveArticles(
      citedArticles,
      proofArticles,
      designArticles,
      lifestyleArticles,
      newsArticles,
      retailerArticles,
      tradeArticles,
      socialTrendArticles,
      socialGalleryArticles,
      fragranceArticles
    ),
    terms,
    preferredUrls
  );
  const strongSelectedSupportArticles = selectedSupportArticles.filter((article) =>
    isStrongSectionArticle(article, coreTerms)
  );

  const timestamp = groupTimestamp(
    selectedSupportArticles.length > 0 ? selectedSupportArticles : allArticles
  );
  const proofPoints = buildProofPoints(proofArticles);
  const marketAssigned = new Set<string>(assignedUrls);
  const marketDynamics = buildMetrics(
    selectedSupportArticles,
    strongSelectedSupportArticles,
    timestamp,
    marketAssigned
  );
  const designSignals = buildDesignSignals(designArticles);
  const lifestyle = buildLifestyleItems(lifestyleArticles);
  const newsMedia = buildNewsItems(newsArticles);
  const retailerObservations = buildRetailerObservations(trend, retailerArticles);
  const tradeShows = buildTradeShows(tradeArticles);
  const socialTrends = buildSocialTrends(socialTrendArticles);
  const socialGallery = buildSocialGallery(socialGalleryArticles);
  const fragranceTrends = buildFragranceColumns(trend, fragranceArticles);

  return {
    slug,
    category: "Home",
    trendLabel: HOME_TREND_LABELS[sectionId],
    title: trend.title,
    heroImageUrl: heroImage.imageUrl || trend.imageUrl,
    heroSubtitle: trend.description,
    lastUpdated: new Date().toISOString().slice(0, 10),
    heroAlternativeImages: heroImage.alternativeImages || trend.alternativeImages || [],
    heroCitationUrls: heroArticle ? [heroArticle.articleUrl] : trend.citationUrls || [],
    proofPoints,
    marketDynamics: {
      timestamp,
      metrics: marketDynamics,
    },
    palette: {
      timestamp,
      colors: buildPalette(trend),
    },
    fragranceTrends: {
      timestamp,
      columns: fragranceTrends,
    },
    designSignals: {
      timestamp,
      signals: designSignals,
    },
    lifestyle: {
      timestamp,
      items: lifestyle,
    },
    newsMedia: {
      timestamp,
      items: newsMedia,
    },
    retailerObservations: {
      timestamp,
      items: retailerObservations,
    },
    tradeShows: {
      timestamp,
      shows: tradeShows,
    },
    socialTrends: {
      timestamp,
      platforms: socialTrends,
    },
    socialGallery: {
      timestamp,
      images: socialGallery,
    },
    strategicSoWhat: {
      title: "The Strategic So What",
      summary:
        trend.whyItMatters ||
        `For the brand, ${trend.title.toLowerCase()} is relevant because approved Home evidence shows repeated editorial and commercial signal around the theme.`,
      takeaways: buildStrategicTakeaways(trend),
      metadata: {
        version: "V3.0 EVIDENCE-FIRST",
        author: "INNATE AI INSIGHTS",
        status: "CLIENT REVIEW",
        nextReview: "On next Home scrape refresh",
      },
      lastUpdated: new Date().toISOString().slice(0, 10),
    },
    sectionGenerationMetadata: {
      proofPoints: buildMetadata("proofPoints"),
      marketDynamics: buildMetadata("marketDynamics"),
      palette: buildMetadata("palette"),
      ...(fragranceTrends.length > 0 ? { fragranceTrends: buildMetadata("fragranceTrends") } : {}),
      ...(designSignals.length > 0 ? { designSignals: buildMetadata("designSignals") } : {}),
      ...(lifestyle.length > 0 ? { lifestyle: buildMetadata("lifestyle") } : {}),
      ...(newsMedia.length > 0 ? { newsMedia: buildMetadata("newsMedia") } : {}),
      ...(retailerObservations.length > 0
        ? { retailerObservations: buildMetadata("retailerObservations") }
        : {}),
      ...(tradeShows.length > 0 ? { tradeShows: buildMetadata("tradeShows") } : {}),
      ...(socialTrends.length > 0 ? { socialTrends: buildMetadata("socialTrends") } : {}),
      ...(socialGallery.length > 0 ? { socialGallery: buildMetadata("socialGallery") } : {}),
      strategicSoWhat: buildMetadata("strategicSoWhat"),
    },
  };
}
