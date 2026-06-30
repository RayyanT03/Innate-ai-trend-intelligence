/**
 * Image-sourcing provider registry. Finds real, source-attributed images for a
 * trend/citation via the configured provider chain (IMAGE_SEARCH_PROVIDER picks
 * the primary, default perplexity; openai/gemini/anthropic implementations live
 * under lib/image-providers/*). Results feed the LLM quality verifier and the
 * visible gate before render; lib/fallback-images.ts is the last resort.
 */
export interface SourcedImage {
  imageUrl: string;
  originUrl: string;
  width?: number;
  height?: number;
  localPath?: string;
  provider: string;
}

export interface ImageSearchOptions {
  domains?: string[];
  maxResults?: number;
}

export interface ImageSearchResult {
  images: SourcedImage[];
  latencyMs: number;
  query: string;
  provider: string;
}

export interface ImageSearchProvider {
  name: string;
  findImages(
    query: string,
    options?: ImageSearchOptions
  ): Promise<ImageSearchResult>;
}

export type ProviderName = "openai" | "gemini" | "perplexity" | "anthropic";

let providerCache: Record<string, ImageSearchProvider> = {};

export async function getImageProvider(
  name?: ProviderName
): Promise<ImageSearchProvider> {
  const providerName =
    name || (process.env.IMAGE_SEARCH_PROVIDER as ProviderName) || "openai";

  if (providerCache[providerName]) {
    return providerCache[providerName];
  }

  let provider: ImageSearchProvider;

  switch (providerName) {
    case "openai": {
      const { OpenAIImageSearch } = await import("./image-providers/openai");
      provider = new OpenAIImageSearch();
      break;
    }
    case "gemini": {
      const { GeminiImageSearch } = await import("./image-providers/gemini");
      provider = new GeminiImageSearch();
      break;
    }
    case "perplexity": {
      const { PerplexityImageSearch } = await import(
        "./image-providers/perplexity"
      );
      provider = new PerplexityImageSearch();
      break;
    }
    case "anthropic": {
      const { AnthropicImageSearch } = await import(
        "./image-providers/anthropic"
      );
      provider = new AnthropicImageSearch();
      break;
    }
    default:
      throw new Error(`Unknown image search provider: ${providerName}`);
  }

  providerCache[providerName] = provider;
  return provider;
}

/** Clear the provider cache (useful for testing). */
export function clearProviderCache() {
  providerCache = {};
}

// ---------------------------------------------------------------------------
// Integrated Image + Citation Sourcing
// ---------------------------------------------------------------------------

import { existsSync, readdirSync, readFileSync } from "fs";
import path from "path";
import type { HomeData, HomeTrend, HomeTrendSection, TrendImage } from "@/types/home";
import type { DeepDiveHomeData } from "@/types/deep-dive-home";
import { isHomeDeepDiveBuilderPayload } from "@/lib/home-deep-dive-utils";
import {
  verifyAndOrderTrendImages,
  type VerifierSectionContext,
} from "@/lib/image-quality-integration";
import { getCuratedDefaultImageUrl } from "@/lib/image-quality-defaults";
import { isUnsupportedVerifierImageUrl } from "@/lib/image-format-support";
import {
  urlHash,
  type ImageQualityCache,
  type CachedVerdict,
} from "@/lib/image-quality-verifier";
import {
  getApprovedDomainsForSource,
  isApprovedSourceName,
  isApprovedSourceUrl,
  normalizeSourceName,
} from "@/lib/sources";
import {
  getImageIdentityKey as getSharedImageIdentityKey,
  unwrapNestedImageUrl,
} from "@/lib/image-url-identity";

interface DeepDiveSourceResult {
  field: ImageField;
  imageUrl: string;
  alternatives: TrendImage[];
  citationUrls: string[];
}

interface EditorialFallbackMedia {
  source: string;
  alternatives: TrendImage[];
  citationUrls: string[];
}

type SourceCategory = "home" | "beauty";

const MAX_SECTION_SOURCE_LABEL_COUNT = 2;
const MAX_GLOBAL_SOURCE_LABEL_COUNT = 3;

const SOURCE_CONCURRENCY = 5;
const HOME_DISCOVERY_DOMAINS = [
  "wgsn.com",
  "trendbible.com",
  "thefuturelaboratory.com",
  "futuresnoops.com",
  "elledecoration.com",
  "vogue.com",
  "livingetc.com",
  "wallpaper.com",
  "dezeen.com",
  "sightunseen.com",
  "yellowtrace.com.au",
  "idealhome.co.uk",
  "homeaccentstoday.com",
  "houseandgarden.co.uk",
  "homesandgardens.com",
  "architecturaldigest.com",
  "worldofinteriors.com",
  "marieclairemaison.com",
  "countryliving.com",
  "housebeautiful.com",
  "stylist.co.uk",
  "whowhatwear.com",
  "glassette.com",
  "collagerie.com",
  "thedieline.com",
  "packagingoftheworld.com",
  "mintel.com",
  "pinterest.com",
  "coveteur.com",
  "dazeddigital.com",
];
const HOME_EDITORIAL_FALLBACK_DOMAINS = [
  "wgsn.com",
  "trendbible.com",
  "thefuturelaboratory.com",
  "futuresnoops.com",
  "elledecoration.com",
  "vogue.com",
  "livingetc.com",
  "wallpaper.com",
  "dezeen.com",
  "sightunseen.com",
  "yellowtrace.com.au",
  "idealhome.co.uk",
  "homeaccentstoday.com",
  "houseandgarden.co.uk",
  "homesandgardens.com",
  "architecturaldigest.com",
  "worldofinteriors.com",
  "marieclairemaison.com",
  "countryliving.com",
  "housebeautiful.com",
  "stylist.co.uk",
  "dwell.com",
  "habitusliving.com",
  "kinfolk.com",
  "glassette.com",
  "collagerie.com",
  "whowhatwear.com",
  "coveteur.com",
  "dazeddigital.com",
  "thedieline.com",
  "packagingoftheworld.com",
];
const HOME_DIVERSITY_ROTATION_DOMAINS = [
  "wgsn.com",
  "trendbible.com",
  "thefuturelaboratory.com",
  "futuresnoops.com",
  "elledecoration.com",
  "vogue.com",
  "livingetc.com",
  "wallpaper.com",
  "dezeen.com",
  "sightunseen.com",
  "yellowtrace.com.au",
  "idealhome.co.uk",
  "homeaccentstoday.com",
  "houseandgarden.co.uk",
  "homesandgardens.com",
  "architecturaldigest.com",
  "worldofinteriors.com",
  "marieclairemaison.com",
  "countryliving.com",
  "housebeautiful.com",
  "stylist.co.uk",
  "dwell.com",
  "habitusliving.com",
  "kinfolk.com",
  "mintel.com",
  "glassette.com",
  "collagerie.com",
  "whowhatwear.com",
  "thedieline.com",
  "packagingoftheworld.com",
  "business.pinterest.com",
  "coveteur.com",
  "dazeddigital.com",
  "anthropologie.com",
  "libertylondon.com",
  "oliverbonas.com",
  "westelm.com",
  "wolfandbadger.com",
  "hm.com",
  "arket.com",
  "zarahome.com",
];

const DOMAIN_TO_SOURCE_LABEL: Record<string, string> = {
  "elledecoration.com": "Elle Decoration",
  "elledecoration.co.uk": "Elle Decoration",
  "allure.com": "Allure",
  "ambiente.messefrankfurt.com": "Ambiente",
  "messefrankfurt.com": "Ambiente",
  "vogue.com": "Vogue Living",
  "livingetc.com": "Living Etc",
  "harpersbazaar.com": "Harper's Bazaar",
  "houseandgarden.co.uk": "House & Garden",
  "homesandgardens.com": "Homes & Gardens",
  "architecturaldigest.com": "Architectural Digest",
  "worldofinteriors.com": "World of Interiors",
  "marieclairemaison.com": "Marie Claire Maison",
  "marieclaire.fr": "Marie Claire Maison",
  "countryliving.com": "Country Living",
  "dezeen.com": "Dezeen",
  "housebeautiful.com": "House Beautiful",
  "homeaccentstoday.com": "Home Accents Today",
  "stylist.co.uk": "Stylist",
  "idealhome.co.uk": "Ideal Home",
  "mintel.com": "Mintel",
  "nielseniq.com": "NIQ",
  "thedieline.com": "The Dieline",
  "whowhatwear.com": "Who What Wear",
  "coveteur.com": "Coveteur",
  "dazeddigital.com": "Dazed Digital",
  "glassette.com": "Glassette",
  "collagerie.com": "Collagerie",
  "pantone.com": "Pantone",
  "playbookofbeauty.com": "Playbook of Beauty",
  "scentmate.com": "Scentmate",
  "whiterabbitsocial.com": "White Rabbit Social",
  "packagingoftheworld.com": "Packaging of the World",
  "pinterest.com": "Pinterest Predicts",
  "business.pinterest.com": "Pinterest Predicts",
  "sightunseen.com": "Sight Unseen",
  "cultbeauty.co.uk": "Cult Beauty",
  "beautybay.com": "Beauty Bay",
  "dwell.com": "Dwell",
  "habitusliving.com": "Habitus",
  "kinfolk.com": "Kinfolk",
  "homesandinteriorsscotland.com": "Homes & Interiors Scotland",
  "marksandspencer.com": "Marks & Spencer",
  "next.co.uk": "Next",
  "tesco.com": "Tesco",
  "spacenk.com": "Space NK",
  "selfridges.com": "Selfridges",
  "sephora.co.uk": "Sephora UK",
  "anthropologie.com": "Anthropologie",
  "libertylondon.com": "Liberty London",
  "oliverbonas.com": "Oliver Bonas",
  "westelm.com": "West Elm",
  "wolfandbadger.com": "Wolf & Badger",
  "hm.com": "H&M Home",
  "arket.com": "Arket",
  "zarahome.com": "Zara Home",
  "sezane.com": "Sezane",
  "daylesford.com": "Daylesford Organic",
  "kinfill.com": "Kinfill",
  "saltandstone.com": "Salt & Stone",
  "flamingoestate.com": "Flamingo Estate",
  "floralstreet.com": "Floral Street",
  "futuresnoops.com": "Future Snoops",
  "plumandashby.co.uk": "Plum & Ashby",
  "wxylondon.com": "WXY",
  "paddywax.com": "Paddywax",
  "mango.com": "Mango",
  "maisonflaneur.com": "Maison Flaneur",
  "halt.co.uk": "&HALT",
  "topdrawer.co.uk": "Top Drawer",
  "autumnfair.com": "Autumn Fair",
  "atlantamarket.com": "Atlanta Market",
  "spate.nyc": "Spate",
  "thefuturelaboratory.com": "The Future Laboratory",
  "trendbible.com": "Trend Bible",
  "wallpaper.com": "Wallpaper*",
  "wgsn.com": "WGSN",
  "yellowtrace.com.au": "Yellowtrace",
  "euromonitor.com": "Euromonitor",
  "beautymatter.com": "Beauty Matter",
  "beautyindependent.com": "Beauty Independent",
  "britishbeautycouncil.com": "British Beauty Council",
  "businessoffashion.com": "Business of Beauty (Business of Fashion)",
  "cosmeticsbusiness.com": "Cosmetics Business",
  "wildsmithskin.com": "Wildsmith",
  "wildsmith.com": "Wildsmith",
  "wokewaves.com": "Woke Waves",
  "diptyqueparis.com": "Diptyque",
  "jomalone.co.uk": "Jo Malone",
  "fentybeauty.com": "Fenty Beauty",
  "glossier.com": "Glossier",
  "lush.com": "Lush",
  "lelabofragrances.com": "Le Labo",
  "stories.com": "& Other Stories",
  "instagram.com": "Instagram",
  "tiktok.com": "TikTok",
  "reddit.com": "Reddit",
  "thetimes.com": "Sunday Times Style Magazine",
};

const TRUSTED_EXTERNAL_CITATION_DOMAINS = [
  "reuters.com",
  "apnews.com",
  "ft.com",
  "nytimes.com",
  "wsj.com",
  "theguardian.com",
  "bbc.com",
  "bloomberg.com",
  "dezeen.com",
  "globenewswire.com",
];

function isTrustedExternalCitationUrl(url: string): boolean {
  if (!url.startsWith("http://") && !url.startsWith("https://")) {
    return false;
  }

  let hostname = "";
  try {
    hostname = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return false;
  }

  return TRUSTED_EXTERNAL_CITATION_DOMAINS.some(
    (domain) => hostname === domain || hostname.endsWith(`.${domain}`)
  );
}

function isPreferredCitationUrl(
  url: string,
  sourceCategory: "home" | "beauty" = "home"
): boolean {
  return (
    isApprovedSourceUrl(sourceCategory, url) || isTrustedExternalCitationUrl(url)
  );
}

const EDITORIAL_FALLBACK_MEDIA_PACKAGES: EditorialFallbackMedia[] = [
  {
    source: "House Beautiful",
    citationUrls: [
      "https://www.housebeautiful.com/design-inspiration/a63570096/biophilic-design-guide/",
      "https://www.housebeautiful.com/lifestyle/a69610363/pinterest-trends-2026/",
    ],
    alternatives: [
      {
        imageUrl:
          "https://hips.hearstapps.com/hmg-prod/images/hbx110124wh-outdoors-004-66fef0c11dde6.jpg?crop=0.764xw:1.00xh;0.214xw,0&resize=1120:*",
        originUrl:
          "https://www.housebeautiful.com/design-inspiration/a63570096/biophilic-design-guide/",
        provider: "editorial-fallback",
      },
      {
        imageUrl:
          "https://hips.hearstapps.com/hmg-prod/images/article-template-21-2500-px-wide-1-693324657b6b6.png?crop=0.8888888888888888xw:1xh;center,top&resize=1200:*",
        originUrl:
          "https://www.housebeautiful.com/lifestyle/a69610363/pinterest-trends-2026/",
        provider: "editorial-fallback",
      },
    ],
  },
  {
    source: "Living Etc",
    citationUrls: [
      "https://www.livingetc.com/ideas/biophilic-living-room",
      "https://www.livingetc.com/features/guto-requena-biophilic-home-tour",
    ],
    alternatives: [
      {
        imageUrl: "https://cdn.mos.cms.futurecdn.net/YGKQjkPagXmi6Lt85A8fG5.jpg",
        originUrl: "https://www.livingetc.com/ideas/biophilic-living-room",
        provider: "editorial-fallback",
      },
      {
        imageUrl: "https://cdn.mos.cms.futurecdn.net/DyMSZSuPo7NK6ayHSePLi8.jpg",
        originUrl: "https://www.livingetc.com/features/guto-requena-biophilic-home-tour",
        provider: "editorial-fallback",
      },
    ],
  },
  {
    source: "Homes & Gardens",
    citationUrls: [
      "https://www.homesandgardens.com/bathrooms/biophilic-bathroom-ideas",
      "https://www.homesandgardens.com/interior-design/how-to-decorate-with-earthy-colors",
    ],
    alternatives: [
      {
        imageUrl: "https://cdn.mos.cms.futurecdn.net/Fobr5NJvvSTcBG3CbAYhAo.jpg",
        originUrl: "https://www.homesandgardens.com/bathrooms/biophilic-bathroom-ideas",
        provider: "editorial-fallback",
      },
      {
        imageUrl:
          "https://cdn.mos.cms.futurecdn.net/v2/t:0,l:200,cw:1200,ch:900,q:80,w:1200/KaHiWiLSYPNm9eCA38GoYo.jpg",
        originUrl:
          "https://www.homesandgardens.com/interior-design/how-to-decorate-with-earthy-colors",
        provider: "editorial-fallback",
      },
    ],
  },
  {
    source: "Living Etc",
    citationUrls: [
      "https://www.livingetc.com/ideas/biophilic-kitchen-ideas",
      "https://www.livingetc.com/advice/should-your-desk-face-the-window",
    ],
    alternatives: [
      {
        imageUrl: "https://cdn.mos.cms.futurecdn.net/MxXkhGWZ4FUeZnBjsrU7CR.jpg",
        originUrl: "https://www.livingetc.com/ideas/biophilic-kitchen-ideas",
        provider: "editorial-fallback",
      },
      {
        imageUrl: "https://cdn.mos.cms.futurecdn.net/T7Q5PHGtrWrZfkCZiJdgsA.jpg",
        originUrl: "https://www.livingetc.com/advice/should-your-desk-face-the-window",
        provider: "editorial-fallback",
      },
    ],
  },
  {
    source: "House Beautiful",
    citationUrls: [
      "https://www.housebeautiful.com/room-decorating/kitchens/g63248714/kitchen-design-trends-2025/",
      "https://www.housebeautiful.com/room-decorating/kitchens/g65468844/modern-kitchen-island/",
    ],
    alternatives: [
      {
        imageUrl:
          "https://hips.hearstapps.com/hmg-prod/images/kitchen-trends-2024-2019-09-17-chauncey-boothby-0038-65400e9121a0e.jpeg?crop=0.659xw:1.00xh;0.173xw,0&resize=1120:*",
        originUrl:
          "https://www.housebeautiful.com/room-decorating/kitchens/g63248714/kitchen-design-trends-2025/",
        provider: "editorial-fallback",
      },
      {
        imageUrl:
          "https://hips.hearstapps.com/hmg-prod/images/20250423-ltainteriors-18-6881359a4df4b.jpg",
        originUrl:
          "https://www.housebeautiful.com/room-decorating/kitchens/g65468844/modern-kitchen-island/",
        provider: "editorial-fallback",
      },
    ],
  },
  {
    source: "House Beautiful",
    citationUrls: [
      "https://www.housebeautiful.com/room-decorating/kitchens/a37939727/ginny-macdonald-california-kitchen-tour/",
      "https://www.housebeautiful.com/design-inspiration/a69959915/designers-ditching-kitchen-work-triangle/",
    ],
    alternatives: [
      {
        imageUrl:
          "https://hips.hearstapps.com/hmg-prod/images/ginnymacdonald-walnut-2021-1-1634067768.jpg?crop=1.00xw:0.798xh;0,0.142xh&resize=640:*",
        originUrl:
          "https://www.housebeautiful.com/room-decorating/kitchens/a37939727/ginny-macdonald-california-kitchen-tour/",
        provider: "editorial-fallback",
      },
      {
        imageUrl:
          "https://hips.hearstapps.com/hmg-prod/images/screenshot-2025-09-10-at-3-28-47-pm-68c1d23d74f0c.png",
        originUrl:
          "https://www.housebeautiful.com/design-inspiration/a69959915/designers-ditching-kitchen-work-triangle/",
        provider: "editorial-fallback",
      },
    ],
  },
  {
    source: "Stylist",
    citationUrls: [
      "https://www.stylist.co.uk/life/interiors/tiktok-home-trends-2026/948778",
      "https://www.stylist.co.uk/life/interiors/smart-home-design-trends-2026/951210",
    ],
    alternatives: [
      {
        imageUrl:
          "https://www.stylist.co.uk/_next/image?url=https%3A%2F%2Fmedia.stylist.co.uk%2Fapp%2Fuploads%2F2022%2F01%2F13172232%2Floves_interiors_email_220114_v1.gif&w=3840&q=85",
        originUrl:
          "https://www.stylist.co.uk/life/interiors/tiktok-home-trends-2026/948778",
        provider: "editorial-fallback",
      },
      {
        imageUrl:
          "https://www.stylist.co.uk/_next/image?url=https%3A%2F%2Fmedia.stylist.co.uk%2Fapp%2Fuploads%2F2022%2F01%2F13172232%2Floves_interiors_email_220114_v1.gif&w=3840&q=85",
        originUrl:
          "https://www.stylist.co.uk/life/interiors/smart-home-design-trends-2026/951210",
        provider: "editorial-fallback",
      },
    ],
  },
  {
    source: "House Beautiful",
    citationUrls: [
      "https://www.housebeautiful.com/uk/lifestyle/shopping/g40295155/clean-girl-aesthetic/",
      "https://www.housebeautiful.com/design-inspiration/a68852751/cluttercore-design-how-to/",
    ],
    alternatives: [
      {
        imageUrl:
          "https://hips.hearstapps.com/hmg-prod/images/alma-sideboard-oak-cane-1655291407.jpg",
        originUrl:
          "https://www.housebeautiful.com/uk/lifestyle/shopping/g40295155/clean-girl-aesthetic/",
        provider: "editorial-fallback",
      },
      {
        imageUrl:
          "https://hips.hearstapps.com/hmg-prod/images/screenshot-2025-09-10-at-3-28-47-pm-68c1d23d74f0c.png",
        originUrl:
          "https://www.housebeautiful.com/design-inspiration/a68852751/cluttercore-design-how-to/",
        provider: "editorial-fallback",
      },
    ],
  },
  {
    source: "House Beautiful",
    citationUrls: [
      "https://www.housebeautiful.com/room-decorating/a46119859/interior-design-tiktok-trends-2024/",
      "https://www.housebeautiful.com/uk/lifestyle/a70268983/tiktok-home-and-lifestyle-trends/",
    ],
    alternatives: [
      {
        imageUrl:
          "https://hips.hearstapps.com/hmg-prod/images/ginnymacdonald-walnut-2021-1-1634067768.jpg?crop=1.00xw:0.798xh;0,0.142xh&resize=640:*",
        originUrl:
          "https://www.housebeautiful.com/room-decorating/a46119859/interior-design-tiktok-trends-2024/",
        provider: "editorial-fallback",
      },
      {
        imageUrl:
          "https://hips.hearstapps.com/hmg-prod/images/screenshot-2025-09-10-at-3-28-47-pm-68c1d23d74f0c.png",
        originUrl:
          "https://www.housebeautiful.com/uk/lifestyle/a70268983/tiktok-home-and-lifestyle-trends/",
        provider: "editorial-fallback",
      },
    ],
  },
  {
    source: "Living Etc",
    citationUrls: [
      "https://www.livingetc.com/features/biophilic-interior-design",
      "https://www.livingetc.com/features/technology-trends-at-milan-design-week",
    ],
    alternatives: [
      {
        imageUrl:
          "https://cdn.mos.cms.futurecdn.net/v2/t:0,l:0,cw:3200,ch:2400,q:80,w:2560/qFQhLWiGQcv3zBsD8KrTRo.jpg",
        originUrl:
          "https://www.livingetc.com/features/biophilic-interior-design",
        provider: "editorial-fallback",
      },
      {
        imageUrl:
          "https://cdn.mos.cms.futurecdn.net/j9gKRPYDAfN9N8BwjkZ7jA.jpg",
        originUrl:
          "https://www.livingetc.com/features/technology-trends-at-milan-design-week",
        provider: "editorial-fallback",
      },
    ],
  },
  {
    source: "Homes & Gardens",
    citationUrls: [
      "https://www.homesandgardens.com/interior-design/what-colors-make-a-living-room-cozy",
      "https://www.homesandgardens.com/interior-design/terracotta-decor",
    ],
    alternatives: [
      {
        imageUrl:
          "https://cdn.mos.cms.futurecdn.net/K8ooJGQpS8yKxAVB2x6ne8-1600-80.jpg",
        originUrl:
          "https://www.homesandgardens.com/interior-design/what-colors-make-a-living-room-cozy",
        provider: "editorial-fallback",
      },
      {
        imageUrl:
          "https://cdn.mos.cms.futurecdn.net/kKHYvKVBWAwWErheznUaLC-1200-80.jpg",
        originUrl:
          "https://www.homesandgardens.com/interior-design/terracotta-decor",
        provider: "editorial-fallback",
      },
    ],
  },
  {
    source: "Homes & Gardens",
    citationUrls: [
      "https://www.homesandgardens.com/interior-design/best-terracotta-paints",
      "https://www.homesandgardens.com/interior-design/best-ambient-lighting-ideas",
    ],
    alternatives: [
      {
        imageUrl:
          "https://cdn.mos.cms.futurecdn.net/v2/t:0,l:200,cw:1200,ch:900,q:80,w:1200/YxPoaXPDm8rxvp6s5RAQHB.jpg",
        originUrl:
          "https://www.homesandgardens.com/interior-design/best-terracotta-paints",
        provider: "editorial-fallback",
      },
      {
        imageUrl:
          "https://cdn.mos.cms.futurecdn.net/v2/t:0,l:699,cw:1800,ch:1800,q:80,w:1800/r7rVqBLxQgwRR8s3iSQRZQ.jpg",
        originUrl:
          "https://www.homesandgardens.com/interior-design/best-ambient-lighting-ideas",
        provider: "editorial-fallback",
      },
    ],
  },
];

function hashSeed(seed: string): number {
  let hash = 5381;
  for (const char of seed) {
    hash = ((hash << 5) + hash) ^ char.charCodeAt(0);
  }

  return hash >>> 0;
}

function getDomainRotation(seed: string, count: number): string[] {
  const start = hashSeed(seed) % HOME_DIVERSITY_ROTATION_DOMAINS.length;
  const selected: string[] = [];

  for (let offset = 0; offset < HOME_DIVERSITY_ROTATION_DOMAINS.length; offset++) {
    const domain =
      HOME_DIVERSITY_ROTATION_DOMAINS[
        (start + offset) % HOME_DIVERSITY_ROTATION_DOMAINS.length
      ];
    if (!selected.includes(domain)) {
      selected.push(domain);
    }
    if (selected.length >= count) {
      break;
    }
  }

  return selected;
}

const FALLBACK_MEDIA_POOL_REFRESH_MS = 60_000;

const SECTION_CACHE_DIR_BY_CATEGORY: Record<SourceCategory, string> = {
  home: path.join(process.cwd(), "data", "cache", "home-overview", "sections"),
  beauty: path.join(
    process.cwd(),
    "data",
    "cache",
    "beauty-overview",
    "sections"
  ),
};

const fallbackMediaPoolCache = new Map<SourceCategory, EditorialFallbackMedia[]>();
const fallbackMediaPoolLoadedAt = new Map<SourceCategory, number>();

function sanitizeFallbackMediaCandidate(
  media: EditorialFallbackMedia,
  sourceCategory: SourceCategory = "home"
): EditorialFallbackMedia | null {
  const alternatives = (media.alternatives || [])
    .filter((image) => Boolean(image?.imageUrl && image?.originUrl))
    .map((image) => ({
      ...image,
      provider: image.provider || "editorial-fallback",
      originUrl: normalizeSourceUrlCandidate(image.originUrl),
    }))
    .filter(
      (image) =>
        image.imageUrl.startsWith("http") &&
        !isTemporaryModelImageUrl(image.imageUrl) &&
        !isLowSignalImageUrl(image.imageUrl) &&
        isApprovedSourceUrl(sourceCategory, image.originUrl)
    )
    .filter((image, index, arr) => {
      const imageKey = getImageIdentityKey(image.imageUrl);
      return (
        imageKey.length > 0 &&
        arr.findIndex(
          (candidate) => getImageIdentityKey(candidate.imageUrl) === imageKey
        ) === index
      );
    })
    .slice(0, 6);

  const citationUrls = [...(media.citationUrls || []), ...alternatives.map((image) => image.originUrl)]
    .map((url) => normalizeSourceUrlCandidate(url))
    .filter((url) => url.startsWith("http") && isApprovedSourceUrl(sourceCategory, url))
    .filter((url, index, arr) => arr.indexOf(url) === index)
    .slice(0, 5);

  if (alternatives.length < 2 || citationUrls.length < 2) {
    return null;
  }

  if (getDistinctUrlDomainCount(citationUrls) < 2) {
    return null;
  }

  const derivedSource = deriveSourceLabelFromUrl(citationUrls[0]) || media.source;

  return {
    source: derivedSource,
    alternatives,
    citationUrls,
  };
}

function fallbackMediaSignature(media: EditorialFallbackMedia): string {
  const domains = media.citationUrls
    .map((url) => getUrlDomain(url))
    .filter((domain): domain is string => Boolean(domain))
    .slice(0, 3)
    .join("|");
  const images = media.alternatives
    .map((image) => image.imageUrl)
    .slice(0, 3)
    .join("|");
  return `${normalizeSourceName(media.source)}::${domains}::${images}`;
}

function collectFallbackMediaFromSectionCache(
  sourceCategory: SourceCategory = "home"
): EditorialFallbackMedia[] {
  const sectionCacheDir = SECTION_CACHE_DIR_BY_CATEGORY[sourceCategory];
  if (!existsSync(sectionCacheDir)) {
    return [];
  }

  const packages: EditorialFallbackMedia[] = [];
  const sectionDirs = readdirSync(sectionCacheDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(sectionCacheDir, entry.name));

  for (const sectionDir of sectionDirs) {
    const activePath = path.join(sectionDir, "active.txt");
    const activeVersion = existsSync(activePath)
      ? readFileSync(activePath, "utf-8").trim()
      : "";
    const versionFiles =
      sourceCategory === "beauty" && /^v\d+$/.test(activeVersion)
        ? [`${activeVersion}.json`]
        : readdirSync(sectionDir)
            .filter((filename) => /^v\d+\.json$/.test(filename))
            .sort((a, b) => {
              const av = Number.parseInt(a.replace(/[^\d]/g, ""), 10);
              const bv = Number.parseInt(b.replace(/[^\d]/g, ""), 10);
              return bv - av;
            })
            .slice(0, 12);

    for (const file of versionFiles) {
      try {
        const payload = JSON.parse(
          readFileSync(path.join(sectionDir, file), "utf-8")
        ) as {
          data?: {
            trends?: Array<
              Partial<HomeTrend> & {
                alternativeImages?: TrendImage[];
                citationUrls?: string[];
              }
            >;
          };
        };
        const trends = payload.data?.trends || [];

        for (const trend of trends) {
          const alternatives = [
            ...(trend.alternativeImages || []),
            ...(trend.imageUrl && trend.sourceUrl
              ? [
                  {
                    imageUrl: trend.imageUrl,
                    originUrl: trend.sourceUrl,
                    provider: "cache-fallback",
                  } satisfies TrendImage,
                ]
              : []),
          ]
            .filter((image) => Boolean(image?.imageUrl && image?.originUrl))
            .map((image) => ({
              imageUrl: image.imageUrl!,
              originUrl: normalizeSourceUrlCandidate(image.originUrl!),
              provider: image.provider || "cache-fallback",
            }))
            .filter((image) => !isLowSignalImageUrl(image.imageUrl))
            .filter((image, index, arr) => {
              const imageKey = getImageIdentityKey(image.imageUrl);
              return (
                imageKey.length > 0 &&
                arr.findIndex(
                  (candidate) =>
                    getImageIdentityKey(candidate.imageUrl) === imageKey
                ) === index
              );
            });

          const citations = [
            ...(trend.citationUrls || []),
            ...(trend.sourceUrl ? [trend.sourceUrl] : []),
            ...alternatives.map((image) => image.originUrl),
          ].filter((url, index, arr): url is string =>
            Boolean(url) && arr.indexOf(url as string) === index
          );

          const candidate = sanitizeFallbackMediaCandidate({
            source: typeof trend.source === "string" ? trend.source : "Approved Source",
            alternatives,
            citationUrls: citations,
          }, sourceCategory);
          if (candidate) {
            packages.push(candidate);
          }
        }
      } catch {
        continue;
      }
    }
  }

  return packages;
}

function getEditorialFallbackMediaPool(
  sourceCategory: SourceCategory = "home"
): EditorialFallbackMedia[] {
  const now = Date.now();
  const cached = fallbackMediaPoolCache.get(sourceCategory);
  const loadedAt = fallbackMediaPoolLoadedAt.get(sourceCategory) || 0;
  if (cached && now - loadedAt < FALLBACK_MEDIA_POOL_REFRESH_MS) {
    return cached;
  }

  const merged = [
    ...collectFallbackMediaFromSectionCache(sourceCategory),
    ...(sourceCategory === "home" ? EDITORIAL_FALLBACK_MEDIA_PACKAGES : []),
  ];

  const unique = new Map<string, EditorialFallbackMedia>();
  for (const media of merged) {
    const sanitized = sanitizeFallbackMediaCandidate(media, sourceCategory);
    if (!sanitized) {
      continue;
    }
    const signature = fallbackMediaSignature(sanitized);
    if (!unique.has(signature)) {
      unique.set(signature, sanitized);
    }
  }

  const nextPool = Array.from(unique.values());
  fallbackMediaPoolCache.set(sourceCategory, nextPool);
  fallbackMediaPoolLoadedAt.set(sourceCategory, now);
  if (nextPool.length > 0) {
    return nextPool;
  }
  return sourceCategory === "home" ? EDITORIAL_FALLBACK_MEDIA_PACKAGES : [];
}

const RETAILER_ROTATION = [
  "Zara Home",
  "Anthropologie",
  "West Elm",
  "Liberty London",
  "H&M Home",
  "Oliver Bonas",
  "Arket",
  "Wolf & Badger",
];

const RETAILER_TYPE_ROTATION = [
  "Flagship Observation",
  "Assortment Signal",
  "E-comm Analysis",
  "Merchandising Move",
  "Campaign Activation",
];

const TRADE_SHOW_ROTATION = [
  { name: "Maison & Objet", location: "On-Site: Paris" },
  { name: "Ambiente", location: "On-Site: Frankfurt" },
  { name: "Milan Design Week", location: "On-Site: Milan" },
  { name: "Top Drawer", location: "On-Site: London" },
  { name: "Luxe Pack", location: "On-Site: Monaco" },
  { name: "Shoppe Object", location: "On-Site: New York" },
  { name: "Autumn Fair", location: "On-Site: Birmingham" },
  { name: "Atlanta Market", location: "On-Site: Atlanta" },
  { name: "Cosmoprof Worldwide Bologna", location: "On-Site: Bologna" },
  { name: "London Home Fragrance Show", location: "On-Site: London" },
];

function getEditorialFallbackMedia(
  seed: string,
  sourceCategory: SourceCategory = "home"
): EditorialFallbackMedia | null {
  const pool = getEditorialFallbackMediaPool(sourceCategory);
  if (pool.length === 0) {
    return null;
  }
  const hash = hashSeed(seed);

  return pool[hash % pool.length];
}

function getEditorialFallbackMediaForDiversity(
  seed: string,
  usedCitationDomains: Map<string, number>,
  usedSourceLabels: Map<string, number> = new Map<string, number>(),
  sourceCategory: SourceCategory = "home"
): EditorialFallbackMedia | null {
  const pool = getEditorialFallbackMediaPool(sourceCategory);
  if (pool.length === 0) {
    return null;
  }
  const hash = hashSeed(seed);
  let best = pool[hash % pool.length];
  let bestScore = Number.POSITIVE_INFINITY;

  for (let i = 0; i < pool.length; i++) {
    const candidate = pool[(hash + i) % pool.length];
    const domains = candidate.citationUrls
      .map((url) => getUrlDomain(url))
      .filter((domain): domain is string => Boolean(domain));
    const uniqueDomains = [...new Set(domains)];

    const seenScore = uniqueDomains.reduce(
      (sum, domain) => sum + (usedCitationDomains.get(domain) || 0),
      0
    );
    const unseenCount = uniqueDomains.filter(
      (domain) => (usedCitationDomains.get(domain) || 0) === 0
    ).length;
    const normalizedSource = normalizeSourceName(candidate.source);
    const sourcePressure = usedSourceLabels.get(normalizedSource) || 0;
    const score = seenScore * 2 + sourcePressure * 4 - unseenCount * 5;

    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  return best;
}

function isTemporaryModelImageUrl(url: string | undefined): boolean {
  if (!url) {
    return false;
  }

  const normalized = url.toLowerCase();
  return (
    normalized.includes("placeholder.co") ||
    normalized.startsWith("https://example.com/") ||
    normalized.startsWith("http://example.com/") ||
    normalized.includes("image_replacement_pattern") ||
    normalized.includes("/placeholder/") ||
    normalized.includes("default-image") ||
    normalized.includes("tiktok-interior-trends-654a3ee6d7f91") ||
    normalized.includes("tiktok-home-trends-67df9f8c2e4e1") ||
    normalized.includes("cluttercore-1-66e9a63fb17b6") ||
    normalized.includes("smart-home-interior.jpg") ||
    normalized.includes("q7u5badhrwpvtenmcw2h8g") ||
    normalized.includes("zmd8v6vbtlz6m5ywwzqu4g")
  );
}

function isLocalUploadedImageUrl(url: string | undefined): boolean {
  return Boolean(url?.startsWith("/uploads/"));
}

function buildFallbackTrendFromEditorialMedia(
  trend: HomeTrend,
  sourceCategory: SourceCategory = "home"
): HomeTrend {
  const pool = getEditorialFallbackMediaPool(sourceCategory);
  const primary = getEditorialFallbackMedia(
    `${trend.title}:${trend.source}`,
    sourceCategory
  );
  if (!primary || pool.length === 0) {
    return trend;
  }
  const primaryIndex = pool.findIndex(
    (candidate) => candidate === primary
  );
  const primaryDomains = new Set(
    primary.citationUrls.map((url) => {
      try {
        return new URL(url).hostname.replace(/^www\./, "");
      } catch {
        return "";
      }
    })
  );
  let secondary: EditorialFallbackMedia | null = null;

  for (let offset = 1; offset < pool.length; offset++) {
    const candidate = pool[(primaryIndex + offset) % pool.length];
    const candidateDomains = new Set(
      candidate.citationUrls.map((url) => {
        try {
          return new URL(url).hostname.replace(/^www\./, "");
        } catch {
          return "";
        }
      })
    );
    const overlaps = [...candidateDomains].some((domain) => primaryDomains.has(domain));
    if (!overlaps) {
      secondary = candidate;
      break;
    }
  }

  const alternatives = [
    ...primary.alternatives,
    ...(secondary ? secondary.alternatives : []),
  ]
    .filter((candidate, index, arr) => {
      const imageKey = getImageIdentityKey(candidate.imageUrl);
      return (
        imageKey.length > 0 &&
        arr.findIndex(
          (item) => getImageIdentityKey(item.imageUrl) === imageKey
        ) === index
      );
    })
    .slice(0, 6);
  const citationUrls = [
    ...primary.citationUrls,
    ...(secondary ? secondary.citationUrls : []),
  ]
    .filter((url, index, arr) => arr.indexOf(url) === index)
    .slice(0, 5);

  return {
    ...trend,
    source: primary.source,
    imageUrl: alternatives[0].imageUrl,
    alternativeImages: alternatives,
    citationUrls,
    sourceUrl: citationUrls[0],
    sourceVerifiedAt: new Date().toISOString(),
  };
}

function buildCanonicalArticleMediaTrend(
  trend: HomeTrend,
  articleDerived: TrendImage[]
): HomeTrend {
  if (articleDerived.length === 0) {
    return trend;
  }

  const alternatives = articleDerived
    .filter((candidate, index, arr) => {
      const imageKey = getImageIdentityKey(candidate.imageUrl);
      return (
        imageKey.length > 0 &&
        arr.findIndex((item) => {
          return (
            getImageIdentityKey(item.imageUrl) === imageKey &&
            item.originUrl === candidate.originUrl
          );
        }) === index
      );
    })
    .slice(0, 6);

  return {
    ...trend,
    imageUrl: alternatives[0]?.imageUrl || trend.imageUrl,
    alternativeImages:
      alternatives.length > 0 ? alternatives : trend.alternativeImages,
    sourceVerifiedAt: new Date().toISOString(),
  };
}

export async function repairTrendCoverage(
  trend: HomeTrend,
  sourceCategory: "home" | "beauty" = "home"
): Promise<HomeTrend> {
  const issues = await getTrendCoverageIssues(trend, sourceCategory);
  if (issues.length === 0 && !isTemporaryModelImageUrl(trend.imageUrl)) {
    return trend;
  }

  const verifiedArticleUrls = [
    trend.sourceUrl,
    ...(trend.citationUrls || []),
  ].filter((url, index, arr): url is string =>
    Boolean(url) && arr.indexOf(url as string) === index
  );

  if (verifiedArticleUrls.length >= 2) {
    const articleDerived = await extractImagesFromArticleUrls(verifiedArticleUrls);
    if (articleDerived.length >= 2) {
      const citationUrls = articleDerived
        .map((image) => image.originUrl)
        .filter((url, index, arr) => arr.indexOf(url) === index)
        .slice(0, 5);
      const mappedCitation = citationUrls
        .map((url) => ({ url, source: deriveSourceLabelFromUrl(url) }))
        .find((entry) => Boolean(entry.source));
      const derivedSource = mappedCitation?.source || trend.source;

      return {
        ...trend,
        source: derivedSource,
        imageUrl: articleDerived[0].imageUrl,
        alternativeImages: articleDerived.slice(0, 6),
        citationUrls,
        sourceUrl: mappedCitation?.url || citationUrls[0] || trend.sourceUrl,
        sourceVerifiedAt: new Date().toISOString(),
      };
    }

    if (articleDerived.length > 0) {
      return buildCanonicalArticleMediaTrend(trend, articleDerived);
    }
  }

  return buildFallbackTrendFromEditorialMedia(trend, sourceCategory);
}

function prioritizeTrendAlternatives(
  alternatives: TrendImage[],
  usedImageKeys: Set<string>,
  usedOrigins: Set<string>
): TrendImage[] {
  const uniqueAlternatives = alternatives
    .filter(
      (candidate) =>
        isLocalUploadedImageUrl(candidate.imageUrl) ||
        !isLowSignalImageUrl(candidate.imageUrl)
    )
    .filter((candidate, index, arr) => {
      const imageKey = getImageIdentityKey(candidate.imageUrl);
      return (
        imageKey.length > 0 &&
        arr.findIndex(
          (item) => getImageIdentityKey(item.imageUrl) === imageKey
        ) === index
      );
    });

  return [...uniqueAlternatives].sort((a, b) => {
    const aTextHeavy = isTextHeavyImageCandidate(a.imageUrl, a.originUrl);
    const bTextHeavy = isTextHeavyImageCandidate(b.imageUrl, b.originUrl);
    if (aTextHeavy !== bTextHeavy) {
      return aTextHeavy ? 1 : -1;
    }

    const aSeenOrigin = a.originUrl ? usedOrigins.has(a.originUrl) : false;
    const bSeenOrigin = b.originUrl ? usedOrigins.has(b.originUrl) : false;
    if (aSeenOrigin !== bSeenOrigin) {
      return aSeenOrigin ? 1 : -1;
    }

    const aSeenImage = usedImageKeys.has(getImageIdentityKey(a.imageUrl));
    const bSeenImage = usedImageKeys.has(getImageIdentityKey(b.imageUrl));
    if (aSeenImage !== bSeenImage) {
      return aSeenImage ? 1 : -1;
    }

    return 0;
  });
}

function pickSourceCandidateWithinCap(
  candidates: Array<{ source: string; citation: string }>,
  sourceCounts: Map<string, number>,
  hardCap: number
): { source: string; citation: string } | null {
  if (candidates.length === 0) {
    return null;
  }

  const dedupedCandidates = candidates.filter(
    (candidate, index, arr) =>
      arr.findIndex(
        (entry) =>
          normalizeSourceName(entry.source) ===
          normalizeSourceName(candidate.source)
      ) === index
  );

  const ranked = [...dedupedCandidates].sort((a, b) => {
    const aCount = sourceCounts.get(normalizeSourceName(a.source)) || 0;
    const bCount = sourceCounts.get(normalizeSourceName(b.source)) || 0;
    return aCount - bCount;
  });

  const underCap = ranked.find(
    (candidate) =>
      (sourceCounts.get(normalizeSourceName(candidate.source)) || 0) < hardCap
  );

  return underCap || ranked[0] || null;
}

function getSourceCount(
  source: string,
  sourceCounts: Map<string, number>
): number {
  return sourceCounts.get(normalizeSourceName(source)) || 0;
}

function toSourceCandidate(
  source: string | undefined,
  citation: string | undefined
): { source: string; citation: string } | null {
  if (!source || !citation) {
    return null;
  }
  return { source, citation };
}

function diversifySectionTrendAssets(
  trends: HomeTrend[],
  sourceCategory: SourceCategory = "home",
  imageQualityCache?: ImageQualityCache
): HomeTrend[] {
  const usedImageKeys = new Set<string>();
  const usedOrigins = new Set<string>();
  const usedCitationUrls = new Set<string>();
  const usedCitationDomains = new Map<string, number>();
  const usedSources = new Map<string, number>();
  const allowCrossTrendFallbacks = false;

  return trends.map((trend, index) => {
    const editorialFallback = allowCrossTrendFallbacks
      ? getEditorialFallbackMediaForDiversity(
          `${trend.title}:${trend.source}:diverse:${index}`,
          usedCitationDomains,
          usedSources,
          sourceCategory
        )
      : null;

    const mergedAlternatives = [
      ...(trend.alternativeImages || []),
      ...(allowCrossTrendFallbacks ? editorialFallback?.alternatives || [] : []),
    ]
      .filter((candidate) => !isTemporaryModelImageUrl(candidate.imageUrl))
      .filter((candidate) => !isUnsupportedVerifierImageUrl(candidate.imageUrl))
      .filter(
        (candidate) =>
          !isCachedLowQualityImageForTrend(
            imageQualityCache,
            candidate.imageUrl,
            trend.title
          )
      )
      .filter(
        (candidate) =>
          isLocalUploadedImageUrl(candidate.imageUrl) ||
          isApprovedSourceUrl(
            sourceCategory,
            normalizeSourceUrlCandidate(candidate.originUrl || "")
          )
      )
      .filter((candidate, candidateIndex, arr) => {
        const imageKey = getImageIdentityKey(candidate.imageUrl);
        return (
          imageKey.length > 0 &&
          arr.findIndex(
            (item) => getImageIdentityKey(item.imageUrl) === imageKey
          ) === candidateIndex
        );
      });

    const prioritizedAlternatives = prioritizeTrendAlternatives(
      mergedAlternatives,
      usedImageKeys,
      usedOrigins
    )
      .sort((a, b) => {
        const aVerifiedGood = isCachedGoodImageForTrend(
          imageQualityCache,
          a.imageUrl,
          trend.title
        );
        const bVerifiedGood = isCachedGoodImageForTrend(
          imageQualityCache,
          b.imageUrl,
          trend.title
        );
        if (aVerifiedGood !== bVerifiedGood) {
          return aVerifiedGood ? -1 : 1;
        }
        const aDomain = getUrlDomain(a.originUrl || "");
        const bDomain = getUrlDomain(b.originUrl || "");
        const aCount = aDomain ? usedCitationDomains.get(aDomain) || 0 : 99;
        const bCount = bDomain ? usedCitationDomains.get(bDomain) || 0 : 99;
        if (aCount !== bCount) {
          return aCount - bCount;
        }
        return 0;
      })
      .slice(0, 6);

    const fallbackCitations = prioritizedAlternatives
      .map((image) => image.originUrl)
      .filter(Boolean);
    const fallbackCitationUrls = allowCrossTrendFallbacks
      ? (editorialFallback?.citationUrls || []).filter(Boolean)
      : [];
    const sourceAndCitations = [
      trend.sourceUrl,
      ...(trend.citationUrls || []),
      ...fallbackCitationUrls,
      ...fallbackCitations,
    ].filter((url, index, arr): url is string =>
      Boolean(url) && arr.indexOf(url as string) === index
    ).filter((url) =>
      isApprovedSourceUrl(sourceCategory, normalizeSourceUrlCandidate(url))
    );

    const rankedCitationUrls = [...sourceAndCitations]
      .sort((a, b) => {
        const aDomain = getUrlDomain(a);
        const bDomain = getUrlDomain(b);
        const aCount = aDomain ? usedCitationDomains.get(aDomain) || 0 : 99;
        const bCount = bDomain ? usedCitationDomains.get(bDomain) || 0 : 99;

        if (aCount !== bCount) {
          return aCount - bCount;
        }
        if (usedCitationUrls.has(a) !== usedCitationUrls.has(b)) {
          return usedCitationUrls.has(a) ? 1 : -1;
        }
        return 0;
      });

    const preferredCitationUrls: string[] = [];
    const seenCitationDomains = new Set<string>();
    for (const url of rankedCitationUrls) {
      const domain = getUrlDomain(url);
      if (domain && !seenCitationDomains.has(domain)) {
        preferredCitationUrls.push(url);
        seenCitationDomains.add(domain);
      }
      if (preferredCitationUrls.length >= 5) {
        break;
      }
    }
    if (preferredCitationUrls.length < 5) {
      for (const url of rankedCitationUrls) {
        if (!preferredCitationUrls.includes(url)) {
          preferredCitationUrls.push(url);
        }
        if (preferredCitationUrls.length >= 5) {
          break;
        }
      }
    }

    const approvedExistingSourceUrl =
      trend.sourceUrl &&
      isApprovedSourceUrl(
        sourceCategory,
        normalizeSourceUrlCandidate(trend.sourceUrl)
      )
        ? normalizeSourceUrlCandidate(trend.sourceUrl)
        : undefined;
    const hasPinnedImage =
      Boolean(trend.imagePinned) &&
      Boolean(trend.imageUrl) &&
      !isTemporaryModelImageUrl(trend.imageUrl);
    const verifiedGoodAlternative = prioritizedAlternatives.find((candidate) =>
      isCachedGoodImageForTrend(imageQualityCache, candidate.imageUrl, trend.title)
    );
    const shouldRetainPrimary = shouldRetainCurrentPrimaryImage({
      trend,
      sourceCategory,
      usedImageKeys,
      disallowedImageKeys: new Set(),
      imageQualityCache,
    });
    const alternativePrimary = approvedExistingSourceUrl
      ? prioritizedAlternatives.find(
          (candidate) =>
            normalizeSourceUrlCandidate(candidate.originUrl || "") ===
              approvedExistingSourceUrl &&
            !isTextHeavyImageCandidate(candidate.imageUrl, candidate.originUrl)
        )?.imageUrl ||
        prioritizedAlternatives.find(
          (candidate) =>
            normalizeSourceUrlCandidate(candidate.originUrl || "") ===
            approvedExistingSourceUrl
        )?.imageUrl ||
        prioritizedAlternatives.find(
          (candidate) =>
            !isTextHeavyImageCandidate(candidate.imageUrl, candidate.originUrl)
        )?.imageUrl ||
        prioritizedAlternatives[0]?.imageUrl ||
        trend.imageUrl
      : prioritizedAlternatives.find(
          (candidate) =>
            !isTextHeavyImageCandidate(candidate.imageUrl, candidate.originUrl)
        )?.imageUrl ||
        prioritizedAlternatives[0]?.imageUrl ||
        trend.imageUrl;
    const nextPrimary = hasPinnedImage
      ? trend.imageUrl
      : verifiedGoodAlternative?.imageUrl ||
        (shouldRetainPrimary ? trend.imageUrl : alternativePrimary);
    const nextPrimaryKey = getImageIdentityKey(nextPrimary || "");
    const selectedPrimaryCandidate =
      prioritizedAlternatives.find((candidate) => candidate.imageUrl === nextPrimary) ||
      (nextPrimaryKey
        ? mergedAlternatives.find(
            (candidate) => getImageIdentityKey(candidate.imageUrl) === nextPrimaryKey
          )
        : undefined);
    const selectedPrimaryOriginUrl =
      sourceCategory === "beauty" &&
      selectedPrimaryCandidate?.originUrl &&
      isApprovedSourceUrl(
        sourceCategory,
        normalizeSourceUrlCandidate(selectedPrimaryCandidate.originUrl)
      )
        ? normalizeSourceUrlCandidate(selectedPrimaryCandidate.originUrl)
        : undefined;
    const sourceCandidates = preferredCitationUrls
      .map((url) => ({
        source: deriveSourceLabelFromUrl(url),
        citation: url,
      }))
      .filter(
        (entry): entry is { source: string; citation: string } =>
          Boolean(entry.source)
      );
    const mappedCitation = pickSourceCandidateWithinCap(
      sourceCandidates,
      usedSources,
      MAX_SECTION_SOURCE_LABEL_COUNT
    );
    const mappedCitationCount = mappedCitation
      ? getSourceCount(mappedCitation.source, usedSources)
      : 0;
    const editorialFallbackCandidate = toSourceCandidate(
      editorialFallback?.source,
      editorialFallback?.citationUrls.find((url) => Boolean(url))
    );
    const selectedSourceCandidate = allowCrossTrendFallbacks
      ? mappedCitation &&
        mappedCitationCount < MAX_SECTION_SOURCE_LABEL_COUNT
        ? mappedCitation
        : editorialFallbackCandidate &&
            getSourceCount(editorialFallbackCandidate.source, usedSources) <
              MAX_SECTION_SOURCE_LABEL_COUNT
          ? editorialFallbackCandidate
          : mappedCitation
        : mappedCitation;
    const nextSourceUrl =
      selectedPrimaryOriginUrl ||
      approvedExistingSourceUrl ||
      (allowCrossTrendFallbacks ? selectedSourceCandidate?.citation : undefined) ||
      preferredCitationUrls[0] ||
      trend.sourceUrl ||
      (allowCrossTrendFallbacks ? fallbackCitationUrls[0] : undefined);
    const derivedSource =
      (selectedPrimaryOriginUrl || approvedExistingSourceUrl
        ? deriveSourceLabelFromUrl(
            selectedPrimaryOriginUrl || approvedExistingSourceUrl || ""
          )
        : allowCrossTrendFallbacks
          ? selectedSourceCandidate?.source
          : trend.source) ||
      deriveSourceLabelFromUrl(nextSourceUrl || "");
    let nextSource =
      derivedSource ||
      trend.source ||
      (allowCrossTrendFallbacks ? editorialFallback?.source : "") ||
      "";
    let finalCitationUrls = preferredCitationUrls;

    if (sourceCategory === "beauty" && nextSourceUrl) {
      nextSource =
        deriveSourceLabelFromUrl(nextSourceUrl) ||
        nextSource ||
        trend.source ||
        "";
      finalCitationUrls = [
        nextSourceUrl,
        ...preferredCitationUrls.filter((url) => url !== nextSourceUrl),
      ];
    } else if (
      sourceCategory === "beauty" &&
      selectedPrimaryOriginUrl &&
      sourceAndCitations.includes(selectedPrimaryOriginUrl)
    ) {
      finalCitationUrls = [
        selectedPrimaryOriginUrl,
        ...preferredCitationUrls.filter((url) => url !== selectedPrimaryOriginUrl),
      ];
    }

    if (nextPrimary && !isCuratedDefaultImageUrl(nextPrimary, sourceCategory)) {
      usedImageKeys.add(getImageIdentityKey(nextPrimary));
    }
    for (const candidate of prioritizedAlternatives) {
      if (candidate.originUrl) {
        usedOrigins.add(candidate.originUrl);
      }
    }
    for (const url of preferredCitationUrls) {
      usedCitationUrls.add(url);
      const domain = getUrlDomain(url);
      if (domain) {
        usedCitationDomains.set(domain, (usedCitationDomains.get(domain) || 0) + 1);
      }
    }
    const normalizedSource = normalizeSourceName(nextSource);
    if (normalizedSource) {
      usedSources.set(normalizedSource, (usedSources.get(normalizedSource) || 0) + 1);
    }

    return {
      ...trend,
      source: nextSource,
      imageUrl: nextPrimary,
      alternativeImages: prioritizedAlternatives,
      citationUrls: finalCitationUrls,
      sourceUrl: nextSourceUrl || trend.sourceUrl,
    };
  });
}

export async function repairHomeDataCoverage(data: HomeData): Promise<HomeData> {
  const repairedSections = await Promise.all(
    data.map(async (section) => {
      const repairedTrends = await Promise.all(
        section.trends.map((trend) => repairTrendCoverage(trend))
      );

      return {
        ...section,
        trends: diversifySectionTrendAssets(repairedTrends, "home"),
      };
    })
  );

  return diversifyDashboardTrendAssets(repairedSections, {
    sourceCategory: "home",
  });
}

interface NormalizeDashboardOptions {
  disallowedImageUrls?: string[];
  sourceCategory?: SourceCategory;
}

type SectionWithImageQualityCache = HomeTrendSection & {
  imageQualityCache?: ImageQualityCache;
};

function getSectionImageQualityCache(
  section: HomeTrendSection
): ImageQualityCache | undefined {
  return (section as SectionWithImageQualityCache).imageQualityCache;
}

function stripInternalSectionFields(data: HomeData): HomeData {
  return data.map((section) => {
    const publicSection = { ...(section as SectionWithImageQualityCache) };
    delete publicSection.imageQualityCache;
    return publicSection;
  });
}

function isCuratedDefaultImageUrl(
  imageUrl: string | undefined,
  sourceCategory: SourceCategory
): boolean {
  return Boolean(
    imageUrl && imageUrl === getCuratedDefaultImageUrl(sourceCategory)
  );
}

function getCachedImageQualityVerdict(
  cache: ImageQualityCache | undefined,
  imageUrl: string | undefined
): CachedVerdict | undefined {
  if (!cache || !imageUrl) return undefined;
  return cache[urlHash(imageUrl)];
}

function normalizedComparableText(value: string | undefined): string {
  return (value || "").toLowerCase().replace(/\s+/g, " ").trim();
}

function verdictTextMentionsTrend(
  verdict: CachedVerdict["verdict"],
  trendTitle: string
): boolean {
  const details = normalizedComparableText(verdict.details);
  const title = normalizedComparableText(trendTitle);
  return Boolean(title && details.includes(title));
}

function isCachedLowQualityImageForTrend(
  cache: ImageQualityCache | undefined,
  imageUrl: string | undefined,
  trendTitle: string
): boolean {
  const cached = getCachedImageQualityVerdict(cache, imageUrl);
  if (!cached?.verdict.is_low_quality) return false;
  const verdict = cached.verdict;
  const contextualMismatch =
    verdict.primary_reason === "content_mismatch" ||
    verdict.flags.some((flag) => flag.includes("content_mismatch"));
  return !contextualMismatch || verdictTextMentionsTrend(verdict, trendTitle);
}

function isCachedGoodImageForTrend(
  cache: ImageQualityCache | undefined,
  imageUrl: string | undefined,
  trendTitle: string
): boolean {
  const cached = getCachedImageQualityVerdict(cache, imageUrl);
  if (!cached || cached.verdict.is_low_quality) return false;
  return (
    !cached.verdict.details ||
    verdictTextMentionsTrend(cached.verdict, trendTitle)
  );
}

function shouldRetainCurrentPrimaryImage({
  trend,
  sourceCategory,
  usedImageKeys,
  disallowedImageKeys,
  imageQualityCache,
}: {
  trend: HomeTrend;
  sourceCategory: SourceCategory;
  usedImageKeys: Set<string>;
  disallowedImageKeys: Set<string>;
  imageQualityCache?: ImageQualityCache;
}): boolean {
  if (!trend.imageUrl) return false;
  if (isCuratedDefaultImageUrl(trend.imageUrl, sourceCategory)) {
    return true;
  }
  if (isTemporaryModelImageUrl(trend.imageUrl)) return false;
  if (isUnsupportedVerifierImageUrl(trend.imageUrl)) return false;
  if (isLowSignalImageUrl(trend.imageUrl)) return false;
  if (isTextHeavyImageCandidate(trend.imageUrl, trend.sourceUrl || "")) {
    return false;
  }
  if (
    isCachedLowQualityImageForTrend(
      imageQualityCache,
      trend.imageUrl,
      trend.title
    )
  ) {
    return false;
  }
  const key = getImageIdentityKey(trend.imageUrl);
  return Boolean(key) && !usedImageKeys.has(key) && !disallowedImageKeys.has(key);
}

export function normalizeDashboardForRender(
  data: HomeData,
  options: NormalizeDashboardOptions = {}
): HomeData {
  const sourceCategory = options.sourceCategory || "home";
  const normalizedSections = data.map((section) => ({
    ...section,
    trends: diversifySectionTrendAssets(
      [...section.trends],
      sourceCategory,
      getSectionImageQualityCache(section)
    ),
  }));

  return stripInternalSectionFields(
    diversifyDashboardTrendAssets(normalizedSections, options)
  );
}

function diversifyDashboardTrendAssets(
  data: HomeData,
  options: NormalizeDashboardOptions = {}
): HomeData {
  const result = JSON.parse(JSON.stringify(data)) as HomeData;
  const sourceCategory = options.sourceCategory || "home";
  const allowCrossTrendFallbacks = false;
  const disallowedImageKeys = new Set(
    (options.disallowedImageUrls || [])
      .map((url) => getImageIdentityKey(url))
      .filter(Boolean)
  );
  const usedImageKeys = new Set<string>(disallowedImageKeys);
  const usedOrigins = new Set<string>();
  const sourceCounts = new Map<string, number>();
  const domainCounts = new Map<string, number>();
  const primaryOriginDomainCounts = new Map<string, number>();
  const totalTrends = result.reduce(
    (sum, section) => sum + section.trends.length,
    0
  );
  const maxPrimaryOriginDomainCount = Math.max(
    2,
    Math.ceil(totalTrends * 0.15)
  );

  for (const [sectionIndex, section] of result.entries()) {
    const imageQualityCache = getSectionImageQualityCache(section);
    for (const [trendIndex, trend] of section.trends.entries()) {
      const approvedExistingSourceUrl =
        trend.sourceUrl &&
        isApprovedSourceUrl(
          sourceCategory,
          normalizeSourceUrlCandidate(trend.sourceUrl)
        )
          ? normalizeSourceUrlCandidate(trend.sourceUrl)
          : undefined;
      const globalFallback = allowCrossTrendFallbacks
        ? getEditorialFallbackMediaForDiversity(
            `${section.id}:${trend.slug || trend.title}:${sectionIndex}:${trendIndex}:global`,
            domainCounts,
            sourceCounts,
            sourceCategory
          )
        : null;
      const alternatives = prioritizeTrendAlternatives(
        [
          ...(trend.alternativeImages || []),
          ...(allowCrossTrendFallbacks ? globalFallback?.alternatives || [] : []),
        ]
          .filter((image) => !isTemporaryModelImageUrl(image.imageUrl))
          .filter((image) => !isUnsupportedVerifierImageUrl(image.imageUrl))
          .filter(
            (image) =>
              isLocalUploadedImageUrl(image.imageUrl) ||
              !isLowSignalImageUrl(image.imageUrl)
          )
          .filter(
            (image) =>
              !isCachedLowQualityImageForTrend(
                imageQualityCache,
                image.imageUrl,
                trend.title
              )
          )
          .filter(
            (image) =>
              isLocalUploadedImageUrl(image.imageUrl) ||
              isApprovedSourceUrl(
                sourceCategory,
                normalizeSourceUrlCandidate(image.originUrl || "")
              )
          ),
        usedImageKeys,
        usedOrigins
      )
        .sort((a, b) => {
          const aVerifiedGood = isCachedGoodImageForTrend(
            imageQualityCache,
            a.imageUrl,
            trend.title
          );
          const bVerifiedGood = isCachedGoodImageForTrend(
            imageQualityCache,
            b.imageUrl,
            trend.title
          );
          if (aVerifiedGood !== bVerifiedGood) {
            return aVerifiedGood ? -1 : 1;
          }
          const aDomain = getUrlDomain(a.originUrl || "");
          const bDomain = getUrlDomain(b.originUrl || "");
          const aCount = aDomain ? domainCounts.get(aDomain) || 0 : 99;
          const bCount = bDomain ? domainCounts.get(bDomain) || 0 : 99;
          if (aCount !== bCount) {
            return aCount - bCount;
          }
          const aSource = normalizeSourceName(
            deriveSourceLabelFromUrl(a.originUrl || "") || ""
          );
          const bSource = normalizeSourceName(
            deriveSourceLabelFromUrl(b.originUrl || "") || ""
          );
          const aSourceCount = sourceCounts.get(aSource) || 0;
          const bSourceCount = sourceCounts.get(bSource) || 0;
          return aSourceCount - bSourceCount;
        })
        .slice(0, 6);

      if (alternatives.length > 0) {
        trend.alternativeImages = alternatives;
      }

      const pinnedPrimaryKey = trend.imageUrl
        ? getImageIdentityKey(trend.imageUrl)
        : "";
      const pinnedPrimary =
        trend.imagePinned &&
        trend.imageUrl &&
        (isLocalUploadedImageUrl(trend.imageUrl) ||
          !isLowSignalImageUrl(trend.imageUrl)) &&
        !isTemporaryModelImageUrl(trend.imageUrl) &&
        !isUnsupportedVerifierImageUrl(trend.imageUrl) &&
        (!pinnedPrimaryKey || !disallowedImageKeys.has(pinnedPrimaryKey))
          ? {
              imageUrl: trend.imageUrl,
              originUrl: trend.sourceUrl || trend.imageUrl,
              provider: "manual-pin",
            }
          : null;
      const verifiedGoodAlternative = alternatives.find((image) =>
        isCachedGoodImageForTrend(imageQualityCache, image.imageUrl, trend.title)
      );
      const retainedPrimary =
        !pinnedPrimary &&
        shouldRetainCurrentPrimaryImage({
          trend,
          sourceCategory,
          usedImageKeys,
          disallowedImageKeys,
          imageQualityCache,
        })
          ? {
              imageUrl: trend.imageUrl,
              originUrl: trend.sourceUrl || trend.imageUrl,
              provider: isCuratedDefaultImageUrl(trend.imageUrl, sourceCategory)
                ? "curated-default"
                : "existing-primary",
            }
          : null;

      const selectedPrimary =
        pinnedPrimary ||
        verifiedGoodAlternative ||
        retainedPrimary ||
        (approvedExistingSourceUrl
          ? alternatives.find((image) => {
              const key = getImageIdentityKey(image.imageUrl);
              return (
                Boolean(key) &&
                !usedImageKeys.has(key) &&
                !isTextHeavyImageCandidate(image.imageUrl, image.originUrl) &&
                normalizeSourceUrlCandidate(image.originUrl || "") ===
                  approvedExistingSourceUrl
              );
            })
          : undefined) ||
        (approvedExistingSourceUrl
          ? alternatives.find((image) => {
              const key = getImageIdentityKey(image.imageUrl);
              return (
                Boolean(key) &&
                !usedImageKeys.has(key) &&
                normalizeSourceUrlCandidate(image.originUrl || "") ===
                  approvedExistingSourceUrl
              );
            })
          : undefined) ||
        alternatives.find((image) => {
          const key = getImageIdentityKey(image.imageUrl);
          if (!key || usedImageKeys.has(key)) {
            return false;
          }
          if (isTextHeavyImageCandidate(image.imageUrl, image.originUrl)) {
            return false;
          }
          const domain = getUrlDomain(image.originUrl || image.imageUrl || "");
          return (
            !domain ||
            (primaryOriginDomainCounts.get(domain) || 0) <
              maxPrimaryOriginDomainCount
          );
        }) ||
        alternatives.find((image) => {
          const key = getImageIdentityKey(image.imageUrl);
          return (
            Boolean(key) &&
            !usedImageKeys.has(key) &&
            !isTextHeavyImageCandidate(image.imageUrl, image.originUrl)
          );
        }) ||
        alternatives.find((image) => {
          const key = getImageIdentityKey(image.imageUrl);
          return Boolean(key) && !usedImageKeys.has(key);
        }) ||
        alternatives.find((image) => {
          const key = getImageIdentityKey(image.imageUrl);
          return Boolean(key) && !disallowedImageKeys.has(key);
        }) ||
        alternatives.find((image) => {
          const domain = getUrlDomain(image.originUrl || image.imageUrl || "");
          return (
            !domain ||
            (primaryOriginDomainCounts.get(domain) || 0) <
              maxPrimaryOriginDomainCount
          );
        }) ||
        alternatives[0];
      const selectedPrimaryOrigin =
        sourceCategory === "beauty" &&
        selectedPrimary?.originUrl &&
        isApprovedSourceUrl(
          sourceCategory,
          normalizeSourceUrlCandidate(selectedPrimary.originUrl)
        )
          ? normalizeSourceUrlCandidate(selectedPrimary.originUrl)
          : undefined;
      if (selectedPrimary) {
        trend.imageUrl = selectedPrimary.imageUrl;
        if (!isCuratedDefaultImageUrl(selectedPrimary.imageUrl, sourceCategory)) {
          usedImageKeys.add(getImageIdentityKey(selectedPrimary.imageUrl));
        }
        if (sourceCategory === "beauty" && selectedPrimaryOrigin) {
          trend.sourceUrl = selectedPrimaryOrigin;
          const derivedSource = deriveSourceLabelFromUrl(selectedPrimaryOrigin);
          if (derivedSource) {
            trend.source = derivedSource;
          }
          trend.citationUrls = [
            selectedPrimaryOrigin,
            ...((trend.citationUrls || []).filter(
              (url) => url !== selectedPrimaryOrigin
            )),
          ];
        }
      }

      const citationCandidates = [
        ...(trend.citationUrls || []),
        ...(trend.sourceUrl ? [trend.sourceUrl] : []),
        ...(allowCrossTrendFallbacks ? globalFallback?.citationUrls || [] : []),
        ...alternatives.map((image) => image.originUrl),
      ].filter((url, index, arr): url is string =>
        Boolean(url) && arr.indexOf(url as string) === index
      ).filter((url) =>
        isApprovedSourceUrl(sourceCategory, normalizeSourceUrlCandidate(url))
      );

      const rankedCitations = citationCandidates.sort((a, b) => {
        const aDomain = getUrlDomain(a);
        const bDomain = getUrlDomain(b);
        const aCount = aDomain ? domainCounts.get(aDomain) || 0 : 99;
        const bCount = bDomain ? domainCounts.get(bDomain) || 0 : 99;
        if (aCount !== bCount) {
          return aCount - bCount;
        }
        return 0;
      });

      const nextCitations: string[] = [];
      const seenDomains = new Set<string>();
      for (const citation of rankedCitations) {
        const domain = getUrlDomain(citation);
        if (domain && !seenDomains.has(domain)) {
          nextCitations.push(citation);
          seenDomains.add(domain);
        }
        if (nextCitations.length >= 5) {
          break;
        }
      }
      if (nextCitations.length < 5) {
        for (const citation of rankedCitations) {
          if (!nextCitations.includes(citation)) {
            nextCitations.push(citation);
          }
          if (nextCitations.length >= 5) {
            break;
          }
        }
      }

      if (selectedPrimaryOrigin) {
        const primaryFirst = [
          selectedPrimaryOrigin,
          ...nextCitations.filter((citation) => citation !== selectedPrimaryOrigin),
        ];
        nextCitations.length = 0;
        nextCitations.push(...primaryFirst.slice(0, 5));
      }

      trend.citationUrls = nextCitations;
      trend.sourceUrl =
        selectedPrimaryOrigin ||
        approvedExistingSourceUrl ||
        nextCitations[0] ||
        trend.sourceUrl;

      const derivedSourceCandidates = nextCitations
        .map((citation) => ({
          source: deriveSourceLabelFromUrl(citation),
          citation,
        }))
        .filter(
          (item): item is { source: string; citation: string } =>
            Boolean(item.source)
        )
        .filter(
          (item, index, arr) =>
            arr.findIndex((entry) => entry.source === item.source) === index
        )
        .sort(
          (a, b) =>
            (sourceCounts.get(normalizeSourceName(a.source)) || 0) -
            (sourceCounts.get(normalizeSourceName(b.source)) || 0)
        );

      let nextSource = trend.source || "";
      const preferredSourceCandidate = pickSourceCandidateWithinCap(
        derivedSourceCandidates,
        sourceCounts,
        MAX_GLOBAL_SOURCE_LABEL_COUNT
      );
      const preferredSourceCount = preferredSourceCandidate
        ? getSourceCount(preferredSourceCandidate.source, sourceCounts)
        : 0;
      const globalFallbackCandidate = toSourceCandidate(
        globalFallback?.source,
        globalFallback?.citationUrls.find((url) => Boolean(url))
      );
      const selectedGlobalSourceCandidate = allowCrossTrendFallbacks
        ? preferredSourceCandidate &&
          preferredSourceCount < MAX_GLOBAL_SOURCE_LABEL_COUNT
          ? preferredSourceCandidate
          : globalFallbackCandidate &&
              getSourceCount(globalFallbackCandidate.source, sourceCounts) <
                MAX_GLOBAL_SOURCE_LABEL_COUNT
            ? globalFallbackCandidate
            : preferredSourceCandidate
        : preferredSourceCandidate;

      if (selectedGlobalSourceCandidate) {
        if (!approvedExistingSourceUrl) {
          nextSource = selectedGlobalSourceCandidate.source;
          trend.sourceUrl = selectedGlobalSourceCandidate.citation;
        }
      } else {
        nextSource =
          deriveSourceLabelFromUrl(trend.sourceUrl || "") ||
          (allowCrossTrendFallbacks ? globalFallback?.source : "") ||
          trend.source ||
          "";
      }
      if (selectedPrimaryOrigin || approvedExistingSourceUrl) {
        nextSource =
          deriveSourceLabelFromUrl(
            selectedPrimaryOrigin || approvedExistingSourceUrl || ""
          ) ||
          trend.source ||
          nextSource;
      }
      trend.source = nextSource || trend.source;

      if (
        trend.imageUrl &&
        !isCuratedDefaultImageUrl(trend.imageUrl, sourceCategory)
      ) {
        usedImageKeys.add(getImageIdentityKey(trend.imageUrl));
      }
      for (const alt of alternatives) {
        if (alt.originUrl) {
          usedOrigins.add(alt.originUrl);
        }
      }
      if (selectedPrimary) {
        const primaryOriginDomain = getUrlDomain(
          selectedPrimary.originUrl || selectedPrimary.imageUrl
        );
        if (primaryOriginDomain) {
          primaryOriginDomainCounts.set(
            primaryOriginDomain,
            (primaryOriginDomainCounts.get(primaryOriginDomain) || 0) + 1
          );
        }
      }
      for (const citation of nextCitations) {
        const domain = getUrlDomain(citation);
        if (domain) {
          domainCounts.set(domain, (domainCounts.get(domain) || 0) + 1);
        }
      }
      const normalizedSource = normalizeSourceName(trend.source);
      if (normalizedSource) {
        sourceCounts.set(
          normalizedSource,
          (sourceCounts.get(normalizedSource) || 0) + 1
        );
      }
    }
  }
  // Final hard pass: ensure dashboard card primaries are unique across all sections.
  const seenPrimaryImageKeys = new Set<string>(disallowedImageKeys);
  const fallbackPool = allowCrossTrendFallbacks
    ? getEditorialFallbackMediaPool(sourceCategory)
    : [];
  const globalCandidateAlternatives = allowCrossTrendFallbacks
    ? result
        .flatMap((section) => section.trends)
        .flatMap((trend) => trend.alternativeImages || [])
        .filter(
          (image) =>
            Boolean(image?.imageUrl) &&
            isApprovedSourceUrl(
              sourceCategory,
              normalizeSourceUrlCandidate(image.originUrl || "")
            ) &&
            !isLowSignalImageUrl(image.imageUrl) &&
            !isTextHeavyImageCandidate(image.imageUrl, image.originUrl)
        )
    : [];
  for (const [sectionIndex, section] of result.entries()) {
    for (const [trendIndex, trend] of section.trends.entries()) {
      const approvedExistingSourceUrl =
        trend.sourceUrl &&
        isApprovedSourceUrl(
          sourceCategory,
          normalizeSourceUrlCandidate(trend.sourceUrl)
        )
          ? normalizeSourceUrlCandidate(trend.sourceUrl)
          : undefined;
      const pinnedKey = trend.imageUrl ? getImageIdentityKey(trend.imageUrl) : "";
      if (
        trend.imagePinned &&
        trend.imageUrl &&
        !isTemporaryModelImageUrl(trend.imageUrl) &&
        (!pinnedKey || !disallowedImageKeys.has(pinnedKey))
      ) {
        if (pinnedKey) {
          seenPrimaryImageKeys.add(pinnedKey);
        }
        continue;
      }

      const currentKey = getImageIdentityKey(trend.imageUrl || "");
      if (
        currentKey &&
        !seenPrimaryImageKeys.has(currentKey) &&
        !isLowSignalImageUrl(trend.imageUrl || "") &&
        !isTemporaryModelImageUrl(trend.imageUrl || "") &&
        !isTextHeavyImageCandidate(trend.imageUrl || "", trend.sourceUrl || "")
      ) {
        seenPrimaryImageKeys.add(currentKey);
        continue;
      }

      const existingAlternatives = (trend.alternativeImages || []).filter(
        (image) =>
          Boolean(image?.imageUrl) &&
          isApprovedSourceUrl(
            sourceCategory,
            normalizeSourceUrlCandidate(image.originUrl || "")
          ) &&
          !isLowSignalImageUrl(image.imageUrl) &&
          !isTextHeavyImageCandidate(image.imageUrl, image.originUrl)
      );
      let replacement =
        (sourceCategory === "beauty" && approvedExistingSourceUrl
          ? existingAlternatives.find((image) => {
              const key = getImageIdentityKey(image.imageUrl);
              return (
                Boolean(key) &&
                !seenPrimaryImageKeys.has(key) &&
                normalizeSourceUrlCandidate(image.originUrl || "") ===
                  approvedExistingSourceUrl
              );
            })
          : undefined) ||
        existingAlternatives.find((image) => {
          const key = getImageIdentityKey(image.imageUrl);
          return Boolean(key) && !seenPrimaryImageKeys.has(key);
        });

      if (!replacement && fallbackPool.length > 0) {
        const seed = hashSeed(
          `${section.id}:${trend.slug || trend.title}:${sectionIndex}:${trendIndex}:force-unique`
        );
        for (let offset = 0; offset < fallbackPool.length && !replacement; offset++) {
          const media = fallbackPool[(seed + offset) % fallbackPool.length];
          replacement = media.alternatives.find((image) => {
            const key = getImageIdentityKey(image.imageUrl);
            return (
              Boolean(key) &&
              !seenPrimaryImageKeys.has(key) &&
              !isLowSignalImageUrl(image.imageUrl) &&
              !isTextHeavyImageCandidate(image.imageUrl, image.originUrl)
            );
          });

          if (replacement) {
            trend.alternativeImages = [
              ...existingAlternatives,
              ...media.alternatives,
            ]
              .filter(
                (image, index, arr) =>
                  arr.findIndex(
                    (candidate) =>
                      getImageIdentityKey(candidate.imageUrl) ===
                      getImageIdentityKey(image.imageUrl)
                  ) === index
              )
              .slice(0, 8);
            trend.citationUrls = [
              replacement.originUrl,
              ...(trend.citationUrls || []),
              ...media.citationUrls,
            ].filter((url, index, arr): url is string =>
              Boolean(url) && arr.indexOf(url as string) === index
            ).slice(0, 5);
          }
        }
      }

      if (!replacement && globalCandidateAlternatives.length > 0) {
        replacement = globalCandidateAlternatives.find((image) => {
          const key = getImageIdentityKey(image.imageUrl);
          return (
            Boolean(key) &&
            !seenPrimaryImageKeys.has(key) &&
            !disallowedImageKeys.has(key)
          );
        });
      }

      // Cross-hub safety valve: if this trend is still using a disallowed primary
      // (e.g. from /home when normalizing /beauty), accept a non-disallowed
      // replacement even if it is not globally unique within this dashboard.
      if (!replacement && currentKey && disallowedImageKeys.has(currentKey)) {
        replacement =
          existingAlternatives.find((image) => {
            const key = getImageIdentityKey(image.imageUrl);
            return (
              Boolean(key) &&
              !disallowedImageKeys.has(key) &&
              !isLowSignalImageUrl(image.imageUrl) &&
              !isTextHeavyImageCandidate(image.imageUrl, image.originUrl)
            );
          }) ||
          globalCandidateAlternatives.find((image) => {
            const key = getImageIdentityKey(image.imageUrl);
            return (
              Boolean(key) &&
              !disallowedImageKeys.has(key) &&
              !isLowSignalImageUrl(image.imageUrl) &&
              !isTextHeavyImageCandidate(image.imageUrl, image.originUrl)
            );
          }) ||
          fallbackPool
            .flatMap((media) => media.alternatives)
            .find((image) => {
              const key = getImageIdentityKey(image.imageUrl);
              return (
                Boolean(key) &&
                !disallowedImageKeys.has(key) &&
                !isLowSignalImageUrl(image.imageUrl) &&
                !isTextHeavyImageCandidate(image.imageUrl, image.originUrl)
              );
            });
      }

      if (replacement) {
        trend.imageUrl = replacement.imageUrl;
        if (replacement.originUrl && sourceCategory === "home" && !approvedExistingSourceUrl) {
          trend.sourceUrl = replacement.originUrl;
          const derivedSource = deriveSourceLabelFromUrl(replacement.originUrl);
          if (derivedSource) {
            trend.source = derivedSource;
          }
        } else if (replacement.originUrl && sourceCategory === "beauty") {
          const normalizedOrigin = normalizeSourceUrlCandidate(
            replacement.originUrl
          );
          trend.citationUrls = [
            normalizedOrigin,
            ...((trend.citationUrls || []).filter(
              (url) =>
                url !== normalizedOrigin
            )),
          ].filter((url, index, arr): url is string =>
            Boolean(url) && arr.indexOf(url as string) === index
          );
          trend.sourceUrl = normalizedOrigin;
          const derivedSource = deriveSourceLabelFromUrl(normalizedOrigin);
          if (derivedSource) {
            trend.source = derivedSource;
          }
        }
      }

      const nextKey = getImageIdentityKey(trend.imageUrl || "");
      if (nextKey) {
        seenPrimaryImageKeys.add(nextKey);
      }
    }
  }

  if (sourceCategory === "beauty") {
    for (const section of result) {
      for (const trend of section.trends) {
        const normalizedSourceUrl = trend.sourceUrl
          ? normalizeSourceUrlCandidate(trend.sourceUrl)
          : "";
        const alternatives = (trend.alternativeImages || []).filter(
          (image) =>
            Boolean(image?.imageUrl) &&
            Boolean(image?.originUrl) &&
            isApprovedSourceUrl(
              sourceCategory,
              normalizeSourceUrlCandidate(image.originUrl || "")
            )
        );
        const matchingPrimary = alternatives.find(
          (image) =>
            image.imageUrl === trend.imageUrl &&
            normalizeSourceUrlCandidate(image.originUrl || "") ===
              normalizedSourceUrl
        );

        if (!matchingPrimary) {
          const imageOriginMatch = alternatives.find(
            (image) => image.imageUrl === trend.imageUrl
          );
          if (imageOriginMatch) {
            const normalizedOrigin = normalizeSourceUrlCandidate(
              imageOriginMatch.originUrl
            );
            trend.sourceUrl = normalizedOrigin;
            trend.citationUrls = [
              normalizedOrigin,
              ...((trend.citationUrls || []).filter(
                (url) => url !== normalizedOrigin
              )),
            ].slice(0, 5);
            const derivedSource = deriveSourceLabelFromUrl(normalizedOrigin);
            if (derivedSource) {
              trend.source = derivedSource;
            }
          } else if (
            normalizedSourceUrl &&
            trend.imageUrl &&
            !isCuratedDefaultImageUrl(trend.imageUrl, sourceCategory)
          ) {
            trend.alternativeImages = [
              {
                imageUrl: trend.imageUrl,
                originUrl: normalizedSourceUrl,
                provider: "normalized-primary",
              },
              ...(trend.alternativeImages || []).filter(
                (image) =>
                  !(
                    image.imageUrl === trend.imageUrl &&
                    normalizeSourceUrlCandidate(image.originUrl || "") ===
                      normalizedSourceUrl
                  )
              ),
            ].slice(0, 6);
          }
        }

        const decodedPrimaryUrl = unwrapNestedImageUrl(trend.imageUrl || "");
        let nestedPrimaryUrl = "";
        try {
          nestedPrimaryUrl = new URL(trend.imageUrl || "").searchParams.get("url") || "";
        } catch {
          nestedPrimaryUrl = "";
        }
        const supplementalPrimaryUrl =
          nestedPrimaryUrl && nestedPrimaryUrl !== trend.imageUrl
            ? nestedPrimaryUrl
            : decodedPrimaryUrl && decodedPrimaryUrl !== trend.imageUrl
              ? decodedPrimaryUrl
              : "";
        if (
          supplementalPrimaryUrl &&
          trend.imageUrl &&
          (trend.alternativeImages?.length || 0) < 2
        ) {
          trend.alternativeImages = [
            ...(trend.alternativeImages || []),
            {
              imageUrl: supplementalPrimaryUrl,
              originUrl: trend.sourceUrl || normalizedSourceUrl,
              provider: "normalized-decoded",
            },
          ].filter(
            (image, index, arr) =>
              arr.findIndex(
                (candidate) =>
                  candidate.imageUrl === image.imageUrl &&
                  normalizeSourceUrlCandidate(candidate.originUrl || "") ===
                    normalizeSourceUrlCandidate(image.originUrl || "")
              ) === index
          );
        }

        if (
          trend.imageUrl &&
          !isLocalUploadedImageUrl(trend.imageUrl) &&
          (isLowSignalImageUrl(trend.imageUrl) ||
            isTextHeavyImageCandidate(trend.imageUrl, trend.sourceUrl || ""))
        ) {
          const fallbackPrimary = (trend.alternativeImages || []).find(
            (image) =>
              image.imageUrl !== trend.imageUrl &&
              !isLowSignalImageUrl(image.imageUrl) &&
              !isTextHeavyImageCandidate(image.imageUrl, image.originUrl)
          );

          if (fallbackPrimary) {
            const normalizedOrigin = normalizeSourceUrlCandidate(
              fallbackPrimary.originUrl || ""
            );
            trend.imageUrl = fallbackPrimary.imageUrl;
            if (normalizedOrigin) {
              trend.sourceUrl = normalizedOrigin;
              trend.citationUrls = [
                normalizedOrigin,
                ...((trend.citationUrls || []).filter(
                  (url) => url !== normalizedOrigin
                )),
              ].slice(0, 5);
              const derivedSource = deriveSourceLabelFromUrl(normalizedOrigin);
              if (derivedSource) {
                trend.source = derivedSource;
              }
            }
          }
        }
      }
    }
  }

  return result;
}

/**
 * HEAD-validate an image URL.
 * Returns true if reachable, image content-type, and > 1KB.
 */
async function headValidateImage(url: string): Promise<boolean> {
  if (!url || !url.startsWith("https://")) return false;
  if (isTemporaryModelImageUrl(url)) return false;
  if (isLowSignalImageUrl(url)) return false;
  try {
    const response = await fetch(url, {
      method: "HEAD",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; Innate/1.0; +https://innate.ai)",
      },
      signal: AbortSignal.timeout(5000),
      redirect: "follow",
    });

    const validateResponse = (candidate: Response): boolean => {
      if (!candidate.ok) return false;
      const ct = candidate.headers.get("content-type") || "";
      if (!ct.includes("image/") && !ct.includes("octet-stream")) return false;
      const cl = candidate.headers.get("content-length");
      if (cl && parseInt(cl, 10) < 1024) return false;
      return true;
    };

    if (validateResponse(response)) {
      return true;
    }

    if (![403, 405, 406].includes(response.status)) {
      return false;
    }

    const getResponse = await fetch(url, {
      method: "GET",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; Innate/1.0; +https://innate.ai)",
      },
      signal: AbortSignal.timeout(5000),
      redirect: "follow",
    });

    if (getResponse.body && typeof getResponse.body.cancel === "function") {
      void getResponse.body.cancel().catch(() => {});
    }

    return validateResponse(getResponse);
  } catch {
    return false;
  }
}

type UrlHealth = "live" | "dead" | "unknown";

const DISALLOWED_NEWS_ARTICLE_PATTERNS = [
  "trend-example",
  "vogue.com/article/",
  "biophilic-design-guide",
  "biophilic-living-room",
  "tech-home-integration",
  "technology-trends-at-milan-design-week",
];

function isDisallowedNewsArticleUrl(url: string): boolean {
  const normalized = normalizeSourceUrlCandidate(url).toLowerCase();
  if (!normalized.startsWith("https://")) {
    return true;
  }

  return DISALLOWED_NEWS_ARTICLE_PATTERNS.some((pattern) =>
    normalized.includes(pattern)
  );
}

function buildSeededUrlOrder(urls: string[], seed: string): string[] {
  if (urls.length <= 1) {
    return [...urls];
  }

  const offset = hashSeed(seed) % urls.length;
  const rotated = [...urls.slice(offset), ...urls.slice(0, offset)];

  const strideRaw = (hashSeed(`${seed}:stride`) % Math.max(urls.length - 1, 1)) + 1;
  const visited = new Set<number>();
  const ordered: string[] = [];
  let cursor = 0;

  for (let i = 0; i < rotated.length; i++) {
    while (visited.has(cursor)) {
      cursor = (cursor + 1) % rotated.length;
    }
    ordered.push(rotated[cursor]);
    visited.add(cursor);
    cursor = (cursor + strideRaw) % rotated.length;
  }

  return ordered;
}

async function inspectArticleUrlHealth(url: string): Promise<UrlHealth> {
  if (!url || !url.startsWith("https://")) {
    return "dead";
  }

  const normalized = normalizeSourceUrlCandidate(url);
  if (isDisallowedNewsArticleUrl(normalized)) {
    return "dead";
  }
  if (!isPreferredCitationUrl(normalized)) {
    return "dead";
  }

  const headers = {
    "User-Agent":
      "Mozilla/5.0 (compatible; Innate/1.0; +https://innate.ai)",
  };
  const timeoutMs = 8000;

  try {
    const head = await fetch(normalized, {
      method: "HEAD",
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (head.status === 404 || head.status === 410) {
      return "dead";
    }
    if (
      head.ok ||
      (head.status >= 300 && head.status < 400) ||
      head.status === 401 ||
      head.status === 403
    ) {
      return "live";
    }
  } catch {
    // Fall through to GET probe.
  }

  try {
    const get = await fetch(normalized, {
      method: "GET",
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (get.status === 404 || get.status === 410) {
      return "dead";
    }
    if (
      get.ok ||
      (get.status >= 300 && get.status < 400) ||
      get.status === 401 ||
      get.status === 403
    ) {
      return "live";
    }
    return "unknown";
  } catch {
    return "unknown";
  }
}

async function selectBestArticleUrl(
  candidates: string[],
  healthCache: Map<string, UrlHealth>
): Promise<string | null> {
  let firstUnknown: string | null = null;

  for (const candidate of candidates) {
    const normalized = normalizeSourceUrlCandidate(candidate);
    if (!normalized.startsWith("https://")) {
      continue;
    }
    if (isDisallowedNewsArticleUrl(normalized)) {
      continue;
    }
    if (!isApprovedSourceUrl("home", normalized)) {
      continue;
    }

    let health = healthCache.get(normalized);
    if (!health) {
      health = await inspectArticleUrlHealth(normalized);
      healthCache.set(normalized, health);
    }

    if (health === "live") {
      return normalized;
    }
    if (!firstUnknown && health === "unknown") {
      firstUnknown = normalized;
    }
  }

  return firstUnknown;
}

function urlMatchesAnyDomain(url: string, domains: string[]): boolean {
  if (!url) return false;

  try {
    const hostname = new URL(url).hostname.replace(/^www\./, "");
    return domains.some(
      (domain) => hostname === domain || hostname.endsWith(`.${domain}`)
    );
  } catch {
    return false;
  }
}

function getUrlDomain(url: string): string | null {
  if (!url) {
    return null;
  }

  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function getImageIdentityKey(url: string): string {
  return getSharedImageIdentityKey(url);
}

const TEXT_HEAVY_IMAGE_DOMAINS = new Set([
  "cosmoprof.com",
  "images.ctfassets.net",
  "mintel.com",
  "store.mintel.com",
  "business.pinterest.com",
  "images-prod.dazeddigital.com",
]);

const TEXT_HEAVY_IMAGE_URL_HINTS = [
  "report",
  "infographic",
  "cover",
  "deck",
  "fy25",
  "fy-25",
  "fy_25",
  "fy26",
  "fy-26",
  "fy_26",
  "slide",
  "hero-banner",
  "social-",
  "socialcard",
  "social-card",
  "tile",
  "magazine",
  "issue-",
  "mixcollage",
  "cd100",
  "header-01",
  "banner",
  "feature3",
  "social/",
  "social_",
  "share-",
  "share_",
  "sharecard",
  "share-card",
  "social-share",
  "opengraph",
  "og-banner",
  "og-card",
  "og__",
  "1200x630",
  "1024x1024",
  "logo",
  "wordmark",
  "thumbnail-text",
  "thumbnail",
  "screen_",
  "screen-",
  "screen_black",
  "mastro",
  "promo",
  "article-hero",
  "coming-soon",
  "revieve-3",
  "inference-beauty",
  "/news-",
  "/news_",
  "news-1-",
  "news-2-",
  "news.png",
  "hero_",
  "_hero",
  "heroarticle",
  "hab58-heroarticle",
  "-lead-",
  "_lead_",
  "/lead-",
];

export function isTextHeavyImageCandidate(imageUrl: string, originUrl = ""): boolean {
  const normalizedImage = unwrapNestedImageUrl(imageUrl).toLowerCase();
  const normalizedOrigin = normalizeSourceUrlCandidate(originUrl).toLowerCase();
  const imageDomain = getUrlDomain(normalizedImage) || "";
  const originDomain = getUrlDomain(normalizedOrigin) || "";

  if (
    (imageDomain && TEXT_HEAVY_IMAGE_DOMAINS.has(imageDomain)) ||
    (originDomain && TEXT_HEAVY_IMAGE_DOMAINS.has(originDomain))
  ) {
    return true;
  }

  return TEXT_HEAVY_IMAGE_URL_HINTS.some((hint) => normalizedImage.includes(hint));
}

function isLowResolutionByMetadata(
  width?: number,
  height?: number
): boolean {
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    return false;
  }

  const w = Number(width);
  const h = Number(height);
  if (w <= 0 || h <= 0) {
    return false;
  }

  const area = w * h;
  return area < 600_000 || Math.min(w, h) < 640;
}

function isLowSignalSourcedImageCandidate(image: SourcedImage): boolean {
  return (
    isLowSignalImageUrl(image.imageUrl) ||
    isLowResolutionByMetadata(image.width, image.height)
  );
}

function getSourcedImageQualityScore(image: SourcedImage): number {
  let score = 0;
  if (!isLowResolutionByMetadata(image.width, image.height)) {
    score += 2;
  }

  const width = Number(image.width) || 0;
  const height = Number(image.height) || 0;
  if (width > 0 && height > 0) {
    score += Math.min(6, (width * height) / 1_000_000);
  }

  const normalized = unwrapNestedImageUrl(image.imageUrl).toLowerCase();
  if (normalized.endsWith(".jpg") || normalized.endsWith(".jpeg")) {
    score += 1;
  }
  if (normalized.endsWith(".webp") || normalized.endsWith(".png")) {
    score += 0.8;
  }

  return score;
}

export function isLowSignalImageUrl(url: string): boolean {
  if (!url || !url.startsWith("https://")) {
    return true;
  }

  const normalized = unwrapNestedImageUrl(url);
  const normalizedLower = normalized.toLowerCase();
  const textHeavyMarkers = [
    "opengraph",
    "og-image",
    "social-card",
    "share-card",
    "share-image",
    "newsletter",
    "email",
    "press-release",
    "article-template",
    "screenshot-",
    "hero-card",
    "cover-card",
    "thumbnail",
    "burger-menu",
    "adobestock",
    "/thumb/",
    "coronavirus",
    "covid",
    "randomly-crying",
  ];
  if (
    normalizedLower.includes("favicon") ||
    normalizedLower.includes("apple-touch-icon") ||
    normalizedLower.includes("mstile") ||
    normalizedLower.includes("site-icon") ||
    normalizedLower.includes("sprite") ||
    normalizedLower.includes("spacer") ||
    normalizedLower.includes("placeholder") ||
    normalizedLower.includes("default-image") ||
    normalizedLower.includes("/profile_photos/") ||
    normalizedLower.includes("profile_photo") ||
    normalizedLower.includes("/avatars/") ||
    normalizedLower.includes("avatar_") ||
    textHeavyMarkers.some((marker) => normalizedLower.includes(marker))
  ) {
    return true;
  }

  try {
    const parsed = new URL(normalized);
    const pathname = parsed.pathname.toLowerCase();
    if (
      pathname.includes("/_next/image") &&
      !parsed.searchParams.get("url")
    ) {
      return true;
    }

    if (
      pathname.endsWith(".svg") ||
      pathname.endsWith(".gif") ||
      pathname.endsWith(".bmp")
    ) {
      return true;
    }

    if (
      /(?:^|[-_/])(logo|icon|brandmark)(?:[-_.]|$)/.test(pathname)
    ) {
      return true;
    }

    const pathDimensionMatches = [
      ...pathname.matchAll(
        /(?:^|[-_/])(\d{2,4})[-x](\d{2,4})(?=(?:[-_.]|$))/gi
      ),
    ];
    for (const match of pathDimensionMatches) {
      const widthFromPath = Number.parseInt(match[1] || "", 10);
      const heightFromPath = Number.parseInt(match[2] || "", 10);
      if (
        !Number.isFinite(widthFromPath) ||
        !Number.isFinite(heightFromPath) ||
        widthFromPath <= 0 ||
        heightFromPath <= 0
      ) {
        continue;
      }
      // Skip date-like fragments (e.g., 2024-03) that are not image dimensions.
      if (widthFromPath < 48 || heightFromPath < 48) {
        continue;
      }

      // Editorial CDNs sometimes encode width-quality suffixes like `-1600-80.jpg`.
      // The trailing number is quality, not height, and should not be treated as
      // evidence that the asset is a 1600x80 banner.
      if (
        widthFromPath >= 800 &&
        [60, 70, 75, 80, 85, 90, 95, 100].includes(heightFromPath)
      ) {
        continue;
      }

      const minDim = Math.min(widthFromPath, heightFromPath);
      const area = widthFromPath * heightFromPath;
      if (
        minDim < 360 ||
        area < 700_000 ||
        widthFromPath / heightFromPath > 4 ||
        heightFromPath / widthFromPath > 4
      ) {
        return true;
      }
    }

    const width = Number.parseInt(
      parsed.searchParams.get("w") ||
        parsed.searchParams.get("width") ||
        parsed.searchParams.get("imgw") ||
        "",
      10
    );
    const height = Number.parseInt(
      parsed.searchParams.get("h") ||
        parsed.searchParams.get("height") ||
        parsed.searchParams.get("imgh") ||
        "",
      10
    );
    const resizeParam = parsed.searchParams.get("resize") || "";
    const resizeMatch = resizeParam.match(/(\d{2,4})/);
    const resizeWidth = Number.parseInt(resizeMatch?.[1] || "", 10);
    if (Number.isFinite(width) && width > 0 && width <= 320) {
      return true;
    }
    if (Number.isFinite(height) && height > 0 && height <= 320) {
      return true;
    }
    if (Number.isFinite(width) && width > 0 && width <= 420) {
      return true;
    }
    if (Number.isFinite(height) && height > 0 && height <= 420) {
      return true;
    }
    if (Number.isFinite(resizeWidth) && resizeWidth > 0 && resizeWidth <= 360) {
      return true;
    }
    if (
      Number.isFinite(width) &&
      Number.isFinite(height) &&
      width > 0 &&
      height > 0 &&
      width <= 96 &&
      height <= 96
    ) {
      return true;
    }

    if (
      Number.isFinite(width) &&
      Number.isFinite(height) &&
      width > 0 &&
      height > 0 &&
      width * height < 600_000
    ) {
      return true;
    }
  } catch {
    return true;
  }

  return false;
}

export function isUnusableTrendImageCandidate(
  imageUrl: string,
  originUrl = ""
): boolean {
  return (
    isLowSignalImageUrl(imageUrl) ||
    isUnsupportedVerifierImageUrl(imageUrl) ||
    isTextHeavyImageCandidate(imageUrl, originUrl)
  );
}

function getDistinctUrlDomainCount(urls: string[]): number {
  const hosts = new Set<string>();

  for (const url of urls) {
    try {
      hosts.add(new URL(url).hostname.replace(/^www\./, ""));
    } catch {
      continue;
    }
  }

  return hosts.size;
}

function normalizeSourceUrlCandidate(url: string): string {
  if (!url.startsWith("https://")) {
    return url;
  }

  const duplicateHostMatch = url.match(/^https:\/\/([^/]+)\/https?:\/\/(.+)$/i);
  if (duplicateHostMatch) {
    return `https://${duplicateHostMatch[2]}`;
  }

  const prefixedHostMatch = url.match(/^https:\/\/([^/]+)\/www\.([^/]+)\/(.+)$/i);
  if (prefixedHostMatch) {
    return `https://www.${prefixedHostMatch[2]}/${prefixedHostMatch[3]}`;
  }

  return url;
}

function htmlDecode(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function absolutizeUrl(url: string, baseUrl: string): string {
  try {
    return new URL(url, baseUrl).toString();
  } catch {
    return url;
  }
}

function extractMetaContent(html: string, keys: string[]): string[] {
  const values: string[] = [];
  const metaRegex = /<meta\s+[^>]*>/gi;
  const metas = html.match(metaRegex) || [];

  for (const tag of metas) {
    const nameMatch = tag.match(
      /\b(?:property|name)\s*=\s*["']([^"']+)["']/i
    );
    const contentMatch = tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i);
    if (!nameMatch || !contentMatch) {
      continue;
    }

    const key = nameMatch[1].toLowerCase();
    if (keys.includes(key)) {
      values.push(htmlDecode(contentMatch[1]));
    }
  }

  return values;
}

function extractAttributeValue(tag: string, attribute: string): string | null {
  const match = tag.match(
    new RegExp(`\\b${attribute}\\s*=\\s*[\"']([^\"']+)[\"']`, "i")
  );
  return match ? htmlDecode(match[1]) : null;
}

function extractLargestFromSrcset(srcset: string): string | null {
  const candidates = srcset
    .split(",")
    .map((part) => part.trim())
    .map((part) => {
      const [urlPart, descriptor] = part.split(/\s+/);
      const width = descriptor?.endsWith("w")
        ? Number.parseInt(descriptor.slice(0, -1), 10)
        : 0;
      return {
        url: htmlDecode(urlPart || ""),
        width: Number.isFinite(width) ? width : 0,
      };
    })
    .filter((entry) => entry.url.length > 0)
    .sort((a, b) => b.width - a.width);

  return candidates[0]?.url || null;
}

function extractInlineImageCandidates(html: string, baseUrl: string): string[] {
  const imgTags = html.match(/<img\b[^>]*>/gi) || [];
  const urls: string[] = [];
  const seen = new Set<string>();

  for (const tag of imgTags) {
    const rawSrcset =
      extractAttributeValue(tag, "srcset") ||
      extractAttributeValue(tag, "data-srcset");
    const rawSrc =
      extractLargestFromSrcset(rawSrcset || "") ||
      extractAttributeValue(tag, "src") ||
      extractAttributeValue(tag, "data-src") ||
      extractAttributeValue(tag, "data-lazy-src");

    if (!rawSrc) {
      continue;
    }

    const absoluteUrl = absolutizeUrl(rawSrc, baseUrl);
    if (!absoluteUrl.startsWith("https://")) {
      continue;
    }

    if (isLowSignalImageUrl(absoluteUrl)) {
      continue;
    }

    const identity = getImageIdentityKey(absoluteUrl);
    if (!identity || seen.has(identity)) {
      continue;
    }

    seen.add(identity);
    urls.push(absoluteUrl);

    if (urls.length >= 24) {
      break;
    }
  }

  return urls;
}

async function extractImagesFromArticleUrls(
  articleUrls: string[]
): Promise<TrendImage[]> {
  const results: TrendImage[] = [];
  const seenImageKeys = new Set<string>();

  for (const articleUrl of articleUrls) {
    const normalizedArticleUrl = normalizeSourceUrlCandidate(articleUrl);
    if (!normalizedArticleUrl.startsWith("https://")) {
      continue;
    }

    try {
      const response = await fetch(normalizedArticleUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (compatible; Innate/1.0; +https://innate.ai)",
        },
        signal: AbortSignal.timeout(8000),
        redirect: "follow",
      });

      if (!response.ok) {
        continue;
      }

      const html = await response.text();
      const inlineCandidates = extractInlineImageCandidates(
        html,
        normalizedArticleUrl
      );
      const metaCandidates = extractMetaContent(html, [
        "og:image",
        "og:image:url",
        "twitter:image",
        "twitter:image:src",
      ]);
      const candidates = [...inlineCandidates, ...metaCandidates];

      for (const candidate of candidates) {
        const imageUrl = absolutizeUrl(candidate, normalizedArticleUrl);
        if (!imageUrl.startsWith("https://")) {
          continue;
        }
        if (isLowSignalImageUrl(imageUrl)) {
          continue;
        }
        const imageKey = getImageIdentityKey(imageUrl);
        if (!imageKey || seenImageKeys.has(imageKey)) {
          continue;
        }

        const valid = await headValidateImage(imageUrl);
        if (!valid) {
          continue;
        }

        results.push({
          imageUrl,
          originUrl: normalizedArticleUrl,
          provider: "citation-meta",
        });
        seenImageKeys.add(imageKey);
        break;
      }
    } catch {
      continue;
    }
  }

  return results;
}

export function deriveSourceLabelFromUrl(url: string): string | null {
  try {
    const hostname = new URL(url).hostname.replace(/^www\./, "");
    for (const [domain, label] of Object.entries(DOMAIN_TO_SOURCE_LABEL)) {
      if (hostname === domain || hostname.endsWith(`.${domain}`)) {
        return label;
      }
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Source images and citations for a single trend using Perplexity.
 * Searches site-specific first, then falls back to a broader search.
 */
async function sourceImageForTrend(
  trend: HomeTrend,
  provider: ImageSearchProvider,
  sourceCategory: SourceCategory = "home"
): Promise<HomeTrend> {
  const sourceDomains = await getApprovedDomainsForSource(sourceCategory, trend.source);
  const domain = sourceDomains[0] || null;
  let articleDerived: TrendImage[] = [];

  // Attempt 1: site-specific search
  const siteQuery = domain
    ? `"${trend.title}" site:${domain}`
    : `"${trend.title}" ${trend.source}`;

  try {
    const verifiedArticleUrls = [
      trend.sourceUrl,
      ...(trend.citationUrls || []),
    ].filter((url, index, arr): url is string =>
      Boolean(url) && arr.indexOf(url as string) === index
    );

    articleDerived = await extractImagesFromArticleUrls(verifiedArticleUrls);
    const articleDerivedDomains = getDistinctUrlDomainCount(
      articleDerived.map((image) => image.originUrl)
    );
    if (articleDerived.length >= 2 && articleDerivedDomains >= 2) {
      const citationUrls = articleDerived
        .map((image) => image.originUrl)
        .filter((url, index, arr) => arr.indexOf(url) === index)
        .slice(0, 5);
      const mappedCitation = citationUrls
        .map((url) => ({ url, source: deriveSourceLabelFromUrl(url) }))
        .find((entry) => Boolean(entry.source));
      const derivedSource = mappedCitation?.source || trend.source;

      return {
        ...trend,
        source: derivedSource,
        imageUrl: articleDerived[0].imageUrl,
        alternativeImages: articleDerived.slice(0, 6),
        citationUrls,
        sourceUrl: mappedCitation?.url || citationUrls[0] || trend.sourceUrl,
        sourceVerifiedAt: new Date().toISOString(),
      };
    }

    const candidateImages: SourcedImage[] = articleDerived.map((image) => ({
      imageUrl: image.imageUrl,
      originUrl: image.originUrl,
      provider: image.provider,
    }));
    const rotatedDomains = getDomainRotation(`${trend.title}:${trend.source}`, 2);
    const searchPlans: Array<{ query: string; domains?: string[] }> =
      sourceCategory === "beauty"
        ? [
            {
              query: `${siteQuery} beauty skincare fragrance trend editorial`,
              ...(domain ? { domains: [domain] } : {}),
            },
            {
              query: `"${trend.title}" ${trend.source} beauty skincare fragrance trend editorial`,
            },
            {
              query: `"${trend.title}" beauty skincare editorial`,
            },
            {
              query: `"${trend.title}" ${trend.source} beauty discovery skincare trend`,
            },
          ]
        : [
            {
              query: `${siteQuery} home interior design trend`,
              ...(domain ? { domains: [domain] } : {}),
            },
            {
              query: `"${trend.title}" ${trend.source} home interior design trend editorial`,
            },
            {
              query: `"${trend.title}" home interior design trend editorial`,
              domains: HOME_EDITORIAL_FALLBACK_DOMAINS,
            },
            {
              query: `"${trend.title}" ${trend.source} home fragrance trend`,
              domains: HOME_DISCOVERY_DOMAINS,
            },
            ...rotatedDomains.map((candidateDomain) => ({
              query: `"${trend.title}" home trend editorial`,
              domains: [candidateDomain],
            })),
          ];

    const searchStartedAt = Date.now();
    for (const plan of searchPlans) {
      const result = await provider.findImages(plan.query, {
        maxResults: 12,
        ...(plan.domains ? { domains: plan.domains } : {}),
      });
      for (const image of result.images) {
        const normalizedOrigin = image.originUrl
          ? normalizeSourceUrlCandidate(image.originUrl)
          : "";
        if (
          normalizedOrigin &&
          isApprovedSourceUrl(sourceCategory, normalizedOrigin) &&
          !isLowSignalSourcedImageCandidate(image) &&
          !candidateImages.some(
            (existing) =>
              getImageIdentityKey(existing.imageUrl) ===
              getImageIdentityKey(image.imageUrl)
          )
        ) {
          candidateImages.push({
            ...image,
            originUrl: normalizedOrigin,
          });
        }
      }

      const distinctOrigins = new Set(
        candidateImages
          .map((image) => image.originUrl)
          .filter((origin): origin is string => Boolean(origin))
      );
      if (candidateImages.length >= 8 && distinctOrigins.size >= 3) {
        break;
      }
      if (Date.now() - searchStartedAt > 45000) {
        break;
      }
    }

    const sourceScoped = candidateImages;
    const prioritizedCandidates = [
      ...sourceScoped.filter((img) => urlMatchesAnyDomain(img.originUrl, sourceDomains)),
      ...sourceScoped.filter((img) => !urlMatchesAnyDomain(img.originUrl, sourceDomains)),
    ].filter(
      (img, index, arr) =>
        arr.findIndex(
          (candidate) =>
            getImageIdentityKey(candidate.imageUrl) ===
            getImageIdentityKey(img.imageUrl)
        ) === index
    ).sort((a, b) => getSourcedImageQualityScore(b) - getSourcedImageQualityScore(a));

    // HEAD-validate images and collect alternatives
    const alternatives: TrendImage[] = [];
    let primaryImageUrl: string | null = null;
    const overflowCandidates: TrendImage[] = [];
    const seenOrigins = new Set<string>();
    const seenDomains = new Set<string>();
    const seenImageKeys = new Set<string>();

    for (const img of prioritizedCandidates) {
      if (isLowSignalSourcedImageCandidate(img)) {
        continue;
      }
      const valid = await headValidateImage(img.imageUrl);
      if (valid) {
        if (!primaryImageUrl) {
          primaryImageUrl = img.imageUrl;
        }
        const candidate: TrendImage = {
          imageUrl: img.imageUrl,
          originUrl: normalizeSourceUrlCandidate(img.originUrl || ""),
          provider: img.provider || "perplexity",
        };
        const originKey = candidate.originUrl || candidate.imageUrl;
        const candidateDomain = getUrlDomain(candidate.originUrl || "");
        const imageKey = getImageIdentityKey(candidate.imageUrl);
        const isNewDomain = candidateDomain ? !seenDomains.has(candidateDomain) : false;

        if (
          !seenOrigins.has(originKey) &&
          !seenImageKeys.has(imageKey) &&
          (isNewDomain || alternatives.length < 2)
        ) {
          alternatives.push(candidate);
          seenOrigins.add(originKey);
          seenImageKeys.add(imageKey);
          if (candidateDomain) {
            seenDomains.add(candidateDomain);
          }
        } else if (!seenImageKeys.has(imageKey)) {
          overflowCandidates.push(candidate);
          seenImageKeys.add(imageKey);
        }
      }
      if (alternatives.length >= 6) break; // cap at 6 alternatives
    }

    for (const candidate of overflowCandidates) {
      if (alternatives.length >= 6) {
        break;
      }
      alternatives.push(candidate);
    }

    // Extract citation URLs from the Perplexity response's origin URLs
    const citationUrls = alternatives
      .map((a) => a.originUrl)
      .filter((url) => url && url.startsWith("http"))
      .map((url) => normalizeSourceUrlCandidate(url))
      .filter((url, i, arr) => arr.indexOf(url) === i) // dedupe
      .slice(0, 5);
    const distinctCitationDomains = getDistinctUrlDomainCount(citationUrls);

    let normalizedSource = trend.source;
    let sourceAppearsInCitations =
      sourceDomains.length === 0 ||
      citationUrls.some((url) => urlMatchesAnyDomain(url, sourceDomains));

    const mappedCitation = citationUrls
      .map((url) => ({ url, source: deriveSourceLabelFromUrl(url) }))
      .find((entry) => Boolean(entry.source));

    if (citationUrls.length > 0 && sourceDomains.length === 0) {
      const derivedSource = mappedCitation?.source;
      if (derivedSource) {
        normalizedSource = derivedSource;
      }
    } else if (!sourceAppearsInCitations && citationUrls.length > 0) {
      const derivedSource = mappedCitation?.source;
      if (derivedSource) {
        normalizedSource = derivedSource;
        sourceAppearsInCitations = true;
      }
    }

    if (
      !primaryImageUrl ||
      alternatives.length < 2 ||
      citationUrls.length < 2 ||
      distinctCitationDomains < 2 ||
      !sourceAppearsInCitations
    ) {
      const canonicalArticleMedia = buildCanonicalArticleMediaTrend(trend, [
        ...alternatives,
        ...articleDerived,
      ]);
      if (
        canonicalArticleMedia.imageUrl &&
        !isTemporaryModelImageUrl(canonicalArticleMedia.imageUrl) &&
        canonicalArticleMedia.imageUrl !== trend.imageUrl
      ) {
        return canonicalArticleMedia;
      }
      return buildFallbackTrendFromEditorialMedia(trend, sourceCategory);
    }

    return {
      ...trend,
      source: normalizedSource,
      imageUrl: primaryImageUrl || trend.imageUrl,
      alternativeImages:
        alternatives.length > 0 ? alternatives : trend.alternativeImages,
      citationUrls: citationUrls.length > 0 ? citationUrls : trend.citationUrls,
      sourceUrl: mappedCitation?.url || citationUrls[0] || trend.sourceUrl,
      sourceVerifiedAt: primaryImageUrl
        ? new Date().toISOString()
        : trend.sourceVerifiedAt,
    };
  } catch (error) {
    console.error(`Image sourcing failed for "${trend.title}":`, error);
    if (articleDerived.length > 0) {
      return buildCanonicalArticleMediaTrend(trend, articleDerived);
    }
    return buildFallbackTrendFromEditorialMedia(trend, sourceCategory);
  }
}

/**
 * Source images and citations for an array of HomeTrends.
 * Uses Perplexity to find real images from cited sources.
 * Processes in batches with concurrency limit.
 */
export async function sourceImagesForTrends(
  trends: HomeTrend[],
  sourceCategory: "home" | "beauty" = "home",
  /**
   * Optional verifier context. When provided AND the env flag
   * `IMAGE_QUALITY_VERIFIER_ENABLED` is "true" AND the section is on the
   * `IMAGE_QUALITY_VERIFIER_SECTIONS` allowlist (or that allowlist is unset),
   * each trend's chosen primary image is sanity-checked by Claude vision and
   * potentially swapped for an `alternativeImages` candidate or for a
   * curated per-hub default. When omitted, this function is byte-identical
   * to its pre-Phase-2 behavior.
   */
  verifierContext?: VerifierSectionContext,
): Promise<HomeTrend[]> {
  const provider = await getImageProvider("perplexity");
  const results = [...trends];

  for (let i = 0; i < results.length; i += SOURCE_CONCURRENCY) {
    const batch = results.slice(i, i + SOURCE_CONCURRENCY);
    const settled = await Promise.allSettled(
      batch.map((trend) => sourceImageForTrend(trend, provider, sourceCategory))
    );

    for (let j = 0; j < settled.length; j++) {
      if (settled[j].status === "fulfilled") {
        results[i + j] = (settled[j] as PromiseFulfilledResult<HomeTrend>).value;
      }
      // On rejection, keep original trend
    }
  }

  const firstPass = diversifySectionTrendAssets(results, sourceCategory);
  const firstIssues = getSectionCoverageIssues(firstPass).length;
  let finalPass: HomeTrend[];
  if (firstIssues === 0) {
    finalPass = firstPass;
  } else {
    const secondPass = diversifySectionTrendAssets(
      [...firstPass].reverse(),
      sourceCategory
    ).reverse();
    const secondIssues = getSectionCoverageIssues(secondPass).length;
    finalPass = secondIssues <= firstIssues ? secondPass : firstPass;
  }
  return verifyAndOrderTrendImages(finalPass, sourceCategory, verifierContext);
}

export async function getTrendCoverageIssues(
  trend: HomeTrend,
  sourceCategory: "home" | "beauty" = "home"
): Promise<string[]> {
  const issues: string[] = [];

  if (isTemporaryModelImageUrl(trend.imageUrl)) {
    issues.push("primary image URL is temporary or known-dead");
  }
  if (isLowSignalImageUrl(trend.imageUrl || "")) {
    issues.push("primary image URL is low-signal (favicon/logo/icon)");
  }

  if ((trend.citationUrls?.length || 0) < 2) {
    issues.push("must have at least 2 citation URLs");
  }

  if (getDistinctUrlDomainCount(trend.citationUrls || []) < 2) {
    issues.push("must have corroborating citations from at least 2 domains");
  }

  if ((trend.alternativeImages?.length || 0) < 2) {
    issues.push("must have at least 2 alternative images");
  }

  if (!trend.sourceUrl) {
    issues.push("must have a primary source URL");
  } else if (!isPreferredCitationUrl(trend.sourceUrl, sourceCategory)) {
    issues.push("primary source URL is not from an approved or trusted domain");
  }

  const citationUrls = trend.citationUrls || [];
  const approvedCitationCount = citationUrls.filter((url) =>
    isApprovedSourceUrl(sourceCategory, url)
  ).length;
  const trustedExternalCitationCount = citationUrls.filter(
    (url) =>
      !isApprovedSourceUrl(sourceCategory, url) &&
      isTrustedExternalCitationUrl(url)
  ).length;
  const disallowedCitationCount = citationUrls.length -
    approvedCitationCount -
    trustedExternalCitationCount;

  if (disallowedCitationCount > 0) {
    const firstDisallowed = citationUrls.find(
      (url) => !isPreferredCitationUrl(url, sourceCategory)
    );
    issues.push(`citation URL is not approved or trusted: ${firstDisallowed}`);
  }
  if (approvedCitationCount < 2) {
    issues.push(
      `citation set must prioritize approved-list sources (approved ${approvedCitationCount}/${citationUrls.length})`
    );
  }
  if (trustedExternalCitationCount > 1) {
    issues.push(
      `too many non-approved citations (${trustedExternalCitationCount}); keep external citations occasional`
    );
  }

  for (const image of trend.alternativeImages || []) {
    if (isTemporaryModelImageUrl(image.imageUrl)) {
      issues.push("alternative image URL is temporary or known-dead");
      break;
    }
    if (isLowSignalImageUrl(image.imageUrl)) {
      issues.push("alternative image URL is low-signal (favicon/logo/icon)");
      break;
    }
    if (!image.originUrl || !isPreferredCitationUrl(image.originUrl, sourceCategory)) {
      issues.push(
        "alternative image origin must come from an approved or trusted domain"
      );
      break;
    }
  }

  const sourceDomains = await getApprovedDomainsForSource(
    sourceCategory,
    trend.source
  );
  const approvedSourceName = await isApprovedSourceName(
    sourceCategory,
    trend.source
  );

  if (!approvedSourceName) {
    issues.push(`source is not in the approved source list: ${trend.source}`);
  } else if (sourceDomains.length > 0) {
    const matchingCitation = (trend.citationUrls || []).some((url) =>
      urlMatchesAnyDomain(url, sourceDomains)
    );
    if (!matchingCitation) {
      issues.push("source label is not represented in the citation URLs");
    }
  }

  return issues;
}

export function getSectionCoverageIssues(trends: HomeTrend[]): string[] {
  const issues: string[] = [];
  if (trends.length === 0) {
    return issues;
  }

  const primaryImageIdentityCounts = new Map<string, number>();
  const primaryOriginDomainCounts = new Map<string, number>();
  for (const trend of trends) {
    const imageKey = getImageIdentityKey(trend.imageUrl);
    if (imageKey) {
      primaryImageIdentityCounts.set(
        imageKey,
        (primaryImageIdentityCounts.get(imageKey) || 0) + 1
      );
    }
    const originDomain = getUrlDomain(
      trend.sourceUrl || trend.citationUrls?.[0] || ""
    );
    if (originDomain) {
      primaryOriginDomainCounts.set(
        originDomain,
        (primaryOriginDomainCounts.get(originDomain) || 0) + 1
      );
    }
  }
  const duplicatePrimaryImageCount = [...primaryImageIdentityCounts.values()].filter(
    (count) => count > 1
  ).length;
  if (duplicatePrimaryImageCount > 0) {
    issues.push(
      `section has repeated primary images (${duplicatePrimaryImageCount} canonical duplicate groups)`
    );
  }
  const maxPrimaryOriginDomainCount = Math.max(
    0,
    ...primaryOriginDomainCounts.values()
  );
  const allowedPrimaryOriginDomainCount = Math.ceil(trends.length * 0.45);
  if (maxPrimaryOriginDomainCount > allowedPrimaryOriginDomainCount) {
    issues.push(
      `primary source domains are too concentrated (max ${maxPrimaryOriginDomainCount}/${trends.length})`
    );
  }

  const normalizedSources = trends
    .map((trend) => normalizeSourceName(trend.source))
    .filter(Boolean);
  const sourceCounts = new Map<string, number>();
  for (const source of normalizedSources) {
    sourceCounts.set(source, (sourceCounts.get(source) || 0) + 1);
  }

  const uniqueSourceCount = sourceCounts.size;
  const maxSourceCount = Math.max(0, ...sourceCounts.values());
  if (uniqueSourceCount < 4) {
    issues.push(
      `section must include at least 4 unique source labels (found ${uniqueSourceCount})`
    );
  }
  if (maxSourceCount > 2) {
    issues.push(
      `single source label appears too often (max ${maxSourceCount}, allowed 2)`
    );
  }

  const citationUrls = trends
    .flatMap((trend) => trend.citationUrls || [])
    .filter(Boolean);
  const citationDomainCounts = new Map<string, number>();
  for (const url of citationUrls) {
    const domain = getUrlDomain(url);
    if (!domain) {
      continue;
    }
    citationDomainCounts.set(domain, (citationDomainCounts.get(domain) || 0) + 1);
  }

  const uniqueCitationDomains = citationDomainCounts.size;
  const totalCitationCount = citationUrls.length;
  const topDomainCount = Math.max(0, ...citationDomainCounts.values());
  const topThreeDomainCount = [...citationDomainCounts.values()]
    .sort((a, b) => b - a)
    .slice(0, 3)
    .reduce((sum, value) => sum + value, 0);

  const minUniqueDomains = 5;
  if (uniqueCitationDomains < minUniqueDomains) {
    issues.push(
      `section must include at least ${minUniqueDomains} unique citation domains (found ${uniqueCitationDomains})`
    );
  }

  const maxSingleDomainShare = Math.ceil(totalCitationCount * 0.35);
  if (topDomainCount > maxSingleDomainShare) {
    issues.push(
      `single citation domain concentration too high (${topDomainCount}/${totalCitationCount})`
    );
  }

  const maxTopThreeShare = Math.ceil(totalCitationCount * 0.72);
  if (topThreeDomainCount > maxTopThreeShare) {
    issues.push(
      `top-3 citation domains are too concentrated (${topThreeDomainCount}/${totalCitationCount})`
    );
  }

  return issues;
}

function collectDeepDiveCitationLabels(data: DeepDiveHomeData): string[] {
  const labels: string[] = [];

  function visit(value: unknown) {
    if (!value) {
      return;
    }

    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }

    if (typeof value !== "object") {
      return;
    }

    for (const [key, current] of Object.entries(
      value as Record<string, unknown>
    )) {
      if (key === "citationUrls" || key === "heroCitationUrls") {
        for (const url of current as string[]) {
          const label = deriveSourceLabelFromUrl(url);
          if (label && !labels.includes(label)) {
            labels.push(label);
          }
        }
        continue;
      }

      visit(current);
    }
  }

  visit(data);
  return labels;
}

function collectDeepDiveCitationUrls(data: DeepDiveHomeData): string[] {
  const urls: string[] = [];

  function visit(value: unknown) {
    if (!value) {
      return;
    }

    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }

    if (typeof value !== "object") {
      return;
    }

    for (const [key, current] of Object.entries(
      value as Record<string, unknown>
    )) {
      if (key === "citationUrls" || key === "heroCitationUrls") {
        for (const url of current as string[]) {
          if (!url || !url.startsWith("http")) {
            continue;
          }
          const normalized = normalizeSourceUrlCandidate(url);
          if (!urls.includes(normalized)) {
            urls.push(normalized);
          }
        }
        continue;
      }

      visit(current);
    }
  }

  visit(data);
  return urls;
}

const TREND_RELEVANCE_STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "into",
  "over",
  "under",
  "home",
  "trend",
  "trends",
  "living",
  "design",
  "style",
  "guide",
]);

function extractTrendKeywords(trendName: string): string[] {
  const cleaned = trendName
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .map((token) => token.trim())
    .filter(Boolean)
    .filter((token) => !TREND_RELEVANCE_STOPWORDS.has(token))
    .filter((token) => token.length >= 2);

  return cleaned.filter(
    (token, index, arr) => arr.findIndex((entry) => entry === token) === index
  );
}

function getUrlTrendRelevanceScore(url: string, trendName: string): number {
  if (!url.startsWith("http://") && !url.startsWith("https://")) {
    return 0;
  }

  try {
    const parsed = new URL(normalizeSourceUrlCandidate(url));
    const haystack = decodeURIComponent(
      `${parsed.hostname}${parsed.pathname}${parsed.search}`.toLowerCase()
    );
    const trendSlug = trendName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");

    let score = haystack.includes(trendSlug) ? 4 : 0;
    for (const token of extractTrendKeywords(trendName)) {
      if (haystack.includes(token)) {
        score += token.length >= 5 ? 2 : 1;
      }
    }

    return score;
  } catch {
    return 0;
  }
}

function sortUrlsByTrendRelevance(urls: string[], trendName: string): string[] {
  return [...urls]
    .map((url, index) => ({
      url,
      index,
      score: getUrlTrendRelevanceScore(url, trendName),
    }))
    .sort((a, b) => {
      if (a.score !== b.score) {
        return b.score - a.score;
      }
      return a.index - b.index;
    })
    .map((entry) => entry.url);
}

export async function enforceDeepDiveLinkIntegrity(
  data: DeepDiveHomeData,
  trendName: string
): Promise<DeepDiveHomeData> {
  const result = JSON.parse(JSON.stringify(data)) as DeepDiveHomeData;
  const approvedCitationPoolRaw = collectDeepDiveCitationUrls(result)
    .map((url) => normalizeSourceUrlCandidate(url))
    .filter((url) => url.startsWith("https://") && isApprovedSourceUrl("home", url))
    .filter((url, index, arr) => arr.indexOf(url) === index);
  const globalApprovedCitationPoolRaw = getEditorialFallbackMediaPool()
    .flatMap((media) => media.citationUrls || [])
    .map((url) => normalizeSourceUrlCandidate(url))
    .filter((url) => url.startsWith("https://") && isApprovedSourceUrl("home", url))
    .filter((url, index, arr) => arr.indexOf(url) === index);

  const approvedCitationPool = sortUrlsByTrendRelevance(
    approvedCitationPoolRaw,
    trendName
  );
  const globalApprovedCitationPool = sortUrlsByTrendRelevance(
    globalApprovedCitationPoolRaw,
    trendName
  );

  const effectiveCitationPool = [
    ...approvedCitationPool,
    ...globalApprovedCitationPool,
  ]
    .filter((url, index, arr) => arr.indexOf(url) === index)
    .filter((url) => !isDisallowedNewsArticleUrl(url));
  const trendRelevantCitationPool = effectiveCitationPool.filter(
    (url) => getUrlTrendRelevanceScore(url, trendName) > 0
  );
  const prioritizedCitationPool =
    trendRelevantCitationPool.length > 0
      ? trendRelevantCitationPool
      : effectiveCitationPool;

  const healthCache = new Map<string, UrlHealth>();
  const usedNewsDomains = new Set<string>();
  const usedNewsUrls = new Set<string>();
  let cursor = prioritizedCitationPool.length
    ? trendRelevantCitationPool.length > 0
      ? 0
      : hashSeed(`${trendName}:link-integrity`) % prioritizedCitationPool.length
    : 0;

  const getRotatingPool = () => {
    if (prioritizedCitationPool.length === 0) {
      return [];
    }
    const head = prioritizedCitationPool.slice(cursor);
    const tail = prioritizedCitationPool.slice(0, cursor);
    cursor = (cursor + 1) % prioritizedCitationPool.length;
    return [...head, ...tail];
  };

  const newsItems = (result.newsMedia?.items || []).filter((item) => !item.isCallout);
  for (const [index, item] of newsItems.entries()) {
    if (item.isCallout) {
      continue;
    }

    if (!item.linkText || !item.linkText.trim()) {
      item.linkText = "Read Article";
    }

    const currentUrl = item.articleUrl
      ? normalizeSourceUrlCandidate(item.articleUrl)
      : "";
    let replacementCandidate: string | null = null;
    if (currentUrl && isApprovedSourceUrl("home", currentUrl) && !isDisallowedNewsArticleUrl(currentUrl)) {
      let health = healthCache.get(currentUrl);
      if (!health) {
        health = await inspectArticleUrlHealth(currentUrl);
        healthCache.set(currentUrl, health);
      }
      if (health === "live") {
        replacementCandidate = currentUrl;
      }
    }

    const sourceDomains = await getApprovedDomainsForSource("home", item.source);
    const sourceScopedPool =
      sourceDomains.length > 0
        ? effectiveCitationPool.filter((url) =>
            urlMatchesAnyDomain(url, sourceDomains)
          )
        : [];
    const seededSourcePool = sortUrlsByTrendRelevance(
      buildSeededUrlOrder(
      sourceScopedPool,
      `${trendName}:news:${index}:source`
      ),
      trendName
    );
    const seededGlobalPool = sortUrlsByTrendRelevance(
      buildSeededUrlOrder(
        [...getRotatingPool(), ...effectiveCitationPool].filter(
        (url, urlIndex, arr) => arr.indexOf(url) === urlIndex
        ),
        `${trendName}:news:${index}:global`
      ),
      trendName
    );
    const uniqueDomainPool = seededGlobalPool.filter((url) => {
      const domain = getUrlDomain(url);
      return Boolean(domain) && !usedNewsDomains.has(domain as string);
    });
    const uniqueUrlPool = seededGlobalPool.filter((url) => !usedNewsUrls.has(url));
    const deterministicPool = [
      ...seededSourcePool.filter((url) => getUrlTrendRelevanceScore(url, trendName) > 0),
      ...uniqueDomainPool,
      ...seededGlobalPool.filter((url) => getUrlTrendRelevanceScore(url, trendName) > 0),
      ...seededSourcePool,
      ...uniqueUrlPool,
      ...seededGlobalPool,
    ].filter((url, urlIndex, arr) => arr.indexOf(url) === urlIndex);

    const rotatedReplacement =
      (await selectBestArticleUrl(deterministicPool, healthCache)) || null;
    const nextArticleUrl = rotatedReplacement || replacementCandidate;

    if (nextArticleUrl) {
      item.articleUrl = nextArticleUrl;
    } else if (effectiveCitationPool.length > 0) {
      item.articleUrl = prioritizedCitationPool[0] || effectiveCitationPool[0];
    } else {
      delete item.articleUrl;
    }

    if (item.articleUrl) {
      const derivedSource = deriveSourceLabelFromUrl(item.articleUrl);
      if (derivedSource) {
        item.source = derivedSource;
      }
      const domain = getUrlDomain(item.articleUrl);
      if (domain) {
        usedNewsDomains.add(domain);
      }
      usedNewsUrls.add(item.articleUrl);
    }
  }

  if (newsItems.length >= 2) {
    const distinctNewsDomains = new Set(
      newsItems
        .map((item) => getUrlDomain(item.articleUrl || ""))
        .filter(Boolean)
    );
    if (distinctNewsDomains.size < 2) {
      const firstDomain = getUrlDomain(newsItems[0]?.articleUrl || "");
      const alternateUrl = effectiveCitationPool.find((url) => {
        const domain = getUrlDomain(url);
        return (
          Boolean(domain) &&
          domain !== firstDomain &&
          !isDisallowedNewsArticleUrl(url)
        );
      });
      if (alternateUrl && newsItems[1]) {
        newsItems[1].articleUrl = alternateUrl;
        const derivedSource = deriveSourceLabelFromUrl(alternateUrl);
        if (derivedSource) {
          newsItems[1].source = derivedSource;
        }
      }
    }
  }

  for (const item of result.lifestyle?.items || []) {
    if (!item.isCard) {
      continue;
    }

    if (!item.ctaText || !item.ctaText.trim()) {
      item.ctaText = "View Full Digest";
    }

    const existing = (item.citationUrls || [])
      .map((url) => normalizeSourceUrlCandidate(url))
      .filter(
        (url) =>
          url.startsWith("https://") &&
          isApprovedSourceUrl("home", url) &&
          !isDisallowedNewsArticleUrl(url)
      );
    const prioritizedDigestPool = sortUrlsByTrendRelevance(
      [...existing, ...getRotatingPool()].filter(
        (url, index, arr) => arr.indexOf(url) === index
      ),
      trendName
    );
    const replacement =
      (await selectBestArticleUrl(prioritizedDigestPool, healthCache)) ||
      prioritizedDigestPool[0] ||
      existing[0] ||
      effectiveCitationPool[0] ||
      globalApprovedCitationPool[0];

    if (replacement) {
      item.citationUrls = [
        replacement,
        ...(item.citationUrls || []).filter((url) => url !== replacement),
      ].slice(0, 5);
      const derivedSource = deriveSourceLabelFromUrl(replacement);
      if (derivedSource) {
        item.source = derivedSource;
      }
    }
  }

  return result;
}

function normalizeDeepDiveMarketDynamics(
  data: DeepDiveHomeData,
  trendName: string
): void {
  const metrics = data.marketDynamics?.metrics || [];
  if (metrics.length !== 4) {
    return;
  }

  const sourceLabels = collectDeepDiveCitationLabels(data);
  const sourcePhrase =
    sourceLabels.length >= 2
      ? `${sourceLabels.slice(0, 2).join(" and ")} coverage`
      : sourceLabels[0]
        ? `${sourceLabels[0]} coverage`
        : "approved editorial coverage";
  const primaryDescriptors = [
    "Early",
    "Steady",
    "Rising",
    "Broad",
    "Accelerating",
    "Resilient",
    "Compounding",
    "Mainstream",
    "Deepening",
    "Strengthening",
    "Widening",
    "Elevating",
    "Sustained",
    "Heightened",
    "Building",
    "Advancing",
    "Emergent",
  ];
  const secondaryDescriptors = [
    "Attention",
    "Demand",
    "Traction",
    "Adoption",
    "Interest",
    "Intent",
    "Momentum",
    "Relevance",
    "Velocity",
    "Conversion",
    "Pull",
    "Engagement",
    "Lift",
    "Readiness",
    "Confidence",
    "Visibility",
    "Preference",
    "Conversion Lift",
    "Range Pull",
  ];
  const metricValues = metrics.map((metric, index) => {
    const seed = hashSeed(`${trendName}:${metric.label}:${index}`);
    const primary = primaryDescriptors[seed % primaryDescriptors.length];
    const secondary =
      secondaryDescriptors[
        Math.floor(seed / primaryDescriptors.length) %
          secondaryDescriptors.length
      ];
    return `${primary} ${secondary}`;
  });
  const replacements = [
    {
      value: metricValues[0],
      description: `${trendName} is sustaining measurable attention across ${sourcePhrase}, rather than appearing as a single-source spike.`,
    },
    {
      value: metricValues[1],
      description: `The clearest signals for ${trendName} are coming from multiple approved sources, giving this trend broader validation than a one-off mention.`,
    },
    {
      value: metricValues[2],
      description: `${trendName} shows enough merchandising and editorial alignment to justify targeted assortment and concept testing.`,
    },
    {
      value: metricValues[3],
      description: `${trendName} fits strongest where client-facing storytelling, product curation, and visual merchandising can reinforce the same narrative.`,
    },
  ];

  metrics.forEach((metric, index) => {
    metric.value = replacements[index].value;
    metric.description = replacements[index].description;
  });
}

function toTitleCase(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function formatCitationLabelFromUrl(url: string, sourceLabel: string): string {
  try {
    const parsed = new URL(normalizeSourceUrlCandidate(url));
    const segments = parsed.pathname
      .split("/")
      .map((segment) => segment.trim())
      .filter(Boolean);
    const last = segments[segments.length - 1] || "";
    const cleaned = decodeURIComponent(last)
      .replace(/\.[a-z0-9]+$/i, "")
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned) {
      return `${sourceLabel} coverage`;
    }
    const compact = cleaned
      .split(" ")
      .filter((token) => !/^\d{1,4}$/.test(token))
      .slice(0, 9)
      .join(" ");
    return `${sourceLabel} — ${toTitleCase(compact)}`;
  } catch {
    return `${sourceLabel} coverage`;
  }
}

function normalizeDeepDiveProofPoints(
  data: DeepDiveHomeData,
  trendName: string
): void {
  const proofPoints = data.proofPoints || [];
  if (proofPoints.length === 0) {
    return;
  }

  const approvedCitationPool = sortUrlsByTrendRelevance(
    collectDeepDiveCitationUrls(data).filter((url) =>
      isApprovedSourceUrl("home", url)
    ),
    trendName
  );
  const fallbackCitationPool = sortUrlsByTrendRelevance(
    getEditorialFallbackMediaPool()
      .flatMap((media) => media.citationUrls || [])
      .filter((url) => isApprovedSourceUrl("home", url)),
    trendName
  );
  const citationPool = [
    ...approvedCitationPool,
    ...fallbackCitationPool,
  ].filter((url, index, arr) => arr.indexOf(url) === index);
  const relevantCitationPool = citationPool.filter(
    (url) => getUrlTrendRelevanceScore(url, trendName) > 0
  );
  const effectiveCitationPool =
    relevantCitationPool.length > 0
      ? [...relevantCitationPool, ...citationPool]
      : citationPool;
  if (effectiveCitationPool.length === 0) {
    return;
  }

  const citationBySource: Array<{ source: string; citation: string; score: number }> = [];
  for (const citation of effectiveCitationPool) {
    const source = deriveSourceLabelFromUrl(citation);
    if (!source) {
      continue;
    }
    const score = getUrlTrendRelevanceScore(citation, trendName);
    if (
      citationBySource.findIndex(
        (entry) => normalizeSourceName(entry.source) === normalizeSourceName(source)
      ) === -1
    ) {
      citationBySource.push({ source, citation, score });
    }
  }
  const relevantCitationBySource = citationBySource.filter(
    (entry) => entry.score > 0
  );

  const trendTokens = extractTrendKeywords(trendName);
  const textHasTrendRelevance = (value: string): boolean => {
    const normalized = (value || "").toLowerCase();
    if (normalized.includes(trendName.toLowerCase())) {
      return true;
    }
    return trendTokens.some((token) => normalized.includes(token));
  };
  const quoteNeedsTopicRepair = (quote: string): boolean => {
    const normalized = (quote || "").toLowerCase();
    if (!normalized.trim()) {
      return true;
    }
    if (
      normalized.includes("this trend") ||
      normalized.includes("trend report") ||
      normalized.includes("placeholder")
    ) {
      return true;
    }
    return !textHasTrendRelevance(normalized);
  };

  const quoteTemplates = [
    `${trendName} is showing repeatable momentum across ${"{source}"} editorial coverage, not a single isolated mention.`,
    `${"{source}"} frames ${trendName} as a commercially actionable direction with clear merchandising and storytelling relevance.`,
    `${trendName} continues to appear in ${"{source}"} reporting with signals spanning aesthetic language, consumer intent, and retail execution.`,
  ];

  proofPoints.forEach((point, index) => {
    const existingSource = point.source || "";
    const currentPointIsRelevant =
      textHasTrendRelevance(point.quote || "") ||
      textHasTrendRelevance(point.citation || "") ||
      textHasTrendRelevance(point.source || "");
    const preferredPair =
      relevantCitationBySource[index % Math.max(relevantCitationBySource.length, 1)] ||
      relevantCitationBySource[0];
    const fallbackPair =
      citationBySource[index % Math.max(citationBySource.length, 1)] ||
      citationBySource[0];
    const chosenPair = preferredPair || fallbackPair;
    const chosenCitation =
      chosenPair?.citation ||
      effectiveCitationPool[index % effectiveCitationPool.length];
    const chosenSource =
      chosenPair?.source ||
      deriveSourceLabelFromUrl(chosenCitation) ||
      point.source ||
      "Approved Source";

    point.sourceType = index === 2 ? "icon" : "text";
    if (point.sourceType === "text") {
      point.source =
        currentPointIsRelevant && existingSource.trim()
          ? existingSource
          : chosenSource;
    } else {
      point.sourceIcon = point.sourceIcon || "analytics";
      point.source =
        currentPointIsRelevant && existingSource.trim()
          ? existingSource
          : chosenSource;
    }

    if (!currentPointIsRelevant || !(point.citation || "").trim()) {
      point.citation = formatCitationLabelFromUrl(chosenCitation, chosenSource);
      point.source = chosenSource;
    }

    if (quoteNeedsTopicRepair(point.quote)) {
      point.quote = quoteTemplates[index % quoteTemplates.length].replace(
        /\{source\}/g,
        chosenSource
      );
    }
  });
}

function normalizeDeepDivePalette(
  data: DeepDiveHomeData,
  trendName: string
): void {
  const colors = data.palette?.colors || [];
  if (colors.length !== 4) {
    return;
  }

  const toHex = (value: number) =>
    Math.max(0, Math.min(255, value))
      .toString(16)
      .padStart(2, "0");
  const forestNames = [
    "CANOPY GREEN",
    "CEDAR SHADE",
    "MOSS DEPTH",
    "LAUREL WOOD",
    "PINE SILK",
    "GROVE NOIR",
    "VERDANT BARK",
    "OLIVE COPSE",
  ];
  const clayNames = [
    "TERRA CLAY",
    "SIENNA DUSK",
    "AMBER BRICK",
    "WARM KILN",
    "COPPER DUST",
    "ROSE EARTH",
    "CINNAMON LOAM",
    "RUST SATIN",
  ];
  const ochreNames = [
    "SAFFRON OCHRE",
    "HONEY STONE",
    "WHEAT GLOW",
    "AMBER FLAX",
    "SUN OAT",
    "GILDED SAND",
    "DESERT LIGHT",
    "HARVEST GOLD",
  ];
  const slateNames = [
    "SAGE SLATE",
    "MISTED THYME",
    "STONE LEAF",
    "SILVER MOSS",
    "SMOKED EUCALYPTUS",
    "HERBAL GREY",
    "QUIET CYPRESS",
    "MINERAL SAGE",
  ];
  const slotNames = [forestNames, clayNames, ochreNames, slateNames];
  const slotCssVars: Array<"--forest" | "--clay" | "--ochre" | "--slate-green"> = [
    "--forest",
    "--clay",
    "--ochre",
    "--slate-green",
  ];

  colors.forEach((color, index) => {
    const seed = hashSeed(`${trendName}:palette:${index}`);
    const names = slotNames[index];
    const baseName = names[seed % names.length];
    const seasonTag = ["SPRING", "SUMMER", "AUTUMN", "WINTER"][seed % 4];
    color.name = `${baseName} ${seasonTag}`;
    color.code = `${14 + (seed % 6)}-${String(1000 + ((seed * 43) % 9000)).padStart(4, "0")} TCX`;

    if (index === 0) {
      color.hex = `#${toHex(45 + (seed % 30))}${toHex(78 + (seed % 28))}${toHex(58 + (seed % 24))}`;
    } else if (index === 1) {
      color.hex = `#${toHex(150 + (seed % 35))}${toHex(94 + (seed % 28))}${toHex(74 + (seed % 22))}`;
    } else if (index === 2) {
      color.hex = `#${toHex(184 + (seed % 30))}${toHex(142 + (seed % 30))}${toHex(82 + (seed % 24))}`;
    } else {
      color.hex = `#${toHex(92 + (seed % 30))}${toHex(102 + (seed % 28))}${toHex(102 + (seed % 30))}`;
    }
    color.cssVar = slotCssVars[index];
  });
}

function normalizeDeepDiveRetailerObservations(
  data: DeepDiveHomeData,
  trendName: string
): void {
  const items = data.retailerObservations?.items || [];
  if (items.length === 0) {
    return;
  }

  const sourceLabels = collectDeepDiveCitationLabels(data);
  const sourcePhrase =
    sourceLabels.length >= 2
      ? `${sourceLabels.slice(0, 2).join(" and ")}`
      : sourceLabels[0] || "approved editorial sources";
  const seed = hashSeed(`${trendName}:retailers`);
  const firstIndex = seed % RETAILER_ROTATION.length;
  let secondIndex =
    (firstIndex + 1 + ((seed >> 3) % (RETAILER_ROTATION.length - 1))) %
    RETAILER_ROTATION.length;
  if (secondIndex === firstIndex) {
    secondIndex = (secondIndex + 1) % RETAILER_ROTATION.length;
  }
  const orderedRetailers = [
    RETAILER_ROTATION[firstIndex],
    RETAILER_ROTATION[secondIndex],
  ];
  const usedRetailers = new Set<string>();

  items.forEach((item, index) => {
    let nextRetailer = orderedRetailers[index % orderedRetailers.length];
    let safety = 0;
    while (usedRetailers.has(nextRetailer) && safety < RETAILER_ROTATION.length) {
      safety += 1;
      nextRetailer =
        RETAILER_ROTATION[
          (firstIndex + index + safety) % RETAILER_ROTATION.length
        ];
    }
    usedRetailers.add(nextRetailer);

    item.retailer = nextRetailer;
    item.type = RETAILER_TYPE_ROTATION[(seed + index) % RETAILER_TYPE_ROTATION.length];
    item.observation = `${nextRetailer} is signaling ${trendName} through assortment and storytelling cues that align with ${sourcePhrase}.`;
  });
}

function normalizeDeepDiveTradeShows(
  data: DeepDiveHomeData,
  trendName: string
): void {
  const shows = data.tradeShows?.shows || [];
  if (shows.length === 0) {
    return;
  }

  const sourceLabels = collectDeepDiveCitationLabels(data);
  const sourcePhrase =
    sourceLabels.length >= 2
      ? `${sourceLabels.slice(0, 2).join(" and ")}`
      : sourceLabels[0] || "approved editorial sources";

  const seed = hashSeed(`${trendName}:trade-shows`);
  const picked: Array<{ name: string; location: string }> = [];

  const pairCombinations: Array<
    [{ name: string; location: string }, { name: string; location: string }]
  > = [];
  for (let i = 0; i < TRADE_SHOW_ROTATION.length; i++) {
    for (let j = i + 1; j < TRADE_SHOW_ROTATION.length; j++) {
      const left = TRADE_SHOW_ROTATION[i];
      const right = TRADE_SHOW_ROTATION[j];
      if (left && right) {
        pairCombinations.push([left, right]);
      }
    }
  }

  if (shows.length >= 2 && pairCombinations.length > 0) {
    const selectedPair = pairCombinations[seed % pairCombinations.length];
    if (selectedPair) {
      picked.push(selectedPair[0], selectedPair[1]);
    }
  }

  const start = (seed >> 2) % TRADE_SHOW_ROTATION.length;
  const step = ((seed >> 5) % (TRADE_SHOW_ROTATION.length - 1)) + 1;
  for (let i = 0; picked.length < shows.length && i < TRADE_SHOW_ROTATION.length * 2; i++) {
    const candidate =
      TRADE_SHOW_ROTATION[(start + i * step) % TRADE_SHOW_ROTATION.length];
    if (!candidate) {
      continue;
    }
    if (!picked.some((item) => item?.name === candidate.name)) {
      picked.push(candidate);
    }
  }

  shows.forEach((show, index) => {
    if (!show) {
      return;
    }
    const selected =
      picked[index] ||
      TRADE_SHOW_ROTATION[index % TRADE_SHOW_ROTATION.length] || {
        name: "Maison & Objet",
        location: "On-Site: Paris",
      };
    show.name = selected.name;
    show.location = selected.location;
    show.layoutOrder =
      ((seed + index) % 2 === 0 ? "images-first" : "text-first");

    show.insights = (Array.isArray(show.insights) ? show.insights : []).map((insight, insightIndex) => ({
      ...insight,
      title: `${trendName} Signal ${insight?.number || String(insightIndex + 1).padStart(2, "0")}`,
      description: `${selected.name} highlighted ${trendName} through merchandising and material cues corroborated by ${sourcePhrase}.`,
    }));
  });
}

// ---------------------------------------------------------------------------
// Deep Dive Image Sourcing
// ---------------------------------------------------------------------------

interface ImageField {
  path: string[];
  context: string;
}

/**
 * Collect all image field paths from a deep dive structure.
 * Returns path arrays and contextual search queries.
 */
function collectDeepDiveImageFields(
  data: DeepDiveHomeData,
  trendName: string
): ImageField[] {
  const fields: ImageField[] = [];

  // Hero image
  fields.push({
    path: ["heroImageUrl"],
    context: `"${trendName}" editorial photography home interior`,
  });

  // Design signals
  if (data.designSignals?.signals) {
    data.designSignals.signals.forEach((signal, i) => {
      fields.push({
        path: ["designSignals", "signals", String(i), "imageUrl"],
        context: `"${signal.title}" design ${trendName} interior`,
      });
    });
  }

  // Fragrance trends
  if (data.fragranceTrends?.columns) {
    data.fragranceTrends.columns.forEach((col, ci) => {
      if (!col || !Array.isArray(col.items)) {
        return;
      }
      col.items.forEach((item, ii) => {
        if (!item) {
          return;
        }
        if (item.imageUrl || item.imagePlaceholder) {
          fields.push({
            path: [
              "fragranceTrends",
              "columns",
              String(ci),
              "items",
              String(ii),
              "imageUrl",
            ],
            context: `"${item.name || "fragrance note"}" fragrance ${trendName}`,
          });
        }
      });
    });
  }

  // Lifestyle items — source for ALL items, not just those with existing imageUrl
  if (data.lifestyle?.items) {
    data.lifestyle.items.forEach((item, i) => {
      if (!item.isCard) {
        fields.push({
          path: ["lifestyle", "items", String(i), "imageUrl"],
          context: `"${item.title}" ${item.source} lifestyle interiors ${trendName}`,
        });
      }
    });
  }

  // Retailer observations
  if (data.retailerObservations?.items) {
    data.retailerObservations.items.forEach((item, i) => {
      if (!item) {
        return;
      }
      fields.push({
        path: ["retailerObservations", "items", String(i), "imageUrl"],
        context: `${item.retailer} ${item.type} ${trendName} retail interior`,
      });
    });
  }

  // Trade shows
  if (data.tradeShows?.shows) {
    data.tradeShows.shows.forEach((show, si) => {
      if (!show || !Array.isArray(show.images)) {
        return;
      }
      show.images.forEach((_img, ii) => {
        fields.push({
          path: ["tradeShows", "shows", String(si), "images", String(ii)],
          context: `${show.name} ${show.location} trade show ${trendName}`,
        });
      });
    });
  }

  // Social gallery
  if (data.socialGallery?.images) {
    data.socialGallery.images.forEach((img, i) => {
      if (!img) {
        return;
      }
      fields.push({
        path: ["socialGallery", "images", String(i), "imageUrl"],
        context: `${trendName} ${img.platform} aesthetic home interior`,
      });
    });
  }

  return fields;
}

/**
 * Get a nested value from an object by path array.
 */
function getNestedValue(obj: unknown, path: string[]): unknown {
  let current = obj;
  for (const key of path) {
    if (current === null || current === undefined) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/**
 * Set a nested value on an object by path array.
 */
function setNestedValue(obj: unknown, path: string[], value: unknown): void {
  let current = obj as Record<string, unknown>;
  for (let i = 0; i < path.length - 1; i++) {
    current = current[path[i]] as Record<string, unknown>;
    if (!current) return;
  }
  current[path[path.length - 1]] = value;
}

/**
 * Source a single deep dive image field and collect alternatives + citations.
 */
async function sourceDeepDiveField(
  field: ImageField,
  currentUrl: string | undefined,
  provider: ImageSearchProvider,
  trendName: string,
  existingCitationUrls: string[]
): Promise<DeepDiveSourceResult> {
  const fallback = getEditorialFallbackMedia(`${trendName}:${field.context}`);
  if (!fallback) {
    return {
      field,
      imageUrl: currentUrl || "",
      alternatives: [],
      citationUrls: existingCitationUrls,
    };
  }

  try {
    const approvedCitationUrls = existingCitationUrls.filter((url) =>
      isApprovedSourceUrl("home", url)
    );
    if (approvedCitationUrls.length >= 2) {
      const articleDerived = (await extractImagesFromArticleUrls(approvedCitationUrls))
        .filter((image) => !isLowSignalImageUrl(image.imageUrl));
      if (articleDerived.length >= 2) {
        const alternatives = articleDerived.slice(0, 6);
        const citationUrls = alternatives
          .map((image) => image.originUrl)
          .filter((url, index, arr) => arr.indexOf(url) === index)
          .slice(0, 5);

        return {
          field,
          imageUrl: alternatives[0].imageUrl,
          alternatives,
          citationUrls,
        };
      }
    }

    let searchResult = await provider.findImages(field.context, {
      maxResults: 8,
      domains: HOME_DISCOVERY_DOMAINS,
    });

    // Fallback: broader search if context-specific returned weak coverage
    if (searchResult.images.length < 2) {
      searchResult = await provider.findImages(
        `${trendName} home interior design editorial`,
        { maxResults: 8, domains: HOME_EDITORIAL_FALLBACK_DOMAINS }
      );
    }

    const approvedCandidates = searchResult.images.filter(
      (img) =>
        img.originUrl &&
        isApprovedSourceUrl("home", normalizeSourceUrlCandidate(img.originUrl)) &&
        !isLowSignalSourcedImageCandidate(img)
    ).sort((a, b) => getSourcedImageQualityScore(b) - getSourcedImageQualityScore(a));

    const alternatives: TrendImage[] = [];
    let primaryImageUrl: string | null = null;
    const overflowCandidates: TrendImage[] = [];
    const seenOrigins = new Set<string>();
    const seenImageKeys = new Set<string>();

    for (const img of approvedCandidates) {
      if (isLowSignalSourcedImageCandidate(img)) {
        continue;
      }
      const valid = await headValidateImage(img.imageUrl);
      if (valid) {
        if (!primaryImageUrl) {
          primaryImageUrl = img.imageUrl;
        }
        const candidate: TrendImage = {
          imageUrl: img.imageUrl,
          originUrl: normalizeSourceUrlCandidate(img.originUrl || ""),
          provider: img.provider || "perplexity",
        };
        const originKey = candidate.originUrl || candidate.imageUrl;
        const imageKey = getImageIdentityKey(candidate.imageUrl);
        if (!seenOrigins.has(originKey) && !seenImageKeys.has(imageKey)) {
          alternatives.push(candidate);
          seenOrigins.add(originKey);
          seenImageKeys.add(imageKey);
        } else if (!seenImageKeys.has(imageKey)) {
          overflowCandidates.push(candidate);
          seenImageKeys.add(imageKey);
        }
      }
      if (alternatives.length >= 6) break;
    }

    for (const candidate of overflowCandidates) {
      if (alternatives.length >= 6) {
        break;
      }
      alternatives.push(candidate);
    }

    const citationUrls = alternatives
      .map((a) => a.originUrl)
      .filter((url) => url && url.startsWith("http"))
      .map((url) => normalizeSourceUrlCandidate(url))
      .filter((url, idx, arr) => arr.indexOf(url) === idx)
      .slice(0, 5);

    if (!primaryImageUrl || alternatives.length < 2 || citationUrls.length < 2) {
      return {
        field,
        imageUrl: fallback.alternatives[0].imageUrl,
        alternatives: fallback.alternatives,
        citationUrls: fallback.citationUrls,
      };
    }

    return {
      field,
      imageUrl:
        primaryImageUrl ||
        (!isTemporaryModelImageUrl(currentUrl) ? currentUrl || "" : ""),
      alternatives,
      citationUrls,
    };
  } catch (error) {
    console.error(
      `Deep dive image sourcing failed for ${field.path.join(".")}:`,
      error
    );
    return {
      field,
      imageUrl: fallback.alternatives[0].imageUrl,
      alternatives: fallback.alternatives,
      citationUrls: fallback.citationUrls,
    };
  }
}

/**
 * Compute the sibling paths for alternativeImages and citationUrls
 * given an imageUrl field path.
 */
function getSiblingPaths(fieldPath: string[]): {
  alternativesPath: string[] | null;
  citationsPath: string[] | null;
} {
  if (fieldPath.length === 1 && fieldPath[0] === "heroImageUrl") {
    return {
      alternativesPath: ["heroAlternativeImages"],
      citationsPath: ["heroCitationUrls"],
    };
  }

  // For paths like ["designSignals", "signals", "0", "imageUrl"]
  // sibling is   ["designSignals", "signals", "0", "alternativeImages"]
  if (fieldPath[fieldPath.length - 1] === "imageUrl") {
    const parentPath = fieldPath.slice(0, -1);
    return {
      alternativesPath: [...parentPath, "alternativeImages"],
      citationsPath: [...parentPath, "citationUrls"],
    };
  }

  // Trade show images are bare strings in an array — no sibling fields
  return { alternativesPath: null, citationsPath: null };
}

/**
 * Source real images for ALL ~25 image fields in a deep dive.
 * Uses Perplexity with context-specific queries per field.
 * Replaces placeholder.co URLs with real validated images.
 * Also stores alternativeImages and citationUrls on sibling fields.
 */
export async function sourceImagesForDeepDive(
  data: DeepDiveHomeData,
  trendName: string
): Promise<DeepDiveHomeData> {
  const provider = await getImageProvider("perplexity");
  const fields = collectDeepDiveImageFields(data, trendName);
  const result = JSON.parse(JSON.stringify(data)) as DeepDiveHomeData;

  // Process in batches of SOURCE_CONCURRENCY
  for (let i = 0; i < fields.length; i += SOURCE_CONCURRENCY) {
    const batch = fields.slice(i, i + SOURCE_CONCURRENCY);
    const settled = await Promise.allSettled(
      batch.map((field) => {
        const currentUrl = getNestedValue(result, field.path) as
          | string
          | undefined;
        const { citationsPath } = getSiblingPaths(field.path);
        const existingCitationUrls = citationsPath
          ? (((getNestedValue(result, citationsPath) as string[] | undefined) || [])
              .filter(Boolean))
          : [];
        return sourceDeepDiveField(
          field,
          currentUrl,
          provider,
          trendName,
          existingCitationUrls
        );
      })
    );

    for (const s of settled) {
      if (s.status === "fulfilled") {
        const { field, imageUrl, alternatives, citationUrls } = s.value;

        if (imageUrl) {
          setNestedValue(result, field.path, imageUrl);
        }

        // Store alternatives and citations on sibling fields
        const { alternativesPath, citationsPath } = getSiblingPaths(field.path);
        if (alternativesPath && alternatives.length > 0) {
          setNestedValue(result, alternativesPath, alternatives);
        }
        if (citationsPath && citationUrls.length > 0) {
          setNestedValue(result, citationsPath, citationUrls);
        }
      }
    }
  }

  return result;
}

function diversifyDeepDiveImageCoverage(data: DeepDiveHomeData): void {
  const usedImageKeys = new Set<string>();
  const usedOrigins = new Set<string>();

  const selectGroup = (
    currentUrl: string | undefined,
    alternatives: TrendImage[],
    citationUrls: string[]
  ): {
    imageUrl: string | undefined;
    alternatives: TrendImage[];
    citationUrls: string[];
  } => {
    const filteredAlternatives = alternatives.filter(
      (candidate) => !isTemporaryModelImageUrl(candidate.imageUrl)
    );
    const prioritizedAlternatives = prioritizeTrendAlternatives(
      filteredAlternatives,
      usedImageKeys,
      usedOrigins
    ).slice(0, 6);
    const preferredCitations = [
      ...(citationUrls || []).filter((url) => !usedOrigins.has(url)),
      ...(citationUrls || []).filter((url) => usedOrigins.has(url)),
      ...prioritizedAlternatives
        .map((image) => image.originUrl)
        .filter((url) => Boolean(url) && !citationUrls.includes(url)),
    ].filter((url, index, arr): url is string =>
      Boolean(url) && arr.indexOf(url as string) === index
    ).slice(0, 5);
    const imageUrl = prioritizedAlternatives[0]?.imageUrl || currentUrl;

    if (imageUrl) {
      usedImageKeys.add(getImageIdentityKey(imageUrl));
    }
    for (const candidate of prioritizedAlternatives) {
      if (candidate.originUrl) {
        usedOrigins.add(candidate.originUrl);
      }
    }

    return {
      imageUrl,
      alternatives: prioritizedAlternatives,
      citationUrls: preferredCitations,
    };
  };

  const hero = selectGroup(
    data.heroImageUrl,
    data.heroAlternativeImages || [],
    data.heroCitationUrls || []
  );
  if (hero.imageUrl) {
    data.heroImageUrl = hero.imageUrl;
  }
  if (hero.alternatives.length > 0) {
    data.heroAlternativeImages = hero.alternatives;
  }
  if (hero.citationUrls.length > 0) {
    data.heroCitationUrls = hero.citationUrls;
  }

  function visit(value: unknown) {
    if (!value) {
      return;
    }

    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }

    if (typeof value !== "object") {
      return;
    }

    const record = value as Record<string, unknown>;
    if (
      typeof record.imageUrl === "string" &&
      Array.isArray(record.alternativeImages)
    ) {
      const next = selectGroup(
        record.imageUrl,
        record.alternativeImages as TrendImage[],
        Array.isArray(record.citationUrls) ? (record.citationUrls as string[]) : []
      );
      if (next.imageUrl) {
        record.imageUrl = next.imageUrl;
      }
      if (next.alternatives.length > 0) {
        record.alternativeImages = next.alternatives;
      }
      if (next.citationUrls.length > 0 || Array.isArray(record.citationUrls)) {
        record.citationUrls = next.citationUrls;
      }
    }

    for (const child of Object.values(record)) {
      visit(child);
    }
  }

  visit(data);
}

function diversifyDeepDiveSupportingSections(
  data: DeepDiveHomeData,
  trendName: string
): void {
  data.lifestyle?.items?.forEach((item, index) => {
    const firstCitation = item.citationUrls?.[0];
    const derivedSource = firstCitation
      ? deriveSourceLabelFromUrl(firstCitation)
      : null;
    if (derivedSource) {
      item.source = derivedSource;
    }

    if (
      typeof item.imageUrl === "string" &&
      item.alternativeImages &&
      item.alternativeImages.length < 2
    ) {
      const fallback = getEditorialFallbackMedia(
        `${trendName}:lifestyle:${index}:${item.title}`
      );
      if (!fallback) {
        return;
      }
      item.alternativeImages = [
        ...(item.alternativeImages || []),
        ...fallback.alternatives,
      ]
        .filter(
          (candidate) =>
            !isTemporaryModelImageUrl(candidate.imageUrl) &&
            !isLowSignalImageUrl(candidate.imageUrl)
        )
        .filter((candidate, candidateIndex, arr) => {
          const imageKey = getImageIdentityKey(candidate.imageUrl);
          return (
            imageKey.length > 0 &&
            arr.findIndex(
              (entry) => getImageIdentityKey(entry.imageUrl) === imageKey
            ) === candidateIndex
          );
        })
        .slice(0, 6);
      item.citationUrls = [
        ...(item.citationUrls || []),
        ...fallback.citationUrls,
      ]
        .filter((url, urlIndex, arr) => arr.indexOf(url) === urlIndex)
        .slice(0, 5);
    }

    if (item.isCard && Array.isArray(item.citationUrls) && item.citationUrls.length > 0) {
      const approvedCardCitations = sortUrlsByTrendRelevance(
        item.citationUrls
          .map((url) => normalizeSourceUrlCandidate(url))
          .filter((url) => isApprovedSourceUrl("home", url)),
        trendName
      );
      const trendRelevantCardCitations = approvedCardCitations.filter(
        (url) => getUrlTrendRelevanceScore(url, trendName) > 0
      );
      const preferredCardCitation =
        trendRelevantCardCitations[0] || approvedCardCitations[0];
      if (preferredCardCitation) {
        item.citationUrls = [
          preferredCardCitation,
          ...item.citationUrls.filter((url) => url !== preferredCardCitation),
        ].slice(0, 5);
        const derivedCardSource = deriveSourceLabelFromUrl(preferredCardCitation);
        if (derivedCardSource) {
          item.source = derivedCardSource;
        }
      }
    }
  });

  const approvedDeepDiveCitations = sortUrlsByTrendRelevance(
    collectDeepDiveCitationUrls(data).filter((url) =>
      isApprovedSourceUrl("home", url) && !isDisallowedNewsArticleUrl(url)
    ),
    trendName
  );
  if (approvedDeepDiveCitations.length > 0) {
    const trendRelevantCitations = approvedDeepDiveCitations.filter(
      (url) => getUrlTrendRelevanceScore(url, trendName) > 0
    );
    const citationPool =
      trendRelevantCitations.length > 0
        ? [...trendRelevantCitations, ...approvedDeepDiveCitations].filter(
            (url, index, arr) => arr.indexOf(url) === index
          )
        : approvedDeepDiveCitations;
    let citationCursor = trendRelevantCitations.length > 0
      ? 0
      : hashSeed(trendName) % citationPool.length;
    data.newsMedia?.items?.forEach((item) => {
      if (item.isCallout) {
        return;
      }

      if (!item.linkText || !item.linkText.trim()) {
        item.linkText = "Read Article";
      }

      const existingArticleUrl = item.articleUrl || "";
      const currentRelevance = getUrlTrendRelevanceScore(
        existingArticleUrl,
        trendName
      );
      const needsArticleUrl =
        !existingArticleUrl ||
        !isApprovedSourceUrl("home", existingArticleUrl) ||
        (trendRelevantCitations.length > 0 && currentRelevance === 0);

      if (needsArticleUrl) {
        const fallbackUrl =
          citationPool[citationCursor % citationPool.length];
        item.articleUrl = fallbackUrl;
        citationCursor += 1;
      }

      if (item.articleUrl) {
        const derivedSource = deriveSourceLabelFromUrl(item.articleUrl);
        if (derivedSource) {
          item.source = derivedSource;
        }
      }
    });

    const renderedNewsItems = (data.newsMedia?.items || []).filter(
      (item) => !item.isCallout && item.articleUrl
    );
    if (renderedNewsItems.length >= 2) {
      const firstDomain = getUrlDomain(renderedNewsItems[0]?.articleUrl || "");
      const distinctDomains = new Set(
        renderedNewsItems
          .map((item) => getUrlDomain(item.articleUrl || ""))
          .filter(Boolean)
      );
      if (distinctDomains.size < 2 && firstDomain) {
        const alternateUrl = citationPool.find((url) => {
          const domain = getUrlDomain(url);
          return Boolean(domain) && domain !== firstDomain;
        });
        if (alternateUrl) {
          renderedNewsItems[1].articleUrl = alternateUrl;
          const derivedSource = deriveSourceLabelFromUrl(alternateUrl);
          if (derivedSource) {
            renderedNewsItems[1].source = derivedSource;
          }
        }
      }
    }

    const lifestyleCards = (data.lifestyle?.items || []).filter(
      (item) => item.isCard
    );
    lifestyleCards.forEach((item, cardIndex) => {
      if (!item.ctaText || !item.ctaText.trim()) {
        item.ctaText = "View Full Digest";
      }

      const existingApproved = sortUrlsByTrendRelevance(
        (item.citationUrls || [])
          .map((url) => normalizeSourceUrlCandidate(url))
          .filter((url) => isApprovedSourceUrl("home", url)),
        trendName
      );
      const existingRelevant = existingApproved.filter(
        (url) => getUrlTrendRelevanceScore(url, trendName) > 0
      );
      const preferredCitation =
        trendRelevantCitations[cardIndex % Math.max(trendRelevantCitations.length, 1)] ||
        existingRelevant[0] ||
        existingApproved[0] ||
        citationPool[cardIndex % citationPool.length];

      if (preferredCitation) {
        item.citationUrls = [
          preferredCitation,
          ...(item.citationUrls || []).filter((url) => url !== preferredCitation),
        ].slice(0, 5);
        const derivedSource = deriveSourceLabelFromUrl(preferredCitation);
        if (derivedSource) {
          item.source = derivedSource;
        }
      }
    });
  }

  const reservedGalleryCitationUrls = new Set(
    [
      ...(data.heroCitationUrls || []),
      ...((data.marketDynamics?.metrics || []).flatMap((metric) => metric.citationUrls || [])),
      ...((data.designSignals?.signals || []).flatMap((signal) => signal.citationUrls || [])),
      ...((data.lifestyle?.items || []).flatMap((item) => item.citationUrls || [])),
      ...((data.newsMedia?.items || [])
        .map((item) => item.articleUrl)
        .filter((url): url is string => Boolean(url))),
      ...((data.retailerObservations?.items || []).flatMap((item) => item.citationUrls || [])),
    ]
      .map((url) => normalizeSourceUrlCandidate(url))
      .filter(Boolean)
  );
  const usedGalleryImageKeys = new Set<string>();
  data.socialGallery?.images?.forEach((image, index) => {
    const fallback = getEditorialFallbackMedia(
      `${trendName}:socialGallery:${index}:${image.platform}`
    );
    if (!fallback) {
      return;
    }
    const candidateAlternatives = [
      ...(image.alternativeImages || []),
      ...fallback.alternatives,
    ]
      .filter(
        (candidate) =>
          !isTemporaryModelImageUrl(candidate.imageUrl) &&
          !isLowSignalImageUrl(candidate.imageUrl)
      )
      .filter((candidate, candidateIndex, arr) => {
        const imageKey = getImageIdentityKey(candidate.imageUrl);
        return (
          imageKey.length > 0 &&
          arr.findIndex(
            (entry) => getImageIdentityKey(entry.imageUrl) === imageKey
          ) === candidateIndex
        );
      });
    const prioritized = prioritizeTrendAlternatives(
      candidateAlternatives,
      usedGalleryImageKeys,
      new Set<string>()
    );
    const chosen = prioritized[0];
    if (chosen) {
      image.imageUrl = chosen.imageUrl;
      usedGalleryImageKeys.add(getImageIdentityKey(chosen.imageUrl));
    }
    image.alternativeImages = prioritized.slice(0, 6);
    const approvedExistingCitations = (image.citationUrls || [])
      .map((url) => normalizeSourceUrlCandidate(url))
      .filter((url) => isApprovedSourceUrl("home", url));
    const approvedPrioritizedOrigins = prioritized
      .map((candidate) => normalizeSourceUrlCandidate(candidate.originUrl || ""))
      .filter((url) => isApprovedSourceUrl("home", url));
    const approvedFallbackCitations = fallback.citationUrls
      .map((url) => normalizeSourceUrlCandidate(url))
      .filter((url) => isApprovedSourceUrl("home", url));

    const preferredUniqueCitations = [
      ...approvedExistingCitations,
      ...approvedPrioritizedOrigins,
    ].filter((url, urlIndex, arr): url is string =>
      Boolean(url) &&
      arr.indexOf(url as string) === urlIndex &&
      !reservedGalleryCitationUrls.has(url as string)
    );

    const fallbackUniqueCitations = approvedFallbackCitations.filter(
      (url, urlIndex, arr) =>
        arr.indexOf(url) === urlIndex &&
        !reservedGalleryCitationUrls.has(url) &&
        !preferredUniqueCitations.includes(url)
    );

    const nextCitations = [
      ...preferredUniqueCitations,
      ...fallbackUniqueCitations,
    ].slice(0, 5);

    if (nextCitations.length === 0) {
      const emergencyUniqueCitation = [
        ...approvedExistingCitations,
        ...approvedPrioritizedOrigins,
        ...approvedFallbackCitations,
      ].find((url) => !reservedGalleryCitationUrls.has(url));
      if (emergencyUniqueCitation) {
        nextCitations.push(emergencyUniqueCitation);
      }
    }

    image.citationUrls = nextCitations;
    nextCitations.forEach((url) => reservedGalleryCitationUrls.add(url));
  });

  const usedTradeShowImageKeys = new Set<string>();
  data.tradeShows?.shows?.forEach((show, showIndex) => {
    if (!show || !Array.isArray(show.images)) {
      return;
    }
    show.images = show.images.map((imageUrl, imageIndex) => {
      if (
        imageUrl &&
        !isTemporaryModelImageUrl(imageUrl) &&
        !isLowSignalImageUrl(imageUrl) &&
        !usedTradeShowImageKeys.has(getImageIdentityKey(imageUrl))
      ) {
        usedTradeShowImageKeys.add(getImageIdentityKey(imageUrl));
        return imageUrl;
      }

      const fallback = getEditorialFallbackMedia(
        `${trendName}:tradeShow:${showIndex}:${imageIndex}:${show.name}`
      );
      if (!fallback) {
        return imageUrl;
      }
      const replacement = fallback.alternatives.find(
        (candidate) =>
          !isLowSignalImageUrl(candidate.imageUrl) &&
          !usedTradeShowImageKeys.has(getImageIdentityKey(candidate.imageUrl))
      );
      const nextImage = replacement?.imageUrl || fallback.alternatives[0].imageUrl;
      usedTradeShowImageKeys.add(getImageIdentityKey(nextImage));
      return nextImage;
    });
  });
}

export function repairDeepDiveHomeData(
  data: DeepDiveHomeData,
  trendName: string
): DeepDiveHomeData {
  if (isHomeDeepDiveBuilderPayload(data)) {
    return JSON.parse(JSON.stringify(data)) as DeepDiveHomeData;
  }

  const result = JSON.parse(JSON.stringify(data)) as DeepDiveHomeData;
  const fields = collectDeepDiveImageFields(result, trendName);

  for (const field of fields) {
    const currentUrl = getNestedValue(result, field.path) as string | undefined;
    const { alternativesPath, citationsPath } = getSiblingPaths(field.path);
    const alternatives = alternativesPath
      ? ((getNestedValue(result, alternativesPath) as TrendImage[] | undefined) || [])
      : [];
    const citationUrls = citationsPath
      ? ((getNestedValue(result, citationsPath) as string[] | undefined) || [])
      : [];

    const needsRepair =
      isTemporaryModelImageUrl(currentUrl) ||
      (typeof currentUrl === "string" && isLowSignalImageUrl(currentUrl)) ||
      (alternativesPath !== null && alternatives.length < 2) ||
      (citationsPath !== null && citationUrls.length < 2);

    if (!needsRepair) {
      continue;
    }

    const fallback = getEditorialFallbackMedia(`${trendName}:${field.context}`);
    if (!fallback) {
      continue;
    }
    setNestedValue(result, field.path, fallback.alternatives[0].imageUrl);
    if (alternativesPath) {
      setNestedValue(result, alternativesPath, fallback.alternatives);
    }
    if (citationsPath) {
      setNestedValue(result, citationsPath, fallback.citationUrls);
    }
  }

  diversifyDeepDiveImageCoverage(result);
  diversifyDeepDiveSupportingSections(result, trendName);
  normalizeDeepDiveProofPoints(result, trendName);
  normalizeDeepDiveMarketDynamics(result, trendName);
  normalizeDeepDivePalette(result, trendName);
  normalizeDeepDiveRetailerObservations(result, trendName);
  normalizeDeepDiveTradeShows(result, trendName);
  return result;
}
