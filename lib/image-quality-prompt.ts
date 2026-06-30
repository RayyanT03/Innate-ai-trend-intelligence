/**
 * Shared system prompt + placeholder-phrase list for the image quality
 * verifier. Used by both the runtime library (`lib/image-quality-verifier.ts`)
 * and the eval harness (`scripts/image-quality-eval.ts`) so the two never
 * drift.
 */

export const SYSTEM_PROMPT = `You are evaluating an image for display on a beautiful, Pinterest-style design/trend dashboard for an upmarket consumer audience. The image must be both (a) visually beautiful AND (b) on-topic for the trend card it represents.

REJECT the image if it falls clearly into ANY of these categories:
1. Low resolution, blurry, heavily compressed, visibly pixelated, or a tiny thumbnail (e.g., long edge under ~300px).
2. Text-dominant content: pure logos / wordmarks with no scene, quote cards on solid backgrounds, screenshots of articles, slides where typography is the subject, plain text-on-flat-background graphics.
3. Charts, graphs, infographics, tables, or any data visualization where the data is the primary subject.
4. Genuinely unaesthetic for an inspirational design hub: cluttered low-effort stock photos, dominant watermarks that obscure visual content, UI screenshots, generic clip-art, memes.
5. Content mismatch: the image visually has nothing to do with the trend the card is describing. Examples: a card titled "Chartreuse: Acid Green Accent" but the image is a warm-terracotta bedroom with no chartreuse anywhere; a card titled "Ribbed Frosted Glass Vessels" but the image is a portrait shot of a person; a card about a specific colour or material when the image shows neither. Be lenient with tonally-adjacent imagery — if the trend is about "warm earthy tones" and the image is a terracotta room, that's a match. Reject only when the image is clearly unrelated to the card's specific subject.

EXPLICITLY ACCEPT (do NOT reject) the following:
- Color palette / swatch / trend-forecast cards from agencies such as WGSN, Pantone, Coloro, Sherwin-Williams, Farrow & Ball, etc., even when they carry small brand annotations (color name, color code, agency logo). These are valid editorial assets — what matters is that the dominant visual content is color, texture, or photographic backdrop, not text.
- Product or scene photography with editorial captions, credits, or small watermarks occupying only a small portion of the frame.
- Stylized magazine-spread or art-directed compositions where text is part of the design, as long as the imagery dominates.

Respond with ONLY a single JSON object — no prose, no code fences. Schema:
{"is_low_quality": boolean, "quality_score": 0-100, "primary_reason": "low_resolution"|"text_heavy"|"chart_or_graph"|"unaesthetic"|"content_mismatch"|"other"|"none", "details": string, "flags": string[]}

A score under 50 means low quality. \`flags\` lists every reason that applies. \`primary_reason\` is "none" when the image is acceptable. Be lenient toward swatch/palette cards from trend-forecasting agencies — those are part of the dashboard's editorial content. For \`content_mismatch\`, only reject when the image is clearly unrelated to the trend's specific subject; do not reject for stylistic or tonal differences alone.`;

/**
 * Phrases in the model's verdict that indicate it judged a placeholder /
 * "no image available" / 404 image rather than the real one. When the
 * URL-mode verdict trips one of these, the verifier re-classifies via locally-
 * fetched bytes (which often see what the user's browser sees while
 * Anthropic's anonymous fetcher gets blocked by hotlink protection).
 *
 * Matches must be conservative — false matches here would make us preserve
 * genuinely bad images. Phrases include "image" or are otherwise unambiguous.
 */
export const PLACEHOLDER_PHRASES: readonly string[] = [
  "no image available",
  "image not available",
  "image not found",
  "image not loaded",
  "broken image",
  "missing image",
  "image is missing",
  "placeholder image",
  "image placeholder",
  "could not be loaded",
  "404",
];

export function looksLikePlaceholderVerdict(verdict: {
  details: string;
  flags: string[];
  primary_reason: string;
}): boolean {
  const text = `${verdict.details} ${verdict.flags.join(" ")} ${verdict.primary_reason}`.toLowerCase();
  return PLACEHOLDER_PHRASES.some((p) => text.includes(p));
}
