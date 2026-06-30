import { existsSync, readFileSync } from "fs";
import path from "path";
import { readJSON, writeJSON } from "./data";
import { SOURCE_CATEGORY_LABELS } from "./constants";
import type { SourceGroupOption } from "@/types/regeneration";

const SOURCES_DIR = path.join(process.cwd(), "data", "sources");
const SOURCE_REGISTRY_PATH = path.join(
  process.cwd(),
  "data-collection",
  "sources",
  "sources_registry.csv"
);
const HOME_CLIENT_BRIEF_PATH = path.join(
  process.cwd(),
  "data",
  "client-briefs",
  "prompt-1-overview-selection.md"
);

const APPROVED_SOURCE_DOMAINS: Record<"home" | "beauty", string[]> = {
  home: [
    "wgsn.com",
    "trendbible.com",
    "thefuturelaboratory.com",
    "futuresnoops.com",
    "coveteur.com",
    "playbookofbeauty.com",
    "scentmate.com",
    "whowhatwear.com",
    "wokewaves.com",
    "dazeddigital.com",
    "mintel.com",
    "pinterest.com",
    "business.pinterest.com",
    "thedieline.com",
    "glassette.com",
    "collagerie.com",
    "whiterabbitsocial.com",
    "packagingoftheworld.com",
    "pantone.com",
    "sundaytimes.co.uk",
    "you.co.uk",
    "stylist.co.uk",
    "elledecoration.com",
    "elledecoration.co.uk",
    "vogue.com",
    "livingetc.com",
    "homesandgardens.com",
    "houseandgarden.co.uk",
    "housebeautiful.com",
    "countryliving.com",
    "wallpaper.com",
    "dezeen.com",
    "sightunseen.com",
    "yellowtrace.com.au",
    "idealhome.co.uk",
    "homeaccentstoday.com",
    "worldofinteriors.com",
    "architecturaldigest.com",
    "habitusliving.com",
    "dwell.com",
    "kinfolk.com",
    "homesandinteriorsscotland.com",
    "marieclairemaison.com",
    "anthropologie.com",
    "libertylondon.com",
    "oliverbonas.com",
    "westelm.com",
    "wolfandbadger.com",
    "sezane.com",
    "hm.com",
    "arket.com",
    "zarahome.com",
    "kinfill.com",
    "daylesford.com",
    "homecourt.co",
    "saltandstone.com",
    "flamingoestate.com",
    "floralstreet.com",
    "plumandashby.co.uk",
    "wxylondon.com",
    "paddywax.com",
    "loewe.com",
    "mango.com",
    "maisonflaneur.com",
    "halt.co.uk",
    "marksandspencer.com",
    "next.co.uk",
    "tesco.com",
    "ambiente.messefrankfurt.com",
    "messefrankfurt.com",
    "maison-objet.com",
    "luxepack.com",
    "salonemilano.it",
    "topdrawer.co.uk",
    "cosmoprof.com",
    "shoppeobject.com",
    "autumnfair.com",
    "londonhomefragranceshow.com",
    "atlantamarket.com",
    "spate.nyc",
    "instagram.com",
    "tiktok.com",
    "reddit.com",
  ],
  beauty: [
    "mintel.com",
    "wgsn.com",
    "euromonitor.com",
    "vogue.com",
    "allure.com",
    "harpersbazaar.com",
    "selfridges.com",
    "spacenk.com",
    "beautybay.com",
    "cultbeauty.co.uk",
    "sephora.co.uk",
    "diptyqueparis.com",
    "jomalone.co.uk",
    "fentybeauty.com",
    "byredo.com",
    "glossier.com",
    "lush.com",
    "lelabofragrances.com",
    "stories.com",
    "cosmoprof.com",
    "playbookofbeauty.com",
    "wildsmithskin.com",
    "beautymatter.com",
    "beautyindependent.com",
    "britishbeautycouncil.com",
    "businessoffashion.com",
    "cosmeticsbusiness.com",
    "nielseniq.com",
    "thetimes.com",
    "marieclaire.fr",
  ],
};

const SOURCE_NAME_TO_DOMAINS: Record<string, string[]> = {
  "anthropologie": ["anthropologie.com"],
  "architectural digest": ["architecturaldigest.com"],
  "arket": ["arket.com"],
  "ambiente": ["ambiente.messefrankfurt.com", "messefrankfurt.com"],
  "beauty bay": ["beautybay.com"],
  "collagerie": ["collagerie.com"],
  "cosmoprof": ["cosmoprof.com"],
  "country living": ["countryliving.com"],
  "coveteur": ["coveteur.com"],
  "cult beauty": ["cultbeauty.co.uk"],
  "dazed digital": ["dazeddigital.com"],
  "dezeen": ["dezeen.com"],
  "diptyque": ["diptyqueparis.com"],
  "dwell": ["dwell.com"],
  "elle decoration": ["elledecoration.com", "elledecoration.co.uk"],
  "flamingo estate": ["flamingoestate.com"],
  "floral street": ["floralstreet.com"],
  "future snoops": ["futuresnoops.com", "homeaccentstoday.com"],
  "glassette": ["glassette.com"],
  "glossier": ["glossier.com"],
  "habitus": ["habitusliving.com"],
  "h and m home": ["hm.com"],
  "home accents today": ["homeaccentstoday.com"],
  "homecourt": ["homecourt.co"],
  "homes and interiors scotland": ["homesandinteriorsscotland.com"],
  "homes and gardens": ["homesandgardens.com"],
  "house and garden": ["houseandgarden.co.uk"],
  "house beautiful": ["housebeautiful.com"],
  "ideal home": ["idealhome.co.uk"],
  "jo malone": ["jomalone.co.uk"],
  "kinfolk": ["kinfolk.com"],
  "liberty london": ["libertylondon.com"],
  "living etc": ["livingetc.com"],
  "loewe": ["loewe.com"],
  "maison flaneur": ["maisonflaneur.com"],
  "marie claire maison": ["marieclairemaison.com", "marieclaire.fr"],
  "marks and spencer": ["marksandspencer.com"],
  "mintel": ["mintel.com"],
  "nielsen": ["nielsen.com", "nielseniq.com"],
  "niq": ["nielseniq.com", "nielsen.com"],
  "next": ["next.co.uk"],
  "oliver bonas": ["oliverbonas.com"],
  "packaging of the world": ["packagingoftheworld.com"],
  "pantone": ["pantone.com"],
  "paddywax": ["paddywax.com"],
  "pinterest predicts": ["pinterest.com"],
  "playbook of beauty": ["playbookofbeauty.com"],
  "plum and ashby": ["plumandashby.co.uk"],
  "scentmate": ["scentmate.com"],
  "selfridges": ["selfridges.com"],
  "sephora uk": ["sephora.co.uk"],
  "shoppe objet": ["shoppeobject.com"],
  "sight unseen": ["sightunseen.com"],
  "space nk": ["spacenk.com"],
  "spate": ["spate.nyc"],
  "stylist": ["stylist.co.uk"],
  "mail on sunday you magazine": ["you.co.uk"],
  "sunday times style magazine": ["sundaytimes.co.uk", "thetimes.com"],
  "tesco": ["tesco.com"],
  "the future laboratory": ["thefuturelaboratory.com"],
  "the dieline": ["thedieline.com"],
  "trend bible": ["trendbible.com"],
  "and halt": ["halt.co.uk"],
  "vogue": ["vogue.com"],
  "vogue living": ["vogue.com"],
  "wallpaper": ["wallpaper.com"],
  "wallpaper*": ["wallpaper.com"],
  "west elm": ["westelm.com"],
  "white rabbit social": ["whiterabbitsocial.com"],
  "who what wear": ["whowhatwear.com"],
  "wildsmith": ["wildsmithskin.com"],
  "woke waves": ["wokewaves.com"],
  "wolf and badger": ["wolfandbadger.com"],
  "world of interiors": ["worldofinteriors.com"],
  "wgsn": ["wgsn.com"],
  "wxy": ["wxylondon.com"],
  "yellowtrace": ["yellowtrace.com.au"],
  "zara home": ["zarahome.com"],
  "atlanta market": ["atlantamarket.com"],
  "autumn fair": ["autumnfair.com"],
  "beauty independent": ["beautyindependent.com"],
  "beauty matter": ["beautymatter.com"],
  "british beauty council": ["britishbeautycouncil.com"],
  "business of beauty business of fashion": ["businessoffashion.com"],
  "business of beauty": ["businessoffashion.com"],
  "cosmetics business": ["cosmeticsbusiness.com"],
  "instagram": ["instagram.com"],
  "london home fragrance show": ["londonhomefragranceshow.com"],
  "reddit": ["reddit.com"],
  "tiktok": ["tiktok.com"],
};

const EXTRA_HOME_SOURCE_NAMES = [
  "Marks & Spencer",
  "Next",
  "Tesco",
  "Scentmate",
  "Paddywax",
  "&HALT",
  "Shoppe Objet",
  "Autumn Fair",
  "London Home Fragrance Show",
  "Atlanta Market",
  "Spate",
];

const HOME_REGISTRY_EXCLUDE_NAMES = new Set(
  [
    "Aery",
    "Beauty Bay",
    "Byredo",
    "Cosmoprof",
    "Coveteur",
    "Cult Beauty",
    "Dazed Digital",
    "Playbook of Beauty",
    "Packaging of the World",
    "Space NK",
    "The Dieline",
    "Wildsmith",
    "Woke Waves",
    "Luxe Pack",
  ].map((item) => item.toLowerCase())
);

const HOME_REGISTRY_EXCLUDE_GROUPS = new Set(["beautyBrands"]);

export interface SourceData {
  [category: string]: string[];
}

export interface SourceGroupValidationResult {
  sourceGroups?: string[];
  invalidGroups: string[];
  availableGroups: string[];
}

interface SourceRegistryRow {
  source_name: string;
  in_home_sources: string;
  in_beauty_sources: string;
  home_groups: string;
  beauty_groups: string;
  canonical_url: string;
}

/** @deprecated Use SOURCE_CATEGORY_LABELS from lib/constants.ts */
export const CATEGORY_LABELS = SOURCE_CATEGORY_LABELS;

function parseCsvRows<T>(content: string): T[] {
  const lines = content
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    return [];
  }

  const headers = lines[0].split(",").map((entry) => entry.trim());
  return lines.slice(1).map((line) => {
    const values = line.split(",").map((entry) => entry.trim());
    return Object.fromEntries(
      headers.map((header, index) => [header, values[index] || ""])
    ) as T;
  });
}

function getRegistryRows(): SourceRegistryRow[] {
  if (!existsSync(SOURCE_REGISTRY_PATH)) {
    return [];
  }

  return parseCsvRows<SourceRegistryRow>(
    readFileSync(SOURCE_REGISTRY_PATH, "utf8")
  );
}

function getRegistryCanonicalDomainsForCategory(
  category: "home" | "beauty"
): Set<string> {
  const membershipKey =
    category === "beauty" ? "in_beauty_sources" : "in_home_sources";
  const domains = new Set<string>();

  for (const row of getRegistryRows()) {
    if ((row[membershipKey] || "").toLowerCase() !== "yes") {
      continue;
    }

    try {
      const hostname = new URL(row.canonical_url || "").hostname.replace(/^www\./, "");
      if (hostname) {
        domains.add(hostname);
      }
    } catch {
      continue;
    }
  }

  return domains;
}

function getRegistryCanonicalDomainsForSource(
  category: "home" | "beauty",
  source: string
): string[] {
  const membershipKey =
    category === "beauty" ? "in_beauty_sources" : "in_home_sources";
  const normalizedSource = normalizeSourceName(source);
  const domains = new Set<string>();

  for (const row of getRegistryRows()) {
    if ((row[membershipKey] || "").toLowerCase() !== "yes") {
      continue;
    }
    if (normalizeSourceName(row.source_name) !== normalizedSource) {
      continue;
    }

    try {
      const hostname = new URL(row.canonical_url || "").hostname.replace(/^www\./, "");
      if (hostname) {
        domains.add(hostname);
      }
    } catch {
      continue;
    }
  }

  return [...domains];
}

function resolveSourcePath(category: string): string {
  const filename = category === "beauty" ? "beauty-sources.json" : "home-sources.json";
  return path.join(SOURCES_DIR, filename);
}

function parseRegistryGroupList(value: string): string[] {
  return value
    .split(/[|;]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function mergeRegistrySources(
  category: "home" | "beauty",
  sourceData: SourceData
): SourceData {
  const membershipKey =
    category === "beauty" ? "in_beauty_sources" : "in_home_sources";
  const groupKey = category === "beauty" ? "beauty_groups" : "home_groups";
  const mergedEntries = Object.entries(sourceData).map(([group, names]) => [
    group,
    [...new Set(names)],
  ]);
  const merged = Object.fromEntries(mergedEntries) as SourceData;

  for (const row of getRegistryRows()) {
    if ((row[membershipKey] || "").toLowerCase() !== "yes") {
      continue;
    }

    if (category === "home") {
      const normalizedName = (row.source_name || "").trim().toLowerCase();
      const groups = parseRegistryGroupList(row[groupKey] || "");
      if (HOME_REGISTRY_EXCLUDE_NAMES.has(normalizedName)) {
        continue;
      }
      if (groups.some((group) => HOME_REGISTRY_EXCLUDE_GROUPS.has(group))) {
        continue;
      }
    }

    const groups = parseRegistryGroupList(row[groupKey] || "");
    if (groups.length === 0) {
      groups.push("online");
    }

    for (const group of groups) {
      if (!merged[group]) {
        merged[group] = [];
      }
      if (!merged[group].includes(row.source_name)) {
        merged[group].push(row.source_name);
      }
    }
  }

  return merged;
}

/**
 * Returns raw source data for a category.
 * @param category - "home", "home-overview", or "beauty"
 */
export async function getSources(category: string): Promise<SourceData> {
  const normalizedCategory = category === "beauty" ? "beauty" : "home";
  const base = await readJSON<SourceData>(resolveSourcePath(category));
  return mergeRegistrySources(normalizedCategory, base);
}

export function normalizeSourceName(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }

  const normalized = value
    .toLowerCase()
    .split(",")[0]
    .replace(/[*]/g, "")
    .replace(/&/g, " and ")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  const aliases: Record<string, string> = {
    "ad": "architectural digest",
    "ambiente trends 26 official press release messe frankfurt": "ambiente",
    "elle decor": "elle decoration",
    "homes and garden": "homes and gardens",
    "homes and gardens": "homes and gardens",
    "house and gardens": "house and garden",
    "niq": "nielsen",
    "trend bible the big picture 2026 macro trends report home interiors":
      "trend bible",
  };

  return aliases[normalized] || normalized;
}

export async function getApprovedSourceNames(category: string): Promise<Set<string>> {
  const sources = await getSources(category);
  const names = Object.values(sources)
    .flat()
    .map((item) => normalizeSourceName(item));
  const registryNames = getRegistryRows()
    .filter((row) =>
      category === "beauty"
        ? (row.in_beauty_sources || "").toLowerCase() === "yes"
        : (row.in_home_sources || "").toLowerCase() === "yes"
    )
    .map((row) => normalizeSourceName(row.source_name));

  if (category !== "beauty") {
    names.push(...EXTRA_HOME_SOURCE_NAMES.map((item) => normalizeSourceName(item)));
  }

  return new Set([...names, ...registryNames]);
}

export async function isApprovedSourceName(
  category: string,
  source: string
): Promise<boolean> {
  const approvedNames = await getApprovedSourceNames(category);
  return approvedNames.has(normalizeSourceName(source));
}

export function getApprovedSourceDomains(
  category: string
): Set<string> {
  const key = category === "beauty" ? "beauty" : "home";
  return new Set([
    ...APPROVED_SOURCE_DOMAINS[key],
    ...getRegistryCanonicalDomainsForCategory(key),
  ]);
}

export async function getApprovedDomainsForSource(
  category: string,
  source: string
): Promise<string[]> {
  const normalized = normalizeSourceName(source);
  const approvedNames = await getApprovedSourceNames(category);

  if (!approvedNames.has(normalized)) {
    return [];
  }

  return [
    ...new Set([
      ...(SOURCE_NAME_TO_DOMAINS[normalized] || []),
      ...getRegistryCanonicalDomainsForSource(
        category === "beauty" ? "beauty" : "home",
        source
      ),
    ]),
  ];
}

export function isApprovedSourceUrl(category: string, url: string): boolean {
  if (!url.startsWith("http://") && !url.startsWith("https://")) {
    return false;
  }

  let hostname = "";
  try {
    hostname = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return false;
  }

  const approvedDomains = getApprovedSourceDomains(category);
  for (const domain of approvedDomains) {
    if (hostname === domain || hostname.endsWith(`.${domain}`)) {
      return true;
    }
  }

  return false;
}

/**
 * Saves source data for a category.
 * @param category - "home" or "beauty"
 */
export async function saveSources(
  category: string,
  sources: SourceData
): Promise<void> {
  await writeJSON(resolveSourcePath(category), sources);
}

function getExtendedClientHomeSourcePack(): string {
  if (!existsSync(HOME_CLIENT_BRIEF_PATH)) {
    return "";
  }

  const brief = readFileSync(HOME_CLIENT_BRIEF_PATH, "utf-8");
  const startMarker = "### Source list (as provided by the brand)";
  const endMarker = "## Latest trend categories";
  const start = brief.indexOf(startMarker);
  const end = brief.indexOf(endMarker);

  if (start === -1 || end === -1 || end <= start) {
    return "";
  }

  return brief
    .slice(start, end)
    .replace(startMarker, "Extended Client Brief Source Pack:")
    .trim();
}

/**
 * Returns a formatted string of sources for prompt injection.
 * @param category - "home" or "beauty"
 */
export async function getSourceList(category: string): Promise<string> {
  return getSourceListForGroups(category);
}

export async function getSourceGroupOptions(
  category: string
): Promise<SourceGroupOption[]> {
  let sources: SourceData;
  try {
    sources = await getSources(category);
  } catch {
    return [];
  }

  return Object.entries(sources).map(([key, items]) => ({
    key,
    label: SOURCE_CATEGORY_LABELS[key] || key,
    count: items.length,
  }));
}

export async function validateSourceGroups(
  category: string,
  sourceGroups?: string[]
): Promise<SourceGroupValidationResult> {
  let sources: SourceData;
  try {
    sources = await getSources(category);
  } catch {
    return {
      sourceGroups: undefined,
      invalidGroups: sourceGroups ? [...new Set(sourceGroups)] : [],
      availableGroups: [],
    };
  }

  const availableGroups = Object.keys(sources);
  if (!sourceGroups) {
    return { sourceGroups: undefined, invalidGroups: [], availableGroups };
  }

  const normalized = [
    ...new Set(sourceGroups.map((group) => group.trim()).filter(Boolean)),
  ];
  const valid = normalized.filter((group) => group in sources);
  const invalidGroups = normalized.filter((group) => !(group in sources));

  return {
    sourceGroups: valid.length > 0 ? valid : undefined,
    invalidGroups,
    availableGroups,
  };
}

export async function getSourceListForGroups(
  category: string,
  sourceGroups?: string[]
): Promise<string> {
  let sources: SourceData;
  try {
    sources = await getSources(category);
  } catch {
    return "";
  }

  const requestedGroups = new Set((sourceGroups || []).filter((group) => group in sources));
  const useAllGroups = requestedGroups.size === 0;

  const lines: string[] = [];
  for (const [key, items] of Object.entries(sources)) {
    if (!useAllGroups && !requestedGroups.has(key)) {
      continue;
    }
    const label = SOURCE_CATEGORY_LABELS[key] || key;
    lines.push(`${label}: ${items.join(", ")}`);
  }

  if (category !== "beauty") {
    const extendedSourcePack = getExtendedClientHomeSourcePack();
    if (extendedSourcePack) {
      lines.push("", extendedSourcePack);
    }
  }

  return lines.join("\n");
}
