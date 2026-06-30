import { NextRequest, NextResponse } from "next/server";
import { getPromptConfig, renderPrompt } from "@/lib/prompts";
import { generateStructuredJSON } from "@/lib/openai";
import { setCachedResult, hashPrompt, loadSeedData, replaceImageUrls, getCardPool, setCardPool } from "@/lib/data";
import { getSourceList } from "@/lib/sources";
import {
  getSectionCoverageIssues,
  getTrendCoverageIssues,
  sourceImagesForTrends,
} from "@/lib/image-sourcing";
import { HomeOverviewDataSchema } from "@/lib/schemas/home-overview";
import { invalidateHubSectionsCache } from "@/lib/hub-data";
import { verifyTrendImagesForVisibility } from "@/lib/image-quality-visible-gate";
import { requireHubAdminOrInternalJob } from "@/lib/internal-route-auth";
import type { HomeData } from "@/types/home";

const COMPETITOR_RETAILERS = [
  "Zara Home",
  "Anthropologie",
  "West Elm",
  "Liberty London",
  "H&M Home",
  "Arket",
  "Oliver Bonas",
  "Wolf & Badger",
  "Sezane",
  "Mango",
] as const;

const CLIENT_RETAILER_PATTERNS = [
  /\bM&S\b/i,
  /\bMarks\s*&\s*Spencer\b/i,
  /\bMarks and Spencer\b/i,
  /\bTesco\b/i,
  /\bNext\b/,
  /next\.co\.uk/i,
];

function getRetailerCompetitorIssues(
  section: HomeData[number]
): string[] {
  if (section.id !== "retailer") {
    return [];
  }

  const issues: string[] = [];
  const competitorMentions = new Set<string>();

  for (const trend of section.trends) {
    const fields = [
      trend.title,
      trend.description,
      trend.quote,
      trend.status,
      trend.whyItMatters,
      trend.notesForDeepDive,
      ...(trend.retailerLens || []).flatMap((lens) => [lens.retailer, lens.angle]),
      ...(trend.proofSummary || []).flatMap((proof) => [
        proof.claim,
        proof.source,
        proof.type,
      ]),
    ]
      .filter((value): value is string => typeof value === "string")
      .join(" ");

    if (CLIENT_RETAILER_PATTERNS.some((pattern) => pattern.test(fields))) {
      issues.push(
        `retailer trend "${trend.title}" references the brand's retailers (M&S/Next/Tesco); focus on competitors`
      );
    }

    const normalized = fields.toLowerCase();
    const mentionedCompetitors = COMPETITOR_RETAILERS.filter((retailer) =>
      normalized.includes(retailer.toLowerCase())
    );
    mentionedCompetitors.forEach((retailer) => competitorMentions.add(retailer));

    if (mentionedCompetitors.length === 0) {
      issues.push(
        `retailer trend "${trend.title}" must reference at least one competitor retailer from the approved list`
      );
    }
  }

  if (competitorMentions.size < 4) {
    issues.push(
      `retailer section must reference at least 4 unique competitor retailers (found ${competitorMentions.size})`
    );
  }

  return issues;
}

export async function POST(request: NextRequest) {
  const authError = requireHubAdminOrInternalJob(request);
  if (authError) return authError;

  try {
    const promptConfig = await getPromptConfig("home-overview");
    const sourceList = await getSourceList("home");

    const systemPrompt = renderPrompt(promptConfig.systemPrompt, {
      sourceList,
    });
    const userPrompt = promptConfig.userPromptTemplate;
    const promptHash = hashPrompt(systemPrompt + userPrompt);

    const rawData = await generateStructuredJSON({
      model: promptConfig.model,
      temperature: promptConfig.temperature,
      systemPrompt,
      userPrompt,
      maxTokens: 16000,
    });

    // OpenAI JSON mode always returns an object, but our schema expects an array.
    // Extract the array from the wrapper object.
    let dataToValidate = rawData;
    if (!Array.isArray(rawData) && typeof rawData === "object" && rawData !== null) {
      const obj = rawData as Record<string, unknown>;

      // 1. Look for a known wrapper key containing the array
      const arrayValue = obj.sections ?? obj.data ?? obj.trends;
      if (Array.isArray(arrayValue)) {
        dataToValidate = arrayValue;
      } else {
        // 2. Find any top-level value that is an array
        const anyArray = Object.values(obj).find((v) => Array.isArray(v));
        if (anyArray) {
          dataToValidate = anyArray;
        } else {
          // 3. LLM used section IDs as keys (e.g. { "sustained": {...}, "emerging": {...} })
          //    Collect all object values that look like sections into an array
          const sectionValues = Object.values(obj).filter(
            (v) => typeof v === "object" && v !== null && "id" in (v as Record<string, unknown>) && "trends" in (v as Record<string, unknown>)
          );
          if (sectionValues.length > 0) {
            dataToValidate = sectionValues;
          }
        }
      }
    }

    // Validate with Zod schema
    const parseResult = HomeOverviewDataSchema.safeParse(dataToValidate);

    if (!parseResult.success) {
      console.error("Home overview schema validation failed:", parseResult.error.issues);
      return NextResponse.json(
        {
          error: "LLM output failed schema validation",
          issues: parseResult.error.issues.map(
            (i) => `${i.path.join(".")}: ${i.message}`
          ),
        },
        { status: 422 }
      );
    }

    // Source real images from cited sources via Perplexity
    let finalData = parseResult.data as HomeData;
    try {
      for (let i = 0; i < finalData.length; i++) {
        const sectionId = finalData[i].id;
        const fullHubCacheUpdates: Record<string, import("@/types/home").CachedImageQualityVerdict> = {};
        const fullHubExistingPool = await getCardPool(sectionId, "home-overview");
        finalData[i].trends = await sourceImagesForTrends(finalData[i].trends, "home", {
          sectionId,
          cache: fullHubExistingPool?.imageQualityCache,
          onCardVerified: (_trend, result) => {
            Object.assign(fullHubCacheUpdates, result.cacheUpdates);
          },
        });
        if (fullHubExistingPool && Object.keys(fullHubCacheUpdates).length > 0) {
          fullHubExistingPool.imageQualityCache = {
            ...(fullHubExistingPool.imageQualityCache ?? {}),
            ...fullHubCacheUpdates,
          };
          await setCardPool(sectionId, fullHubExistingPool, "home-overview");
        }
      }
    } catch (error) {
      console.error("Image sourcing failed, falling back to seed:", error);
      try {
        const seedData = await loadSeedData<HomeData>("home-trends.json");
        finalData = replaceImageUrls(finalData, seedData) as HomeData;
    } catch {
        // Keep placeholder URLs if all fallbacks fail
      }
    }

    for (let i = 0; i < finalData.length; i++) {
      const sectionId = finalData[i].id;
      const visibilityPool = await getCardPool(sectionId, "home-overview");
      const visibilityGate = await verifyTrendImagesForVisibility(
        finalData[i].trends,
        {
          hub: "home",
          sectionId,
          cache: visibilityPool?.imageQualityCache,
        }
      );
      finalData[i].trends = visibilityGate.trends;
      if (
        visibilityPool &&
        Object.keys(visibilityGate.cacheUpdates).length > 0
      ) {
        visibilityPool.imageQualityCache = visibilityGate.cache;
        await setCardPool(sectionId, visibilityPool, "home-overview");
      }
    }

    const coverageIssues: string[] = [];
    for (const section of finalData) {
      const sectionIssues = getSectionCoverageIssues(section.trends);
      if (section.id === "retailer") {
        sectionIssues.push(...getRetailerCompetitorIssues(section));
      }
      for (const issue of sectionIssues) {
        coverageIssues.push(`${section.id}: ${issue}`);
      }

      for (const trend of section.trends) {
        const issues = await getTrendCoverageIssues(trend);
        if (issues.length > 0) {
          coverageIssues.push(`${section.id}/${trend.title}: ${issues.join("; ")}`);
        }
      }
    }

    if (coverageIssues.length > 0) {
      return NextResponse.json(
        {
          error: "Generated dashboard failed source integrity checks",
          issues: coverageIssues,
        },
        { status: 422 }
      );
    }

    const version = await setCachedResult(
      "home-overview",
      "latest",
      finalData,
      promptHash,
      promptConfig.model
    );
    invalidateHubSectionsCache("home");

    return NextResponse.json({
      success: true,
      data: finalData,
      source: "generated",
      model: promptConfig.model,
      promptHash,
      version,
    });
  } catch (error) {
    console.error("Home overview generation error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json(
      { error: `Generation failed: ${message}` },
      { status: 500 }
    );
  }
}
