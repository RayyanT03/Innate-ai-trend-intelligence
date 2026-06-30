import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getCachedResult,
  getSectionData,
  hashPrompt,
  loadSeedData,
  setSectionData,
  getCardPool,
  setCardPool,
} from "@/lib/data";
import type { HomeData, HomeTrendSection } from "@/types/home";
import {
  getSectionCoverageIssues,
  getTrendCoverageIssues,
  repairTrendCoverage,
  sourceImagesForTrends,
} from "@/lib/image-sourcing";
import { verifySourcesForSection } from "@/lib/source-verification";
import { invalidateHubSectionsCache } from "@/lib/hub-data";
import { verifyTrendImagesForVisibility } from "@/lib/image-quality-visible-gate";
import { requireHubAdminOrInternalJob } from "@/lib/internal-route-auth";

const SECTION_IDS = [
  "sustained",
  "emerging",
  "point-in-time",
  "mindset",
  "retailer",
] as const;

const RequestSchema = z.object({
  sectionId: z.enum(SECTION_IDS),
  verifySources: z.boolean().optional().default(false),
});

async function getActiveSection(sectionId: (typeof SECTION_IDS)[number]) {
  const currentSection = await getSectionData<HomeTrendSection>(sectionId);
  if (currentSection?.data) {
    return currentSection.data;
  }

  const dashboardCache = await getCachedResult<HomeData>("home-overview", "latest");
  const dashboardSection = dashboardCache?.data?.find(
    (section) => section.id === sectionId
  );
  if (dashboardSection) {
    return dashboardSection;
  }

  const seedData = await loadSeedData<HomeData>("home-trends.json");
  return seedData.find((section) => section.id === sectionId) || null;
}

export async function POST(request: NextRequest) {
  const authError = requireHubAdminOrInternalJob(request);
  if (authError) return authError;

  try {
    const body = await request.json();
    const parsed = RequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request",
          issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
        },
        { status: 400 }
      );
    }

    const { sectionId, verifySources } = parsed.data;
    const activeSection = await getActiveSection(sectionId);
    if (!activeSection) {
      return NextResponse.json(
        { error: `Could not resolve active section: ${sectionId}` },
        { status: 404 }
      );
    }

    let remediated: HomeTrendSection = {
      ...activeSection,
      trends: [...activeSection.trends],
    };

    if (verifySources) {
      try {
        remediated = await verifySourcesForSection(remediated);
      } catch (error) {
        console.error("remediate-section verifySourcesForSection failed:", error);
      }
    }

    const remediateCacheUpdates: Record<string, import("@/types/home").CachedImageQualityVerdict> = {};
    const remediateExistingPool = await getCardPool(sectionId, "home-overview");
    remediated.trends = await sourceImagesForTrends(remediated.trends, "home", {
      sectionId,
      cache: remediateExistingPool?.imageQualityCache,
      onCardVerified: (_trend, result) => {
        Object.assign(remediateCacheUpdates, result.cacheUpdates);
      },
    });
    if (remediateExistingPool && Object.keys(remediateCacheUpdates).length > 0) {
      remediateExistingPool.imageQualityCache = {
        ...(remediateExistingPool.imageQualityCache ?? {}),
        ...remediateCacheUpdates,
      };
      await setCardPool(sectionId, remediateExistingPool, "home-overview");
    }
    remediated.trends = await Promise.all(
      remediated.trends.map((trend) => repairTrendCoverage(trend))
    );
    const remediateVisibilityPool = await getCardPool(sectionId, "home-overview");
    const remediateVisibilityGate = await verifyTrendImagesForVisibility(
      remediated.trends,
      {
        hub: "home",
        sectionId,
        cache: remediateVisibilityPool?.imageQualityCache,
      }
    );
    remediated.trends = remediateVisibilityGate.trends;
    if (
      remediateVisibilityPool &&
      Object.keys(remediateVisibilityGate.cacheUpdates).length > 0
    ) {
      remediateVisibilityPool.imageQualityCache = remediateVisibilityGate.cache;
      await setCardPool(sectionId, remediateVisibilityPool, "home-overview");
    }

    const trendIssues = (
      await Promise.all(
        remediated.trends.map(async (trend) => ({
          title: trend.title,
          issues: await getTrendCoverageIssues(trend),
        }))
      )
    ).filter((item) => item.issues.length > 0);
    const sectionIssues = getSectionCoverageIssues(remediated.trends);

    const promptHash = hashPrompt(
      `remediate-section:${sectionId}:${new Date().toISOString()}`
    );
    const version = await setSectionData(
      sectionId,
      remediated,
      promptHash,
      "remediation-source-diversity"
    );
    invalidateHubSectionsCache("home");

    return NextResponse.json({
      success: trendIssues.length === 0 && sectionIssues.length === 0,
      data: remediated,
      version,
      issues: [
        ...sectionIssues.map((issue) => `section: ${issue}`),
        ...trendIssues.map((item) => `${item.title}: ${item.issues.join("; ")}`),
      ],
    });
  } catch (error) {
    console.error("remediate-section error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json(
      { error: `remediate-section failed: ${message}` },
      { status: 500 }
    );
  }
}
