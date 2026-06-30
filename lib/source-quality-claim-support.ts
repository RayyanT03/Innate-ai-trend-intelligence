export type SourceClaimAtomType =
  | "number"
  | "currency"
  | "percentage"
  | "timeframe"
  | "year"
  | "brand";

export interface SourceClaimAtom {
  value: string;
  type: SourceClaimAtomType;
}

const COMMON_TITLE_WORDS = new Set([
  "A",
  "An",
  "And",
  "As",
  "At",
  "For",
  "From",
  "Home",
  "Beauty",
  "In",
  "Into",
  "Of",
  "On",
  "Or",
  "The",
  "To",
  "Trend",
  "Trends",
  "UK",
  "US",
  "EU",
  "European",
]);

const HOST_LABELS: Record<string, string> = {
  "a-d.com.au": "Australian Design Review",
  "beautymatter.com": "BeautyMatter",
  "boots.com": "Boots",
  "boots-uk.com": "Boots UK",
  "businessoffashion.com": "Business of Fashion",
  "candlejarwholesale.com": "CandleJarWholesale",
  "candlescience.com": "CandleScience",
  "cosmeticsbusiness.com": "Cosmetics Business",
  "dezeen.com": "Dezeen",
  "euromonitor.com": "Euromonitor",
  "gov.uk": "GOV.UK",
  "houzz.com": "Houzz",
  "marksandspencer.com": "Marks & Spencer",
  "mintel.com": "Mintel",
  "nielseniq.com": "NIQ",
  "misapack.com": "MisaPack",
  "newsroom.pinterest.com": "Pinterest Newsroom",
  "nicandlesupplies.co.uk": "NI Candle Supplies",
  "packaginginsights.com": "Packaging Insights",
  "pinterest.com": "Pinterest",
  "retailgazette.co.uk": "Retail Gazette",
  "thequalityedit.com": "The Quality Edit",
  "wgsn.com": "WGSN",
};

function normalizeAtomValue(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function addAtom(
  atoms: Map<string, SourceClaimAtom>,
  value: string,
  type: SourceClaimAtomType
): void {
  const normalized = normalizeAtomValue(value);
  if (!normalized || normalized.length < 2) return;
  const key = normalized.toLowerCase();
  for (const [existingKey, existing] of atoms) {
    if (existing.type === type && existingKey.includes(key) && existingKey !== key) {
      return;
    }
    if (existing.type === type && key.includes(existingKey) && existingKey !== key) {
      atoms.delete(existingKey);
    }
  }
  if (!atoms.has(key)) {
    atoms.set(key, { value: normalized, type });
  }
}

export function extractSourceClaimAtoms(text: string): SourceClaimAtom[] {
  const atoms = new Map<string, SourceClaimAtom>();
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];

  for (const match of normalized.matchAll(/\b(?:GBP|EUR|USD)\s?\d+(?:[.,]\d+)?(?:\s?(?:m|bn|million|billion))?\b/gi)) {
    addAtom(atoms, match[0], "currency");
  }
  for (const match of normalized.matchAll(/[£$€]\s?\d+(?:[.,]\d+)?(?:\s?(?:m|bn|million|billion))?/gi)) {
    addAtom(atoms, match[0], "currency");
  }
  for (const match of normalized.matchAll(/[£$€]\s?\d+(?:[.,]\d+)?\s?[-–]\s?\d+(?:[.,]\d+)?/gi)) {
    addAtom(atoms, match[0], "currency");
  }
  for (const match of normalized.matchAll(/[+-]?\d+(?:[.,]\d+)?\s?%/g)) {
    addAtom(atoms, match[0], "percentage");
  }
  for (const match of normalized.matchAll(/\b\d+(?:[.,]\d+)?\s?(?:x|times|m|bn|million|billion|rank(?:ed)?|ranking|place|market)\b/gi)) {
    addAtom(atoms, match[0], "number");
  }
  for (const match of normalized.matchAll(/\b\d{1,2}\s?[-–]\s?\d{1,2}\s?(?:month|months|year|years)\b/gi)) {
    addAtom(atoms, match[0], "timeframe");
  }
  for (const match of normalized.matchAll(/\b202[5-9](?:\s?[-–]\s?202[5-9])?\b/g)) {
    addAtom(atoms, match[0], "year");
  }

  for (const match of normalized.matchAll(/\b[A-Z][A-Za-z0-9&'.-]+(?:\s+(?:de|da|du|of|and|&|[A-Z][A-Za-z0-9&'.-]+)){1,4}\b/g)) {
    const value = normalizeAtomValue(match[0]).replace(/\s+(?:de|da|du|of|and|&)$/i, "");
    const parts = value.split(/\s+/);
    const isAllCommon = parts.every((part) => COMMON_TITLE_WORDS.has(part));
    const hasBrandSignal =
      /\b(?:de|da|du|&)\b/i.test(value) ||
      /(?:Beauty|Labs?|Studio|Skincare|Cosmetics|Brands?|Alchemist|Janeiro|Dieux|PDRN)/.test(
        value
      );
    if (!isAllCommon && hasBrandSignal) {
      addAtom(atoms, value, "brand");
    }
  }

  for (const match of normalized.matchAll(/\b[A-Z][A-Za-z0-9&'.-]*(?:\s+[A-Z][A-Za-z0-9&'.-]*){0,4}\b/g)) {
    const value = normalizeAtomValue(match[0]);
    const parts = value.split(/\s+/);
    const isAllCommon = parts.every((part) => COMMON_TITLE_WORDS.has(part));
    const looksLikeBrand =
      /^[A-Z0-9&.-]{3,}$/.test(value) ||
      /\b(?:de|da|du|&)\b/i.test(value) ||
      /(?:Beauty|Labs?|Studio|Skincare|Cosmetics|Brands?|Alchemist|Janeiro|Dieux|PDRN)/.test(
        value
      );
    if (!isAllCommon && looksLikeBrand) {
      addAtom(atoms, value, "brand");
    }
  }

  return [...atoms.values()].slice(0, 40);
}

function atomMatcher(atom: string): RegExp {
  const escaped = atom.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(escaped.replace(/\s+/g, "\\s+"), "i");
}

export function textContainsClaimAtom(text: string, atom: string): boolean {
  return atomMatcher(atom).test(text);
}

export function stripUnsupportedClaimAtoms(
  text: string,
  unsupportedAtoms: string[]
): string {
  const atoms = unsupportedAtoms.map(normalizeAtomValue).filter(Boolean);
  if (!text.trim() || atoms.length === 0) return text;

  const sentences = text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .filter(Boolean);
  if (sentences.length <= 1) {
    let next = text;
    for (const atom of atoms) {
      next = next.replace(atomMatcher(atom), "").replace(/\s{2,}/g, " ");
    }
    return next.replace(/\s+([,.;:])/g, "$1").trim();
  }

  const kept = sentences.filter(
    (sentence) => !atoms.some((atom) => textContainsClaimAtom(sentence, atom))
  );
  return kept.join(" ").trim();
}

export function deriveSourceLabelFromUrl(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    if (HOST_LABELS[host]) return HOST_LABELS[host];
    const hostParts = host.split(".");
    for (let index = 0; index < hostParts.length - 1; index += 1) {
      const candidate = hostParts.slice(index).join(".");
      if (HOST_LABELS[candidate]) return HOST_LABELS[candidate];
    }
    const label = hostParts[0] || host;
    return label
      .split(/[-_]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  } catch {
    return "Verified source";
  }
}

export function sourceLabelMatchesUrl(label: string | undefined, url: string): boolean {
  if (!label?.trim()) return true;
  const derived = deriveSourceLabelFromUrl(url);
  const normalize = (value: string) =>
    value
      .toLowerCase()
      .replace(/&/g, "and")
      .replace(/[^a-z0-9]+/g, "");
  const labelKey = normalize(label);
  const derivedKey = normalize(derived);
  if (!labelKey) return true;
  if (labelKey === derivedKey) return true;
  try {
    const parsed = new URL(url);
    const hostKey = normalize(
      parsed.hostname
        .replace(/^www\./, "")
        .split(".")
        .slice(0, -1)
        .join(" ")
    );
    return (
      labelKey.length >= 5 &&
      (hostKey.includes(labelKey) ||
        labelKey.includes(hostKey) ||
        derivedKey.includes(labelKey))
    );
  } catch {
    return false;
  }
}
