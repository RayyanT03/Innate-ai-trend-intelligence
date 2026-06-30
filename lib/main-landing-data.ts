import type { HomeData, HomeTrend } from "@/types/home";
import {
  getBeautyHubSections,
  getBeautyHubSignature,
  getHomeHubSections,
  getHomeHubSignature,
} from "@/lib/hub-data";

const MAIN_LANDING_CACHE_TTL_MS = 60_000;
const DEFAULT_HOME_IMAGE_URL =
  "https://lh3.googleusercontent.com/aida-public/AB6AXuDnXNAU_d70WED-IEgBKCqx0cCj9N3te0-5sZ2MH__BQprpcflRU3bzxPRikuEmR3jC5aWFYXnO8qo7490ph9d7Hsb6bxVsz9XOWEMoawrlc412tpOaDVZBtvCnCKh-qcGnp6jNc8pZUepy8yy9Dqs4tCKB6w-EtJeyVWumbBnTtVh9dgLzaua_oikfUrIVq6T370xS0QGo_SG_pboLoIoIeL_97KNkUlyQ8C-AQn1dcYUfKjq2z0EiSey_Bq0AvGp8t1uyBgbm-cCO";
const DEFAULT_BEAUTY_IMAGE_URL =
  "https://lh3.googleusercontent.com/aida-public/AB6AXuAIRHRyCNLs61HFjBBONHXGom2wfn9KsUEqP2dDj7Bs_otz2I8v0WiEiSJVvNqXaxqZqRd3KG_Ec54TtrkbtEPE00xzcb-AMYGkp3SOJvXcYTZhX1fbDsNMGj1pNH_uxw6gIjsZwtX4J7Zb1CxxHv69HHFQLl_i-vnH9pXLic2utdBQ4Hkh-LV48fikl_Tk3i-EwInBVuOJ7oiDuwbSDBtRpP4iqdfpPYTuZIR2R7lOoQjyTnrOF3HbpkMTPiWKi0HLPyFe9LpssB-9";

export interface MainLandingImageSelection {
  imageUrl: string;
  imageAlt: string;
}

export interface MainLandingImageConfig {
  home: MainLandingImageSelection;
  beauty: MainLandingImageSelection;
  signature: string;
  resolvedAtUtc: string;
}

interface CachedMainLandingImageConfig {
  signature: string;
  expiresAt: number;
  config: MainLandingImageConfig;
}

let mainLandingCache: CachedMainLandingImageConfig | null = null;

function findFirstTrendWithImage(trends: HomeTrend[]): HomeTrend | null {
  for (const trend of trends) {
    if (trend.imageUrl) {
      return trend;
    }
  }
  return null;
}

export function resolveSustainedPrimaryImage(
  sections: HomeData,
  fallback: MainLandingImageSelection
): MainLandingImageSelection {
  const sustained = sections.find((section) => section.id === "sustained");
  if (sustained) {
    const firstTrend = sustained.trends[0];
    if (firstTrend?.imageUrl) {
      return {
        imageUrl: firstTrend.imageUrl,
        imageAlt: firstTrend.imageAlt || firstTrend.title || fallback.imageAlt,
      };
    }

    const firstSustainedWithImage = findFirstTrendWithImage(sustained.trends);
    if (firstSustainedWithImage) {
      return {
        imageUrl: firstSustainedWithImage.imageUrl,
        imageAlt:
          firstSustainedWithImage.imageAlt ||
          firstSustainedWithImage.title ||
          fallback.imageAlt,
      };
    }
  }

  for (const section of sections) {
    const trend = findFirstTrendWithImage(section.trends);
    if (trend) {
      return {
        imageUrl: trend.imageUrl,
        imageAlt: trend.imageAlt || trend.title || fallback.imageAlt,
      };
    }
  }

  return fallback;
}

export async function getMainLandingImageConfig(): Promise<MainLandingImageConfig> {
  const homeSignature = await getHomeHubSignature();
  const beautySignature = await getBeautyHubSignature(homeSignature);
  const signature = `${homeSignature}::${beautySignature}`;
  const now = Date.now();

  if (
    mainLandingCache &&
    mainLandingCache.signature === signature &&
    mainLandingCache.expiresAt > now
  ) {
    return { ...mainLandingCache.config };
  }

  const [homeSections, beautySections] = await Promise.all([
    getHomeHubSections(),
    getBeautyHubSections(),
  ]);

  const config: MainLandingImageConfig = {
    home: resolveSustainedPrimaryImage(homeSections, {
      imageUrl: DEFAULT_HOME_IMAGE_URL,
      imageAlt: "Home & Fragrance — candles and interiors",
    }),
    beauty: resolveSustainedPrimaryImage(beautySections, {
      imageUrl: DEFAULT_BEAUTY_IMAGE_URL,
      imageAlt: "Beauty — skincare and botanical products",
    }),
    signature,
    resolvedAtUtc: new Date().toISOString(),
  };

  mainLandingCache = {
    signature,
    expiresAt: now + MAIN_LANDING_CACHE_TTL_MS,
    config,
  };

  return { ...config };
}

export function invalidateMainLandingImageCache(): void {
  mainLandingCache = null;
}
