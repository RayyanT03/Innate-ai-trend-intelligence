import { notFound, redirect } from "next/navigation";
import DeepDiveHomeLayout from "@/components/deep-dive/home/DeepDiveHomeLayout";
import DeepDiveBeautyLayout from "@/components/deep-dive/beauty/DeepDiveBeautyLayout";
import DeepDiveEmptyState from "@/components/deep-dive/shared/DeepDiveEmptyState";
import {
  getDeepDiveData,
  getDeepDiveDataVersion,
  getDeepDiveGenerationState,
  SEED_MAP,
} from "@/lib/data";
import {
  enrichHomeMarketDynamicsCitations,
} from "@/lib/deep-dive-citations";
import { enrichHomeCitationCatalog } from "@/lib/home-deep-dive-utils";
import {
  hydrateBeautyDeepDiveImages,
  normalizeBeautyDeepDiveData,
} from "@/lib/beauty-deep-dive-builder";
import { enrichBeautyCitationCatalog } from "@/lib/beauty-deep-dive-utils";
import { getHubUserFromServerCookies } from "@/lib/hub-state/server-auth";
import {
  assessDeepDiveTargetPayloadSafety,
  detectStrongDeepDiveTemplateMarkers,
  type DeepDiveTargetSafetyCategory,
} from "@/lib/deep-dive-target-safety";
import type { DeepDiveHomeData } from "@/types/deep-dive-home";
import type { DeepDiveBeautyData } from "@/types/deep-dive-beauty";

interface DeepDivePageProps {
  params: Promise<{ category: string; slug: string }>;
  searchParams?: Promise<{ version?: string | string[] }>;
}

const VALID_CATEGORIES = ["home", "beauty"] as const;

export const dynamic = "force-dynamic";

/**
 * Convert a slug back to a display-quality trend name.
 * "biophilic-design" → "Biophilic Design"
 */
function deslugify(slug: string): string {
  return slug
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function isHomeBuilderPayload(data: DeepDiveHomeData): boolean {
  return Boolean(
    data.sectionGenerationMetadata?.proofPoints?.promptHash?.includes(
      "home-deep-dive-builder"
    )
  );
}

function isBeautyStyleDeepDivePayload(data: unknown): data is DeepDiveBeautyData {
  const candidate = data as Partial<DeepDiveBeautyData> | null;
  return Boolean(
    candidate &&
      typeof candidate === "object" &&
      candidate.keyProofPoints &&
      candidate.marketDynamics &&
      candidate.heroDescription
  );
}

function requestedVersionParam(
  searchParams: { version?: string | string[] } | undefined
): string | undefined {
  const raw = Array.isArray(searchParams?.version)
    ? searchParams?.version[0]
    : searchParams?.version;
  if (!raw) return undefined;
  return /^v\d+$/.test(raw) ? raw : undefined;
}

async function shouldBlockDeepDiveResult(input: {
  category: DeepDiveTargetSafetyCategory;
  slug: string;
  result: { data: unknown; version: string } | null;
  requestedVersion?: string;
}): Promise<boolean> {
  if (!input.result) return false;
  if (!input.requestedVersion) {
    return detectStrongDeepDiveTemplateMarkers(input.result.data).length > 0;
  }

  const safety = await assessDeepDiveTargetPayloadSafety({
    category: input.category,
    slug: input.slug,
    data: input.result.data,
    requirePromoted: Boolean(input.requestedVersion),
    requireReady: Boolean(input.requestedVersion),
    requireRealVisibleSources: Boolean(input.requestedVersion),
    blockStrongTemplateMarkers: true,
  });
  if (safety.strongTemplateMarkers.length > 0) return true;
  return Boolean(input.requestedVersion && !safety.safe);
}

export default async function DeepDivePage({ params, searchParams }: DeepDivePageProps) {
  const { category, slug } = await params;
  const requestedVersion = requestedVersionParam(
    searchParams ? await searchParams : undefined
  );

  if (!VALID_CATEGORIES.includes(category as typeof VALID_CATEGORIES[number])) {
    notFound();
  }
  const deepDiveCategory = category as DeepDiveTargetSafetyCategory;
  const redirectToHub = () => redirect(`/${deepDiveCategory}`);

  // Any signed-in hub user may upload/manage deep-dive photos.
  const isManager = Boolean(await getHubUserFromServerCookies());

  const seedFile = SEED_MAP[category]?.[slug];

  if (category === "home") {
    const generationState = await getDeepDiveGenerationState(category, slug);
    const result = requestedVersion
      ? await getDeepDiveDataVersion<DeepDiveHomeData | DeepDiveBeautyData>(
          category,
          slug,
          requestedVersion
        )
      : await getDeepDiveData<DeepDiveHomeData | DeepDiveBeautyData>(
          category,
          slug,
          seedFile
        );

    if (requestedVersion && !result) {
      redirectToHub();
    }
    if (
      await shouldBlockDeepDiveResult({
        category: deepDiveCategory,
        slug,
        result,
        requestedVersion,
      })
    ) {
      redirectToHub();
    }

    if (!result && generationState.status === "pending") {
      return (
        <DeepDiveEmptyState
          trendName={deslugify(slug)}
          category={category}
          slug={slug}
          status="pending"
          statusMessage="Deep Dive is Currently Being Generated. Please check back in a few minutes."
        />
      );
    }

    if (!result && generationState.status === "failed") {
      return (
        <DeepDiveEmptyState
          trendName={deslugify(slug)}
          category={category}
          slug={slug}
          status="failed"
          statusMessage={generationState.error || "The previous generation attempt failed."}
        />
      );
    }

    if (result && isBeautyStyleDeepDivePayload(result.data)) {
      return (
        <DeepDiveBeautyLayout
          data={await enrichBeautyCitationCatalog(result.data)}
          slug={slug}
          category="home"
          enableRegeneration={false}
          isManager={isManager}
          activeVersion={result.version}
        />
      );
    }

    if (!result) {
      return (
        <DeepDiveEmptyState
          trendName={deslugify(slug)}
          category={category}
          slug={slug}
        />
      );
    }

    if (!isHomeBuilderPayload(result.data as DeepDiveHomeData)) {
      return (
        <DeepDiveEmptyState
          trendName={deslugify(slug)}
          category={category}
          slug={slug}
          status="failed"
          statusMessage="The saved deep dive needs to be regenerated for the current profile layout."
        />
      );
    }

    return (
      isBeautyStyleDeepDivePayload(result.data) ? (
        <DeepDiveBeautyLayout
          data={await enrichBeautyCitationCatalog(result.data)}
          slug={slug}
          category="home"
          enableRegeneration={false}
          isManager={isManager}
          activeVersion={result.version}
        />
      ) : (
        <DeepDiveHomeLayout
          data={await enrichHomeCitationCatalog(
            enrichHomeMarketDynamicsCitations(result.data as DeepDiveHomeData)
          )}
          slug={slug}
          isManager={isManager}
          activeVersion={result.version}
        />
      )
    );
  }

  if (category === "beauty") {
    const generationState = await getDeepDiveGenerationState(category, slug);
    const result = requestedVersion
      ? await getDeepDiveDataVersion<DeepDiveBeautyData>(
          category,
          slug,
          requestedVersion
        )
      : await getDeepDiveData<DeepDiveBeautyData>(category, slug, seedFile);
    if (requestedVersion && !result) {
      redirectToHub();
    }
    if (
      await shouldBlockDeepDiveResult({
        category: deepDiveCategory,
        slug,
        result,
        requestedVersion,
      })
    ) {
      redirectToHub();
    }
    if (!result && generationState.status === "pending") {
      return (
        <DeepDiveEmptyState
          trendName={deslugify(slug)}
          category={category}
          slug={slug}
          status="pending"
          statusMessage="Deep Dive is Currently Being Generated. Please check back in a few minutes."
        />
      );
    }
    if (!result && generationState.status === "failed") {
      return (
        <DeepDiveEmptyState
          trendName={deslugify(slug)}
          category={category}
          slug={slug}
          status="failed"
          statusMessage={generationState.error || "The previous generation attempt failed."}
        />
      );
    }
    if (!result) {
      return (
        <DeepDiveEmptyState
          trendName={deslugify(slug)}
          category={category}
          slug={slug}
        />
      );
    }

    return (
      <DeepDiveBeautyLayout
        data={await enrichBeautyCitationCatalog(
          await hydrateBeautyDeepDiveImages(
            normalizeBeautyDeepDiveData(result.data, slug)
          )
        )}
        slug={slug}
        isManager={isManager}
        activeVersion={result.version}
      />
    );
  }

  notFound();
}
