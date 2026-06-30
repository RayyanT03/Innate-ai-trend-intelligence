import { getCachedResult, setCachedResult } from "@/lib/data";
import { buildHomeDeepDiveData } from "@/lib/home-deep-dive-builder";
import { buildBeautyDeepDiveData } from "@/lib/beauty-deep-dive-builder";
import {
  buildBeautyCategoryDeepDiveData,
  hasBeautyCategoryDeepDiveSlug,
} from "@/lib/beauty-category-deep-dive-builder";
import {
  buildHomeCategoryDeepDiveData,
  hasHomeCategoryDeepDiveSlug,
} from "@/lib/home-category-deep-dive-builder";
import {
  buildBeautyThemeDeepDiveData,
  buildHomeThemeDeepDiveData,
} from "@/lib/theme-deep-dive-builder";
import {
  runDeepDiveSourceQualityGateOrThrow,
  type DeepDiveSourceQualityGateResult,
} from "@/lib/deep-dive-source-quality-gate";
import type { DeepDiveBeautyData } from "@/types/deep-dive-beauty";
import type { DeepDiveHomeData } from "@/types/deep-dive-home";

type DeepDiveCategory = "home" | "beauty";
type DeepDivePayload = DeepDiveHomeData | DeepDiveBeautyData;

interface DeepDiveBuildResult {
  data: DeepDivePayload;
  promptHash: string;
  model: string;
}

async function buildHomeDeepDive(slug: string): Promise<DeepDiveBuildResult | null> {
  const themeBuilt = await buildHomeThemeDeepDiveData(slug);
  if (themeBuilt) {
    return {
      data: themeBuilt,
      promptHash: "home-theme-deep-dive-builder",
      model: "theme-deep-dive-layout",
    };
  }

  const categoryBuilt = await buildHomeCategoryDeepDiveData(slug);
  if (categoryBuilt) {
    return {
      data: categoryBuilt,
      promptHash: "home-category-deep-dive-builder",
      model: "citation-bounded-beauty-layout",
    };
  }
  if (await hasHomeCategoryDeepDiveSlug(slug)) {
    throw new Error(
      `No acceptable fresh/relevant deep-dive sources for home/${slug}`
    );
  }

  const built = await buildHomeDeepDiveData(slug);
  if (!built) {
    return null;
  }

  return {
    data: built,
    promptHash: "home-deep-dive-builder",
    model: "scraped-evidence-builder",
  };
}

async function buildBeautyDeepDive(slug: string): Promise<DeepDiveBuildResult | null> {
  const themeBuilt = await buildBeautyThemeDeepDiveData(slug);
  if (themeBuilt) {
    return {
      data: themeBuilt,
      promptHash: "beauty-theme-deep-dive-builder",
      model: "theme-deep-dive-layout",
    };
  }

  const categoryBuilt = await buildBeautyCategoryDeepDiveData(slug);
  if (categoryBuilt) {
    return {
      data: categoryBuilt,
      promptHash: "beauty-category-deep-dive-builder",
      model: "citation-bounded-beauty-layout",
    };
  }
  if (await hasBeautyCategoryDeepDiveSlug(slug)) {
    throw new Error(
      `No acceptable fresh/relevant deep-dive sources for beauty/${slug}`
    );
  }

  const built = await buildBeautyDeepDiveData(slug);
  if (!built) {
    return null;
  }

  return {
    data: built,
    promptHash: "beauty-deep-dive-builder",
    model: "scraped-evidence-builder",
  };
}

/**
 * Carry client-managed fields (currently uploaded photos) forward from the
 * existing cached deep dive onto freshly generated data, so regenerating a
 * deep dive never silently discards photos the client uploaded.
 */
export async function preserveManualDeepDiveFields<T extends DeepDivePayload>(
  category: DeepDiveCategory,
  slug: string,
  freshData: T
): Promise<T> {
  const existing = await getCachedResult<DeepDivePayload>(category, slug);
  const uploadedPhotos = existing?.data?.uploadedPhotos;
  if (uploadedPhotos && uploadedPhotos.photos?.length) {
    return { ...freshData, uploadedPhotos };
  }
  return freshData;
}

export async function buildDeepDiveForSlug(
  category: DeepDiveCategory,
  slug: string
): Promise<DeepDiveBuildResult | null> {
  if (category === "home") {
    return buildHomeDeepDive(slug);
  }
  return buildBeautyDeepDive(slug);
}

export async function generateAndCacheDeepDive(
  category: DeepDiveCategory,
  slug: string
): Promise<
  DeepDiveBuildResult & {
    version: string;
    sourceQuality: DeepDiveSourceQualityGateResult<DeepDivePayload>["report"];
  }
> {
  const built = await buildDeepDiveForSlug(category, slug);
  if (!built) {
    throw new Error(`No deep dive builder could resolve ${category}/${slug}`);
  }
  const sourceQuality = await runDeepDiveSourceQualityGateOrThrow({
    category,
    slug,
    payload: built.data,
    useLlm: true,
    fetchMissing: true,
  });

  const dataToCache = await preserveManualDeepDiveFields(
    category,
    slug,
    sourceQuality.data
  );

  const version = await setCachedResult(
    category,
    slug,
    dataToCache,
    built.promptHash,
    built.model
  );

  return {
    ...built,
    data: dataToCache,
    version,
    sourceQuality: sourceQuality.report,
  };
}
