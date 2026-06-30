import "server-only";

import { z } from "zod";
import path from "path";
import { readFile } from "fs/promises";
import { createHash } from "crypto";
import { runSharedAgentPrompt } from "@/lib/trend-pipeline/providers/shared-agent-sdk-hub";
import type {
  CitationMetadata,
  HomeTrend,
  HomeTrendSection,
  TrendImage,
} from "@/types/home";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ThemeStatus = "PROPOSED" | "UNDER_REVIEW" | "APPROVED" | "REJECTED";

export interface ThemeDraft {
  themeId: string;
  themeName: string;
  why: string;
  temporalTag: "SUSTAINED" | "EMERGING";
  confidence: "HIGH" | "MEDIUM" | "LOW";
  supportingCardSlugs: string[];
  supportingCardTitles: string[];
  dimensions: Record<string, string>;
  thinIntelligence: boolean;
  status: ThemeStatus;
  generatedAtUtc: string;
}

export interface ThemeSynthesisResult {
  themes: ThemeDraft[];
  inputDigestHash: string;
  generatedAtUtc: string;
  model: string;
}

// ---------------------------------------------------------------------------
// Zod schemas for LLM output validation
// ---------------------------------------------------------------------------

const ThemeBriefSchema = z.object({
  theme_name: z.string().min(1),
  why: z.string().min(1),
  temporal_tag: z.enum(["SUSTAINED", "EMERGING"]),
  confidence: z.enum(["HIGH", "MEDIUM", "LOW"]),
  supporting_cards: z.array(z.string().min(1)).min(1),
  dimensions: z.record(z.string(), z.string()).optional().default({}),
  thin_intelligence: z.boolean().optional().default(false),
});

const ThemeBriefsArraySchema = z.array(ThemeBriefSchema).min(1).max(14);

type ThemeBrief = z.infer<typeof ThemeBriefSchema>;

// ---------------------------------------------------------------------------
// Title-to-slug lookup map type
// ---------------------------------------------------------------------------

export interface CardLookupEntry {
  slug: string;
  sectionId: string;
  source?: string;
  sourceUrl?: string;
  citationUrls?: string[];
  citationMetadata?: CitationMetadata[];
  imageUrl: string;
  alternativeImages: TrendImage[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function slugifyThemeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function toConfidenceLabel(
  confidence: "HIGH" | "MEDIUM" | "LOW"
): "High" | "Medium" | "Low" {
  if (confidence === "HIGH") return "High";
  if (confidence === "MEDIUM") return "Medium";
  return "Low";
}

function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength).replace(/\s+\S*$/, "") + "...";
}

function normalizeForCompare(value: string): string {
  return value.trim().toLowerCase();
}

// ---------------------------------------------------------------------------
// 1. buildTrendCardDigest
// ---------------------------------------------------------------------------

export function buildTrendCardDigest(
  sections: HomeTrendSection[]
): { digest: string; titleToSlugMap: Map<string, CardLookupEntry> } {
  const titleToSlugMap = new Map<string, CardLookupEntry>();
  const lines: string[] = ["INTELLIGENCE CARDS:", ""];

  for (const section of sections) {
    const category = section.title;
    for (const trend of section.trends) {
      const confidence = trend.confidence || "Medium";
      const description = truncate(trend.description, 150);

      lines.push(
        `[${category}] "${trend.title}" (${confidence.toUpperCase()} confidence)`
      );
      lines.push(`  ${description}`);
      lines.push("");

      titleToSlugMap.set(trend.title, {
        slug: trend.slug,
        sectionId: section.id,
        source: trend.source,
        sourceUrl: trend.sourceUrl,
        citationUrls: trend.citationUrls || [],
        citationMetadata: trend.citationMetadata || [],
        imageUrl: trend.imageUrl,
        alternativeImages: trend.alternativeImages || [],
      });
    }
  }

  // Add an explicit reference list of valid card names
  lines.push("---");
  lines.push("VALID CARD NAMES (use only these exact names in supporting_cards):");
  for (const title of titleToSlugMap.keys()) {
    lines.push(`- "${title}"`);
  }
  lines.push("");

  return { digest: lines.join("\n"), titleToSlugMap };
}

// ---------------------------------------------------------------------------
// 2. buildThemeSynthesisPrompt
// ---------------------------------------------------------------------------

export const THEME_SYNTHESIS_OUTPUT_FORMAT_INSTRUCTIONS = `
OUTPUT FORMAT — return a JSON array only. No prose. No markdown fences.
Each theme/trend brief is one object:
{
  "theme_name": "Slow Ageing & Longevity",
  "why": "2-3 sentences...",
  "temporal_tag": "SUSTAINED",
  "confidence": "HIGH",
  "supporting_cards": ["Gourmand Goes Grown-Up", "Skin Scents: You But Better"],
  "dimensions": {
    "key_ingredients": "...",
    "fragrance_direction": "...",
    "aesthetic_packaging": "...",
    "consumer_shift": "...",
    "key_products_brands": "...",
    "market_evidence": "..."
  },
  "thin_intelligence": false
}

RULES:
- supporting_cards: ONLY use the exact trend_name strings from the intelligence cards listed above. Do not paraphrase, abbreviate, or invent card names. Copy-paste the exact quoted title from the card list. If a card name is not in the list above, do not include it.
- COHERENCE IS MANDATORY: every supporting card must be DIRECTLY and SUBSTANTIVELY about this theme's core thesis — not merely adjacent, same-category, or loosely associated. If a card only relates tangentially, leave it out. A tight, coherent set of 2-3 genuinely on-theme cards is far better than a padded list. A reader must immediately see why each card belongs.
- The "why" must explicitly account for EVERY supporting card you list — name how each card feeds the theme. If you cannot justify a card in the "why", remove it from supporting_cards. Do not stretch the theme's definition to accommodate an off-topic card.
- dimensions: only include keys that genuinely apply. Omit the rest. dimensions (including market_evidence) must describe THIS theme — never carry over evidence that belongs to a different territory.
- Return EXACTLY 12 theme briefs: 6 with temporal_tag "SUSTAINED" and 6 with temporal_tag "EMERGING".
- SUSTAINED themes are established, building forces that will persist for 2+ years.
- EMERGING themes are gaining momentum now, typically 6-18 months of visible traction.
- Ensure you reach 6 in each category by identifying distinct, genuinely-supported angles within the intelligence. Do not invent themes, and do not pad a theme with unrelated cards just to raise its confidence or hit a count.
- A single intelligence card may support more than one theme ONLY when it is genuinely central to each — not when it is a loose fit for a second theme. Coherence beats coverage: when in doubt, leave the card out.
`.trim();

export function buildIncrementalThemeOutputInstructions(
  targetThemeSection: "sustained-themes" | "emerging-themes"
): string {
  const temporalTag =
    targetThemeSection === "sustained-themes" ? "SUSTAINED" : "EMERGING";
  const horizon =
    targetThemeSection === "sustained-themes"
      ? "established, building forces that will persist for 2+ years"
      : "signals gaining momentum now, typically with 6-18 months of visible traction";

  return `
INCREMENTAL THEME REFRESH OUTPUT FORMAT — return a JSON array only. No prose. No markdown fences.
Return between 0 and 3 genuinely new ${temporalTag.toLowerCase()} theme briefs.
Return [] when there is no genuinely new, non-duplicate ${temporalTag.toLowerCase()} theme.
Do not return the full 12-theme synthesis set during incremental refresh.

Each returned object must use this shape:
{
  "theme_name": "Scent of Calm",
  "why": "2-3 sentences...",
  "temporal_tag": "${temporalTag}",
  "confidence": "HIGH",
  "supporting_cards": ["Exact Intelligence Card Title"],
  "dimensions": {
    "consumer_shift": "...",
    "market_evidence": "..."
  },
  "thin_intelligence": false
}

RULES:
- temporal_tag must be exactly "${temporalTag}"; ${temporalTag} means ${horizon}.
- supporting_cards: ONLY use exact quoted titles from the intelligence card list above.
- COHERENCE IS MANDATORY: every supporting card must be DIRECTLY and SUBSTANTIVELY about this theme's core thesis, not loosely related or merely same-category. The "why" must explain how each listed card feeds the theme; if you cannot justify a card, drop it. A tight 1-2 card on-theme set beats a padded list.
- Do not reword, rename, narrow, broaden, or repackage existing cards listed in the refresh preamble.
- Do not pad the response to hit a count. Clean no-output is better than duplicate or incoherent output.
- dimensions: only include keys that genuinely apply. Omit the rest. dimensions (including market_evidence) must describe THIS theme, never another territory's evidence.
`.trim();
}

export function buildThemeSynthesisPrompt(
  hubPrompt: string,
  cardDigest: string
): string {
  return [hubPrompt, "", cardDigest, "", THEME_SYNTHESIS_OUTPUT_FORMAT_INSTRUCTIONS].join("\n");
}

export function buildIncrementalThemeSynthesisPrompt({
  hubPrompt,
  cardDigest,
  targetThemeSection,
}: {
  hubPrompt: string;
  cardDigest: string;
  targetThemeSection: "sustained-themes" | "emerging-themes";
}): string {
  return [
    hubPrompt,
    "",
    cardDigest,
    "",
    buildIncrementalThemeOutputInstructions(targetThemeSection),
  ].join("\n");
}

// ---------------------------------------------------------------------------
// 3. resolveThemeImages
// ---------------------------------------------------------------------------

export function resolveThemeImages(
  theme: ThemeDraft,
  titleToSlugMap: Map<string, CardLookupEntry>
): { imageUrl: string; alternativeImages: TrendImage[] } {
  const collectedImages: TrendImage[] = [];
  let primaryImageUrl = "";

  for (const title of theme.supportingCardTitles) {
    const entry = titleToSlugMap.get(title);
    if (!entry) continue;

    if (entry.imageUrl && !entry.imageUrl.includes("example.com/missing-image.jpg")) {
      if (!primaryImageUrl) {
        primaryImageUrl = entry.imageUrl;
      }
      // Add the primary image of this card as an alternative
      collectedImages.push({
        imageUrl: entry.imageUrl,
        originUrl: entry.imageUrl,
        provider: "theme-synthesis",
      });
    }

    for (const altImg of entry.alternativeImages) {
      collectedImages.push({
        imageUrl: altImg.imageUrl,
        originUrl: altImg.originUrl,
        provider: altImg.provider,
      });
    }
  }

  // Deduplicate by imageUrl
  const seen = new Set<string>();
  const uniqueImages: TrendImage[] = [];
  for (const img of collectedImages) {
    if (!seen.has(img.imageUrl)) {
      seen.add(img.imageUrl);
      uniqueImages.push(img);
    }
  }

  // The primary is the first card's image; alternatives are the rest
  const alternativeImages = primaryImageUrl
    ? uniqueImages.filter((img) => img.imageUrl !== primaryImageUrl)
    : uniqueImages.slice(1);

  return {
    imageUrl: primaryImageUrl || uniqueImages[0]?.imageUrl || "",
    alternativeImages,
  };
}

function collectUniqueUrls(urls: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];

  for (const url of urls) {
    if (!url) continue;
    const trimmed = url.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    unique.push(trimmed);
  }

  return unique;
}

export function resolveThemeEvidence(
  theme: ThemeDraft,
  titleToSlugMap: Map<string, CardLookupEntry>
): {
  source: string;
  sourceUrl?: string;
  citationUrls: string[];
  citationMetadata?: CitationMetadata[];
} {
  const supportingEntries = theme.supportingCardTitles
    .map((title) => titleToSlugMap.get(title))
    .filter((entry): entry is CardLookupEntry => Boolean(entry));
  const citationUrls = collectUniqueUrls(
    supportingEntries.flatMap((entry) => [
      entry.sourceUrl,
      ...(entry.citationUrls || []),
    ])
  );
  const source =
    supportingEntries.find((entry) => entry.source?.trim())?.source ||
    "Theme Synthesis";

  return {
    source,
    sourceUrl: citationUrls[0],
    citationUrls,
    citationMetadata: supportingEntries.flatMap(
      (entry) => entry.citationMetadata || []
    ),
  };
}

// ---------------------------------------------------------------------------
// 4. resolveSupportingCards (fuzzy title → slug matching)
// ---------------------------------------------------------------------------

function resolveSupportingCards(
  cardTitles: string[],
  titleToSlugMap: Map<string, CardLookupEntry>
): { slugs: string[]; resolvedTitles: string[] } {
  const slugs: string[] = [];
  const resolvedTitles: string[] = [];

  for (const title of cardTitles) {
    // Try exact match first
    const exactEntry = titleToSlugMap.get(title);
    if (exactEntry) {
      slugs.push(exactEntry.slug);
      resolvedTitles.push(title);
      continue;
    }

    // Fuzzy match: trim + lowercase compare
    const normalizedTitle = normalizeForCompare(title);
    let found = false;
    for (const [mapTitle, entry] of Array.from(titleToSlugMap.entries())) {
      if (normalizeForCompare(mapTitle) === normalizedTitle) {
        slugs.push(entry.slug);
        resolvedTitles.push(mapTitle);
        found = true;
        break;
      }
    }

    if (!found) {
      console.warn(
        `[theme-synthesis] Supporting card title not found in map: "${title}"`
      );
    }
  }

  return { slugs, resolvedTitles };
}

// ---------------------------------------------------------------------------
// 5. Theme prompt loader
// ---------------------------------------------------------------------------

export async function loadThemePrompt(hub: "beauty" | "home"): Promise<string> {
  const filePath = path.join(
    process.cwd(),
    "data",
    "prompts",
    "theme-prompts.json"
  );
  const raw = await readFile(filePath, "utf-8");
  const prompts = JSON.parse(raw) as Record<
    string,
    { prompt: string; hub: string }
  >;
  const entry = prompts[hub];
  if (!entry?.prompt) {
    throw new Error(`No theme prompt found for hub "${hub}" in theme-prompts.json`);
  }
  return entry.prompt;
}

// ---------------------------------------------------------------------------
// 6. buildThemeDraft
// ---------------------------------------------------------------------------

function buildThemeDraft(
  brief: ThemeBrief,
  titleToSlugMap: Map<string, CardLookupEntry>,
  generatedAtUtc: string
): ThemeDraft {
  const { slugs, resolvedTitles } = resolveSupportingCards(
    brief.supporting_cards,
    titleToSlugMap
  );

  return {
    themeId: slugifyThemeName(brief.theme_name),
    themeName: brief.theme_name,
    why: brief.why,
    temporalTag: brief.temporal_tag,
    confidence: brief.confidence,
    supportingCardSlugs: slugs,
    supportingCardTitles: resolvedTitles,
    dimensions: brief.dimensions,
    thinIntelligence: brief.thin_intelligence,
    status: "PROPOSED",
    generatedAtUtc,
  };
}

// ---------------------------------------------------------------------------
// 7. themeDraftToHomeTrend
// ---------------------------------------------------------------------------

function themeDraftToHomeTrend(
  theme: ThemeDraft,
  titleToSlugMap: Map<string, CardLookupEntry>
): HomeTrend {
  const { imageUrl, alternativeImages } = resolveThemeImages(
    theme,
    titleToSlugMap
  );
  const evidence = resolveThemeEvidence(theme, titleToSlugMap);

  // Concatenate dimension values for whyItMatters
  const dimensionValues = Object.values(theme.dimensions).filter(Boolean);
  const whyItMatters =
    dimensionValues.length > 0 ? dimensionValues.join(". ") : theme.why;

  return {
    title: theme.themeName,
    description: theme.why,
    slug: theme.themeId,
    confidence: toConfidenceLabel(theme.confidence),
    imageUrl: imageUrl || "https://example.com/missing-image.jpg",
    imageAlt: theme.themeName,
    alternativeImages,
    whyItMatters,
    horizon: theme.temporalTag === "SUSTAINED" ? "Sustained" : "Emerging",
    source: evidence.source,
    sourceUrl: evidence.sourceUrl,
    citationUrls: evidence.citationUrls,
    citationMetadata: evidence.citationMetadata,
  };
}

// ---------------------------------------------------------------------------
// 8. generateThemesForHub — main orchestrator
// ---------------------------------------------------------------------------

export async function generateThemesForHub(options: {
  hub: "beauty" | "home";
  sections: HomeTrendSection[];
  model?: string;
  includeDebug?: boolean;
  promptOverride?: string;
}): Promise<{
  themes: ThemeDraft[];
  sustainedSection: HomeTrendSection;
  emergingSection: HomeTrendSection;
  raw: ThemeSynthesisResult;
  debug?: unknown;
}> {
  const { hub, sections, includeDebug = false } = options;
  const model = options.model?.startsWith("claude-")
    ? options.model
    : "claude-sonnet-4-6";
  const generatedAtUtc = new Date().toISOString();

  // 1. Build trend card digest
  const { digest, titleToSlugMap } = buildTrendCardDigest(sections);

  // 2. Compute input digest hash for caching / dedup
  const inputDigestHash = createHash("sha256")
    .update(digest)
    .digest("hex")
    .slice(0, 16);

  // 3. Load hub-specific theme prompt
  const hubPrompt = options.promptOverride || (await loadThemePrompt(hub));

  // 4. Build full prompt
  const fullPrompt = buildThemeSynthesisPrompt(hubPrompt, digest);

  // 5. Call LLM — synthesis only, no web tools
  const execution = await runSharedAgentPrompt<ThemeBrief[]>({
    prompt: fullPrompt,
    schema: ThemeBriefsArraySchema,
    model,
    allowedTools: [],
    maxBudgetUsd: 3,
    timeoutMs: 0,
    retries: 2,
    includeDebug,
    clientApp: `innate-theme-synthesis-${hub}/0.1`,
  });

  const briefs = execution.parsed;

  // 5b. Validate expected 6+6 split
  const sustainedCount = briefs.filter((b) => b.temporal_tag === "SUSTAINED").length;
  const emergingCount = briefs.filter((b) => b.temporal_tag === "EMERGING").length;
  if (sustainedCount !== 6 || emergingCount !== 6) {
    console.warn(
      `[theme-synthesis] Expected 6 SUSTAINED + 6 EMERGING, got ${sustainedCount} + ${emergingCount}. ` +
        `Total: ${briefs.length}. Proceeding with available themes.`
    );
  }

  // 6. Build ThemeDrafts from briefs
  const themes: ThemeDraft[] = briefs.map((brief) =>
    buildThemeDraft(brief, titleToSlugMap, generatedAtUtc)
  );

  // 7. Split into sustained and emerging
  const sustainedThemes = themes.filter((t) => t.temporalTag === "SUSTAINED");
  const emergingThemes = themes.filter((t) => t.temporalTag === "EMERGING");

  // 8. Convert to HomeTrend arrays
  const sustainedTrends: HomeTrend[] = sustainedThemes.map((theme) =>
    themeDraftToHomeTrend(theme, titleToSlugMap)
  );
  const emergingTrends: HomeTrend[] = emergingThemes.map((theme) =>
    themeDraftToHomeTrend(theme, titleToSlugMap)
  );

  // 9. Build HomeTrendSection objects
  const sustainedSection: HomeTrendSection = {
    id: "sustained-themes",
    title: "Sustained Themes",
    subtitle: "",
    variant: "default",
    trends: sustainedTrends,
  };

  const emergingSection: HomeTrendSection = {
    id: "emerging-themes",
    title: "Emerging Themes",
    subtitle: "",
    variant: "default",
    trends: emergingTrends,
  };

  const raw: ThemeSynthesisResult = {
    themes,
    inputDigestHash,
    generatedAtUtc,
    model,
  };

  return {
    themes,
    sustainedSection,
    emergingSection,
    raw,
    debug: includeDebug ? execution.debug : undefined,
  };
}
