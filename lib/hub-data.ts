import seedBeautyData from "@/data/seed/beauty-trends.json";
import seedHomeData from "@/data/seed/home-trends.json";
import {
  assembleDashboardData,
  getActiveVersion,
  getDeepDiveData,
  getDeepDiveGenerationState,
  getSectionActiveVersion,
  getSectionData,
  getCardPool,
  getCardPoolSignature,
} from "@/lib/data";
import { normalizeDashboardForRender } from "@/lib/image-sourcing";
import {
  sanitizeHubCardPoolSources,
  sanitizeHubSectionSources,
} from "@/lib/hub-source-quality";
import type { CardPool, HomeData, HomeTrendSection } from "@/types/home";
import { applyUserOverlaysToSections } from "@/lib/hub-state/overlays";
import {
  HOME_AGENT_SDK_SECTION_IDS,
  LEGACY_HOME_SECTION_IDS,
} from "@/lib/home-agent-sdk-categories";
import {
  BEAUTY_AGENT_SDK_SECTION_IDS,
} from "@/lib/beauty-agent-sdk-categories";

export type HubCategory = "home" | "beauty";

interface HubSectionsOptions {
  userId?: string | null;
}

interface HubCacheEntry {
  expiresAt: number;
  signature: string;
  sections: HomeData;
}

function isBrokenTradeShowsSection(section: HomeTrendSection): boolean {
  if (section.id !== "trade-shows") {
    return false;
  }

  return (
    section.trends.length > 0 &&
    section.trends.every(
      (trend) =>
        (!trend.alternativeImages || trend.alternativeImages.length === 0) &&
        (!trend.imageUrl ||
          trend.imageUrl.includes("example.com/missing-image.jpg"))
    )
  );
}

function restoreCanonicalEvidenceForRender(
  renderedSections: HomeData,
  canonicalSections: HomeData
): HomeData {
  const canonicalByKey = new Map(
    canonicalSections.flatMap((section) =>
      section.trends.map((trend) => [
        `${section.id}:${trend.slug}`,
        trend,
      ] as const)
    )
  );

  return renderedSections.map((section) => ({
    ...section,
    trends: section.trends.map((trend) => {
      const canonicalTrend = canonicalByKey.get(`${section.id}:${trend.slug}`);
      if (!canonicalTrend) {
        return trend;
      }

      const shouldPreserveRenderedEvidence =
        trend.imageUrl !== canonicalTrend.imageUrl ||
        Boolean(trend.sourceUrl && trend.sourceUrl !== canonicalTrend.sourceUrl);

      return {
        ...trend,
        source: shouldPreserveRenderedEvidence ? trend.source : canonicalTrend.source,
        sourceUrl: shouldPreserveRenderedEvidence
          ? trend.sourceUrl
          : canonicalTrend.sourceUrl,
        sourceVerifiedAt: canonicalTrend.sourceVerifiedAt,
        citationUrls: shouldPreserveRenderedEvidence
          ? trend.citationUrls
          : canonicalTrend.citationUrls,
        proofSummary: canonicalTrend.proofSummary,
      };
    }),
  }));
}

// Keep hub render results warm across normal browsing and client demos.
// Section update/generation routes explicitly invalidate this cache, so a
// longer TTL improves read performance without making edits sticky.
const HUB_CACHE_TTL_MS = 5 * 60_000;
const hubCache = new Map<HubCategory, HubCacheEntry>();
const DASHBOARD_SECTION_IDS = LEGACY_HOME_SECTION_IDS;
const BEAUTY_SKIN_BODY_SECTION_IDS = [] as const;
const HOME_SIGNATURE_SECTION_IDS = [
  ...LEGACY_HOME_SECTION_IDS,
  ...HOME_AGENT_SDK_SECTION_IDS,
] as const;

function getImageKey(url: string): string {
  if (!url) {
    return "";
  }
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    const pathname = parsed.pathname.replace(/\/+$/, "").toLowerCase();
    return `${host}${pathname}`;
  } catch {
    return url.toLowerCase();
  }
}

function hasCrossHubImageOverlap(homeSections: HomeData, beautySections: HomeData): boolean {
  const homeKeys = new Set(
    homeSections
      .flatMap((section) => section.trends.map((trend) => getImageKey(trend.imageUrl || "")))
      .filter(Boolean)
  );

  for (const section of beautySections) {
    for (const trend of section.trends) {
      if (homeKeys.has(getImageKey(trend.imageUrl || ""))) {
        return true;
      }
    }
  }

  return false;
}

function cloneHomeData(data: HomeData): HomeData {
  return typeof structuredClone === "function"
    ? structuredClone(data)
    : (JSON.parse(JSON.stringify(data)) as HomeData);
}

async function attachDeepDiveReadiness(
  sections: HomeData,
  deepDiveCategory: "home" | "beauty"
): Promise<void> {
  const slugs = [
    ...new Set(
      sections.flatMap((section) =>
        section.trends
          .map((trend) => trend.slug)
          .filter((slug): slug is string => typeof slug === "string" && slug.length > 0)
      )
    ),
  ];

  const readinessEntries = await Promise.all(
    slugs.map(
      async (slug) =>
        [
          slug,
          await getDeepDiveGenerationState(deepDiveCategory, slug),
        ] as const
    )
  );
  const readinessBySlug = new Map(readinessEntries);

  for (const section of sections) {
    for (const trend of section.trends) {
      const readiness = readinessBySlug.get(trend.slug);
      trend.hasGeneratedDeepDive = readiness?.status === "ready";
      trend.deepDiveStatus = readiness?.status ?? "absent";
    }
  }
}

async function attachSectionActiveVersions(
  sections: HomeData,
  dashboardCategory: "home-overview" | "beauty-overview"
): Promise<void> {
  const versions = await Promise.all(
    sections.map((section) =>
      getSectionActiveVersion(section.id, dashboardCategory)
    )
  );

  for (let i = 0; i < sections.length; i++) {
    sections[i].activeVersion = versions[i];
  }
}

export async function getHomeHubSignature(): Promise<string> {
  const [dashboardActive, ...sectionVersionsAndPools] = await Promise.all([
    getActiveVersion("home-overview", "latest"),
    ...HOME_SIGNATURE_SECTION_IDS.flatMap((sectionId) => [
      getSectionActiveVersion(sectionId, "home-overview"),
      getCardPoolSignature(sectionId, "home-overview"),
    ]),
  ]);

  return `home-overview:${dashboardActive}:${sectionVersionsAndPools.join("|")}`;
}

const BEAUTY_THEME_SECTION_IDS = [
  "sustained-themes",
  "emerging-themes",
] as const;

const BEAUTY_SIGNATURE_SECTION_IDS = [
  ...DASHBOARD_SECTION_IDS,
  ...BEAUTY_AGENT_SDK_SECTION_IDS,
  ...BEAUTY_THEME_SECTION_IDS,
] as const;

export async function getBeautyHubSignature(homeSignature: string): Promise<string> {
  const [dashboardActive, ...sectionVersionsAndPools] = await Promise.all([
    getActiveVersion("beauty-overview", "latest"),
    ...BEAUTY_SIGNATURE_SECTION_IDS.flatMap((sectionId) => [
      getSectionActiveVersion(sectionId, "beauty-overview"),
      getCardPoolSignature(sectionId, "beauty-overview"),
    ]),
  ]);

  return `beauty-overview:${dashboardActive}:${sectionVersionsAndPools.join("|")}:home=${homeSignature}`;
}

function getCachedSections(
  category: HubCategory,
  signature: string
): HomeData | null {
  const cached = hubCache.get(category);
  if (!cached) {
    return null;
  }
  if (cached.signature !== signature) {
    hubCache.delete(category);
    return null;
  }
  if (Date.now() > cached.expiresAt) {
    hubCache.delete(category);
    return null;
  }
  return cloneHomeData(cached.sections);
}

function setCachedSections(
  category: HubCategory,
  sections: HomeData,
  signature: string
): HomeData {
  hubCache.set(category, {
    signature,
    sections: cloneHomeData(sections),
    expiresAt: Date.now() + HUB_CACHE_TTL_MS,
  });
  return cloneHomeData(sections);
}

async function buildHomeHubSections(): Promise<HomeData> {
  // Load Agent SDK category sections, preferring card pool when available
  const generatedCategorySections = (
    await Promise.all(
      HOME_AGENT_SDK_SECTION_IDS.map((sectionId) =>
        loadSectionPreferPool(sectionId, "home-overview")
      )
    )
  )
    .filter((section): section is HomeTrendSection => Boolean(section))
    .filter((section) => !isBrokenTradeShowsSection(section));

  // Load theme sections (sustained-themes + emerging-themes), preferring card pool
  const themeSections = (
    await Promise.all(
      (["sustained-themes", "emerging-themes"] as const).map((sectionId) =>
        loadSectionPreferPool(sectionId, "home-overview")
      )
    )
  ).filter((section): section is HomeTrendSection => Boolean(section));

  let orderedSections = [
    ...themeSections,
    ...generatedCategorySections,
  ];
  // Demo/seed fallback: when no generated or cached content exists, render the
  // bundled example sections so the hub is populated out of the box (mirrors the
  // beauty hub, which falls back to its seed via assembleDashboardData).
  if (orderedSections.length === 0) {
    orderedSections = seedHomeData as HomeData;
  }
  const sections = restoreCanonicalEvidenceForRender(
    normalizeDashboardForRender(orderedSections, {
      sourceCategory: "home",
    }),
    orderedSections
  );
  await attachDeepDiveReadiness(sections, "home");
  await attachSectionActiveVersions(sections, "home-overview");
  return sections;
}

/**
 * Load a section, preferring card pool for incremental-refresh-enabled sections.
 */
async function loadSectionPreferPool(
  sectionId: string,
  dashboardCategory: string
): Promise<HomeTrendSection | null> {
  const pool = await getCardPool(sectionId, dashboardCategory);
  if (pool) {
    return buildSectionFromPoolForRender(pool);
  }
  const cached = await getSectionData<HomeTrendSection>(sectionId, dashboardCategory);
  return cached?.data || null;
}

function buildSectionFromPoolForRender(pool: CardPool): HomeTrendSection {
  const sanitizedPool = sanitizeHubCardPoolSources(pool, {
    demoteEmptyCards: true,
    dropClientExcludedTrends: true,
  });
  const promoted = sanitizedPool.cards
    .filter((card) => card.status === "promoted")
    .sort(
      (a, b) => new Date(a.addedAt).getTime() - new Date(b.addedAt).getTime()
    );

  return {
    id: pool.sectionMeta.id,
    title: pool.sectionMeta.title,
    subtitle: pool.sectionMeta.subtitle,
    variant: pool.sectionMeta.variant,
    trends: promoted,
    ...(pool.imageQualityCache
      ? { imageQualityCache: pool.imageQualityCache }
      : {}),
  };
}

async function buildBeautyHubSections(homeSections: HomeData): Promise<HomeData> {
  const homePrimaryImageUrls = homeSections
    .flatMap((section) => section.trends.map((trend) => trend.imageUrl))
    .filter((url): url is string => Boolean(url));

  const result = await getDeepDiveData<HomeData>(
    "beauty-overview",
    "latest",
    "beauty-trends.json"
  );
  const baseData = result ? result.data : (seedBeautyData as HomeData);
  const assembled = await assembleDashboardData(baseData, "beauty-overview");

  // Load Agent SDK category sections (C1-C7), preferring card pool when available
  const generatedCategorySections = (
    await Promise.all(
      BEAUTY_AGENT_SDK_SECTION_IDS.map((sectionId) =>
        loadSectionPreferPool(sectionId, "beauty-overview")
      )
    )
  ).filter((section): section is HomeTrendSection => Boolean(section));

  // Load skin-body sections inline
  const skinBodySections = (
    await Promise.all(
      BEAUTY_SKIN_BODY_SECTION_IDS.map(async (sectionId) => {
        const section = await getSectionData<HomeTrendSection>(
          sectionId,
          "beauty-skin-body"
        );
        return section?.data || null;
      })
    )
  ).filter((section): section is HomeTrendSection => Boolean(section));

  // Load theme sections (sustained-themes + emerging-themes), preferring card pool
  const themeSections = (
    await Promise.all(
      (["sustained-themes", "emerging-themes"] as const).map((sectionId) =>
        loadSectionPreferPool(sectionId, "beauty-overview")
      )
    )
  ).filter((section): section is HomeTrendSection => Boolean(section));

  // Order: theme sections → new categories → legacy + skin-body
  const orderedSections = [
    ...themeSections,
    ...generatedCategorySections,
    ...assembled,
    ...skinBodySections,
  ];

  const sections = restoreCanonicalEvidenceForRender(
    normalizeDashboardForRender(orderedSections, {
      disallowedImageUrls: homePrimaryImageUrls,
      sourceCategory: "beauty",
    }),
    orderedSections
  );
  await attachDeepDiveReadiness(sections, "beauty");
  await attachSectionActiveVersions(sections, "beauty-overview");
  return sections;
}

export async function getHomeHubSections(
  options: HubSectionsOptions = {}
): Promise<HomeData> {
  const signature = await getHomeHubSignature();
  const cached = getCachedSections("home", signature);
  if (cached) {
    return applyUserOverlaysToSections(options.userId, "home", cached).map(
      (section) =>
        sanitizeHubSectionSources(section, {
          dropEmptyTrends: true,
          dropClientExcludedTrends: true,
        })
    );
  }

  const sections = await buildHomeHubSections();
  const globalSections = setCachedSections("home", sections, signature);
  return applyUserOverlaysToSections(options.userId, "home", globalSections).map(
    (section) =>
      sanitizeHubSectionSources(section, {
        dropEmptyTrends: true,
        dropClientExcludedTrends: true,
      })
  );
}

export async function getBeautyHubSections(
  options: HubSectionsOptions = {}
): Promise<HomeData> {
  const homeSections = await getHomeHubSections();
  const homeSignature = await getHomeHubSignature();
  const beautySignature = await getBeautyHubSignature(homeSignature);
  const cached = getCachedSections("beauty", beautySignature);
  if (cached && !hasCrossHubImageOverlap(homeSections, cached)) {
    return applyUserOverlaysToSections(options.userId, "beauty", cached).map(
      (section) =>
        sanitizeHubSectionSources(section, {
          dropEmptyTrends: true,
          dropClientExcludedTrends: true,
        })
    );
  }

  const sections = await buildBeautyHubSections(homeSections);
  const globalSections = setCachedSections("beauty", sections, beautySignature);
  return applyUserOverlaysToSections(options.userId, "beauty", globalSections).map(
    (section) =>
      sanitizeHubSectionSources(section, {
        dropEmptyTrends: true,
        dropClientExcludedTrends: true,
      })
  );
}

export async function getBeautySkinBodySections(): Promise<HomeData> {
  const { getSectionData } = await import("@/lib/data");
  const sections: HomeData = [];
  for (const sectionId of BEAUTY_SKIN_BODY_SECTION_IDS) {
    const result = await getSectionData<HomeTrendSection>(
      sectionId,
      "beauty-skin-body"
    );
    if (result?.data) {
      sections.push(result.data);
    }
  }
  return sections;
}

export function invalidateHubSectionsCache(scope: HubCategory | "all" = "all"): void {
  if (scope === "home") {
    hubCache.delete("home");
    // Beauty depends on home image keys for cross-hub de-duplication.
    hubCache.delete("beauty");
    return;
  }
  if (scope === "beauty") {
    hubCache.delete("beauty");
    return;
  }

  hubCache.clear();
}
