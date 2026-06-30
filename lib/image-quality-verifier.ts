/**
 * Image quality verifier — runtime library used by the image-sourcing path
 * during full and incremental trend generation.
 *
 * Algorithm (mirrors the calibrated eval harness `scripts/image-quality-eval.ts`):
 *
 *   For each candidate (primary, then `alternativeImages[]` in order):
 *     1. Cache lookup by SHA-256(image_url) prefix. Cache hit short-circuits.
 *     2. Pre-fetch bytes locally with a browser-like User-Agent + Referer.
 *        - If fetch fails, returns < MIN_BYTES, or media-type isn't supported
 *          by Anthropic vision (jpeg/png/gif/webp), the candidate is marked
 *          `inconclusive_fetch_failed`. For PRIMARY we preserve and stop by
 *          default; fail-closed callers can opt into walking alternatives.
 *     3. Classify via URL (Anthropic fetches it itself).
 *     4. If verdict is good → ACCEPT.
 *     5. If verdict is low + matches placeholder phrases → re-classify via the
 *        locally-fetched bytes (Anthropic's fetcher may have seen a
 *        hotlink-blocked placeholder we don't).
 *     6. If bytes-mode is good → ACCEPT (URL was a false positive).
 *        If bytes-mode is low + still placeholder → INCONCLUSIVE → preserve
 *        primary / skip alt.
 *        If bytes-mode is low + not placeholder → REJECT, walk alts.
 *
 * Every candidate yields a `CandidateOutcome`. The card-level decision:
 *   - Any candidate ACCEPTED → that image wins (`primary` or `alt[i]`).
 *   - Primary INCONCLUSIVE → preserve primary, do NOT walk alts unless the
 *     caller opts into fail-closed primary handling.
 *   - Primary REJECTED but alt INCONCLUSIVE → skip alt, walk to next.
 *   - All candidates REJECTED → return the curated per-hub default.
 *
 * The verifier is gated by env `IMAGE_QUALITY_VERIFIER_ENABLED === "true"`.
 * When OFF the call is a total no-op (returns the trend's primary unchanged
 * with role "disabled" and zero model calls).
 *
 * The verifier never replaces a `imagePinned: true` card.
 */

import Anthropic from "@anthropic-ai/sdk";
import { createHash } from "node:crypto";
import {
  PLACEHOLDER_PHRASES,
  SYSTEM_PROMPT,
  looksLikePlaceholderVerdict,
} from "./image-quality-prompt";
import {
  getCuratedDefaultImageUrl,
  type ImageQualityHub,
} from "./image-quality-defaults";
import {
  isUnsupportedVerifierContentType,
  isUnsupportedVerifierImageUrl,
  normalizeVerifierMediaType,
  type SupportedVerifierMediaType,
} from "@/lib/image-format-support";
import type { TrendImage } from "@/types/home";

// Re-export for callers that need to construct cache shapes.
export { PLACEHOLDER_PHRASES, SYSTEM_PROMPT, looksLikePlaceholderVerdict };
export { getCuratedDefaultImageUrl };
export type { ImageQualityHub };

export interface Verdict {
  is_low_quality: boolean;
  quality_score: number;
  primary_reason: string;
  details: string;
  flags: string[];
}

export interface CachedVerdict {
  verdict: Verdict;
  classified_at: string;
  model: string;
  attempt: "url" | "bytes";
}

export type ImageQualityCache = Record<string, CachedVerdict>;

export type CandidateOutcome =
  | "accepted"
  | "rejected_low_quality"
  | "inconclusive_placeholder"
  | "inconclusive_fetch_failed"
  | "skipped_unsupported_media";

export interface ClassificationRecord {
  attempt: "url" | "bytes";
  latency_ms: number;
  input_tokens?: number;
  output_tokens?: number;
  raw_response?: string;
  verdict: Verdict;
  from_cache: boolean;
}

export interface CandidateResult {
  outcome: CandidateOutcome;
  final_verdict: Verdict | null;
  classifications: ClassificationRecord[];
  fetch: {
    ok: boolean;
    status?: number;
    content_type?: string;
    byte_length?: number;
    error?: string;
    unsupported_media?: boolean;
  };
}

export interface VerifyTrend {
  imageUrl: string;
  imageAlt?: string;
  alternativeImages?: TrendImage[];
  imagePinned?: boolean;
  title: string;
}

export interface VerifyContext {
  hub: ImageQualityHub;
  section: string;
}

export interface VerifyOptions {
  /** Section-level cache, read on lookup, mutated on classification. */
  cache?: ImageQualityCache;
  /** Anthropic model id; default `claude-haiku-4-5-20251001`. */
  model?: string;
  /** Referer sent on local byte-fetch; helps with hotlink-protected CDNs. */
  fetchReferer?: string;
  /** Cap on alts walked per card. Default 12. */
  maxAlts?: number;
  /** Optional debug trace callback. */
  trace?: (line: string) => void;
  /**
   * Override the env-gate check (mainly for tests). When set, takes
   * precedence over `process.env.IMAGE_QUALITY_VERIFIER_ENABLED`.
   */
  forceEnabled?: boolean;
  /**
   * Override the Anthropic client (mainly for tests). When set the verifier
   * uses this instance directly without consulting `process.env.ANTHROPIC_API_KEY`.
   */
  anthropicClient?: Anthropic;
  /**
   * Treat primary inconclusive fetch/placeholder outcomes as not safe enough
   * for visible-card use. When true, the verifier walks alternatives and then
   * falls back to the curated default instead of preserving the primary.
   */
  failClosedOnPrimaryInconclusive?: boolean;
}

export interface VerifyResult {
  /**
   * The image URL the runtime should use for this card. Equal to the trend's
   * primary `imageUrl` when role is "primary" / "pinned" / "disabled" /
   * "preserve". Equal to an alt's URL when role is "alt". Equal to the
   * curated per-hub default when role is "default".
   */
  chosenImageUrl: string;
  chosenRole:
    | "primary"
    | "alt"
    | "default"
    | "preserve"
    | "pinned"
    | "disabled";
  chosenAltIndex: number | null;
  /** Was the deciding classification done via local bytes (hybrid)? */
  viaBytes: boolean;
  candidates: Array<{
    role: "primary" | "alt";
    alt_index: number | null;
    image_url: string;
    result: CandidateResult;
  }>;
  modelCalls: number;
  cacheHits: number;
  totalLatencyMs: number;
  /**
   * New cache entries created during this call. Caller should merge these
   * into the section's `imageQualityCache` before persisting.
   */
  cacheUpdates: ImageQualityCache;
}

const DEFAULT_MODEL = "claude-haiku-4-5-20251001";
const MIN_BYTES = 3 * 1024;
const DEFAULT_MAX_ALTS = 12;
const FETCH_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36";

let sharedAnthropicClient: Anthropic | null = null;

/**
 * Whether the image-quality verifier can run (it needs a real Anthropic key).
 * Callers can use this to fall open gracefully — skipping the quality gate
 * instead of hard-failing — in environments without an LLM key configured.
 */
export function isImageQualityVerifierConfigured(): boolean {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  return Boolean(apiKey && apiKey !== "your-api-key-here");
}

function getAnthropicClient(override?: Anthropic): Anthropic {
  if (override) return override;
  if (!sharedAnthropicClient) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey || apiKey === "your-api-key-here") {
      throw new Error("ANTHROPIC_API_KEY is not configured for image quality verifier");
    }
    sharedAnthropicClient = new Anthropic({ apiKey });
  }
  return sharedAnthropicClient;
}

export function urlHash(url: string): string {
  return createHash("sha256").update(url).digest("hex").slice(0, 16);
}

function isVerifierEnabled(forceEnabled?: boolean): boolean {
  if (typeof forceEnabled === "boolean") return forceEnabled;
  return process.env.IMAGE_QUALITY_VERIFIER_ENABLED === "true";
}

function noopTrace(): void {}

function emptyResult(
  chosenImageUrl: string,
  chosenRole: VerifyResult["chosenRole"],
): VerifyResult {
  return {
    chosenImageUrl,
    chosenRole,
    chosenAltIndex: null,
    viaBytes: false,
    candidates: [],
    modelCalls: 0,
    cacheHits: 0,
    totalLatencyMs: 0,
    cacheUpdates: {},
  };
}

function parseVerdict(text: string): Verdict {
  const trimmed = text.trim();
  let parsed: unknown;
  const tryParse = (s: string): unknown | undefined => {
    try {
      return JSON.parse(s);
    } catch {
      return undefined;
    }
  };
  parsed = tryParse(trimmed);
  if (parsed === undefined) {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) parsed = tryParse(fenced[1].trim());
  }
  if (parsed === undefined) {
    const m = trimmed.match(/\{[\s\S]*\}/);
    if (m) parsed = tryParse(m[0]);
  }
  if (parsed === undefined || typeof parsed !== "object" || parsed === null) {
    throw new Error(`Could not parse verdict JSON. Raw: ${trimmed.slice(0, 300)}`);
  }
  const obj = parsed as Record<string, unknown>;
  return {
    is_low_quality: Boolean(obj.is_low_quality),
    quality_score:
      typeof obj.quality_score === "number" ? obj.quality_score : -1,
    primary_reason:
      typeof obj.primary_reason === "string" ? obj.primary_reason : "other",
    details: typeof obj.details === "string" ? obj.details : "",
    flags: Array.isArray(obj.flags) ? (obj.flags as unknown[]).map(String) : [],
  };
}

interface FetchResult {
  ok: boolean;
  status?: number;
  content_type?: string;
  byte_length?: number;
  error?: string;
  unsupported_media?: boolean;
  bytes?: Buffer;
  media_type?: SupportedVerifierMediaType;
}

async function tryFetchBytes(
  imageUrl: string,
  referer: string,
): Promise<FetchResult> {
  try {
    const resp = await fetch(imageUrl, {
      headers: {
        "User-Agent": FETCH_USER_AGENT,
        Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        Referer: referer,
      },
      redirect: "follow",
    });
    const status = resp.status;
    const contentType = resp.headers.get("content-type") ?? undefined;
    if (!resp.ok) {
      return {
        ok: false,
        status,
        content_type: contentType,
        error: `HTTP ${status}`,
      };
    }
    const mediaType = normalizeVerifierMediaType(contentType);
    const buf = Buffer.from(await resp.arrayBuffer());
    if (!mediaType) {
      const unsupportedMedia =
        isUnsupportedVerifierContentType(contentType) ||
        isUnsupportedVerifierImageUrl(imageUrl);
      return {
        ok: false,
        status,
        content_type: contentType,
        byte_length: buf.length,
        error: `Unsupported content-type: ${contentType ?? "(missing)"}`,
        unsupported_media: unsupportedMedia,
      };
    }
    if (buf.length < MIN_BYTES) {
      return {
        ok: false,
        status,
        content_type: contentType,
        byte_length: buf.length,
        error: `Tiny payload (${buf.length} B < ${MIN_BYTES} B)`,
      };
    }
    return {
      ok: true,
      status,
      content_type: contentType,
      byte_length: buf.length,
      bytes: buf,
      media_type: mediaType,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

interface ClassifyArgs {
  client: Anthropic;
  model: string;
  context: { trend: VerifyTrend; hub: ImageQualityHub; section: string; role: string };
  trace: (line: string) => void;
}

function buildUserText(args: ClassifyArgs): string {
  return `Context — hub: ${args.context.hub}, section: ${args.context.section}, card: "${args.context.trend.title}", role: ${args.context.role}, alt text: "${args.context.trend.imageAlt ?? ""}"`;
}

async function callAnthropic(
  client: Anthropic,
  model: string,
  imageBlock: unknown,
  userText: string,
): Promise<{
  rawResponse: string;
  inputTokens?: number;
  outputTokens?: number;
}> {
  const resp = await client.messages.create({
    model,
    max_tokens: 256,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: [imageBlock as never, { type: "text", text: userText }],
      },
    ],
  });
  const first = resp.content[0] as { type: string; text?: string } | undefined;
  if (!first || first.type !== "text" || !first.text) {
    throw new Error(
      `Anthropic returned no text block. content=${JSON.stringify(resp.content).slice(0, 200)}`,
    );
  }
  return {
    rawResponse: first.text,
    inputTokens: resp.usage?.input_tokens,
    outputTokens: resp.usage?.output_tokens,
  };
}

async function classifyByUrl(
  args: ClassifyArgs,
  imageUrl: string,
): Promise<ClassificationRecord> {
  const start = Date.now();
  args.trace(`[classify:url] url=${imageUrl}`);
  const out = await callAnthropic(
    args.client,
    args.model,
    { type: "image", source: { type: "url", url: imageUrl } },
    buildUserText(args),
  );
  const latencyMs = Date.now() - start;
  const verdict = parseVerdict(out.rawResponse);
  args.trace(
    `[classify:url] ok latency_ms=${latencyMs} score=${verdict.quality_score} low=${verdict.is_low_quality} reason=${verdict.primary_reason}`,
  );
  return {
    attempt: "url",
    latency_ms: latencyMs,
    input_tokens: out.inputTokens,
    output_tokens: out.outputTokens,
    raw_response: out.rawResponse,
    verdict,
    from_cache: false,
  };
}

async function classifyByBytes(
  args: ClassifyArgs,
  bytes: Buffer,
  mediaType: NonNullable<FetchResult["media_type"]>,
): Promise<ClassificationRecord> {
  const start = Date.now();
  args.trace(`[classify:bytes] bytes=${bytes.length} media_type=${mediaType}`);
  const out = await callAnthropic(
    args.client,
    args.model,
    {
      type: "image",
      source: {
        type: "base64",
        media_type: mediaType,
        data: bytes.toString("base64"),
      },
    },
    buildUserText(args),
  );
  const latencyMs = Date.now() - start;
  const verdict = parseVerdict(out.rawResponse);
  args.trace(
    `[classify:bytes] ok latency_ms=${latencyMs} score=${verdict.quality_score} low=${verdict.is_low_quality} reason=${verdict.primary_reason}`,
  );
  return {
    attempt: "bytes",
    latency_ms: latencyMs,
    input_tokens: out.inputTokens,
    output_tokens: out.outputTokens,
    raw_response: out.rawResponse,
    verdict,
    from_cache: false,
  };
}

interface CandidateInternalContext {
  client: Anthropic;
  model: string;
  trend: VerifyTrend;
  hub: ImageQualityHub;
  section: string;
  role: "primary" | "alt";
  altIndex: number | null;
  fetchReferer: string;
  cache: ImageQualityCache;
  cacheUpdates: ImageQualityCache;
  trace: (line: string) => void;
}

async function classifyCandidate(
  ctx: CandidateInternalContext,
  imageUrl: string,
): Promise<{ result: CandidateResult; modelCalls: number; cacheHits: number }> {
  if (isUnsupportedVerifierImageUrl(imageUrl)) {
    ctx.trace(`[format:skip] url=${imageUrl} reason=unsupported-verifier-media`);
    return {
      result: {
        outcome: "skipped_unsupported_media",
        final_verdict: null,
        classifications: [],
        fetch: {
          ok: false,
          error: "Unsupported verifier image URL",
          unsupported_media: true,
        },
      },
      modelCalls: 0,
      cacheHits: 0,
    };
  }

  const cacheKey = urlHash(imageUrl);
  const cached = ctx.cache[cacheKey];
  let modelCalls = 0;
  let cacheHits = 0;

  // 1. Cache lookup. If cache says good → accept. If cache says bad → reject.
  //    If cache says inconclusive — we don't cache those, so this won't happen.
  if (cached && cached.model === ctx.model) {
    cacheHits += 1;
    ctx.trace(
      `[cache:hit] url=${imageUrl} score=${cached.verdict.quality_score} low=${cached.verdict.is_low_quality}`,
    );
    const cachedRecord: ClassificationRecord = {
      attempt: cached.attempt,
      latency_ms: 0,
      verdict: cached.verdict,
      from_cache: true,
    };
    if (!cached.verdict.is_low_quality) {
      return {
        result: {
          outcome: "accepted",
          final_verdict: cached.verdict,
          classifications: [cachedRecord],
          fetch: { ok: true },
        },
        modelCalls,
        cacheHits,
      };
    }
    if (looksLikePlaceholderVerdict(cached.verdict)) {
      // Cached placeholder verdicts shouldn't have been written, but if one
      // exists, treat as inconclusive (preserve primary / skip alt).
      return {
        result: {
          outcome: "inconclusive_placeholder",
          final_verdict: cached.verdict,
          classifications: [cachedRecord],
          fetch: { ok: true },
        },
        modelCalls,
        cacheHits,
      };
    }
    return {
      result: {
        outcome: "rejected_low_quality",
        final_verdict: cached.verdict,
        classifications: [cachedRecord],
        fetch: { ok: true },
      },
      modelCalls,
      cacheHits,
    };
  }

  // 2. Bytes pre-fetch.
  const fetchRes = await tryFetchBytes(imageUrl, ctx.fetchReferer);
  if (!fetchRes.ok) {
    ctx.trace(
      `[fetch:fail] url=${imageUrl} reason=${fetchRes.error ?? "?"} status=${fetchRes.status ?? "-"} bytes=${fetchRes.byte_length ?? "-"}`,
    );
    const outcome: CandidateOutcome = fetchRes.unsupported_media
      ? "skipped_unsupported_media"
      : "inconclusive_fetch_failed";
    return {
      result: {
        outcome,
        final_verdict: null,
        classifications: [],
        fetch: {
          ok: false,
          status: fetchRes.status,
          content_type: fetchRes.content_type,
          byte_length: fetchRes.byte_length,
          error: fetchRes.error,
          unsupported_media: fetchRes.unsupported_media,
        },
      },
      modelCalls,
      cacheHits,
    };
  }
  ctx.trace(
    `[fetch:ok] url=${imageUrl} bytes=${fetchRes.byte_length} type=${fetchRes.media_type}`,
  );

  const classifyArgs: ClassifyArgs = {
    client: ctx.client,
    model: ctx.model,
    context: {
      trend: ctx.trend,
      hub: ctx.hub,
      section: ctx.section,
      role:
        ctx.role === "primary" ? "primary" : `alt[${ctx.altIndex ?? 0}]`,
    },
    trace: ctx.trace,
  };

  // 3. URL classification.
  const classifications: ClassificationRecord[] = [];
  let urlClass: ClassificationRecord;
  try {
    urlClass = await classifyByUrl(classifyArgs, imageUrl);
    modelCalls += 1;
    classifications.push(urlClass);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    ctx.trace(`[classify:url] failed err=${message.slice(0, 300)}`);
    // Try bytes once.
    try {
      const bytesClass = await classifyByBytes(
        classifyArgs,
        fetchRes.bytes!,
        fetchRes.media_type!,
      );
      modelCalls += 1;
      classifications.push(bytesClass);
      const verdict = bytesClass.verdict;
      const fetchInfo = classificationFetchInfo(fetchRes);
      if (!verdict.is_low_quality) {
        cacheVerdict(ctx, cacheKey, bytesClass);
        return {
          result: {
            outcome: "accepted",
            final_verdict: verdict,
            classifications,
            fetch: fetchInfo,
          },
          modelCalls,
          cacheHits,
        };
      }
      if (looksLikePlaceholderVerdict(verdict)) {
        return {
          result: {
            outcome: "inconclusive_placeholder",
            final_verdict: verdict,
            classifications,
            fetch: fetchInfo,
          },
          modelCalls,
          cacheHits,
        };
      }
      cacheVerdict(ctx, cacheKey, bytesClass);
      return {
        result: {
          outcome: "rejected_low_quality",
          final_verdict: verdict,
          classifications,
          fetch: fetchInfo,
        },
        modelCalls,
        cacheHits,
      };
    } catch (err2) {
      const message2 = err2 instanceof Error ? err2.message : String(err2);
      ctx.trace(`[classify:bytes] failed-after-url-failure err=${message2.slice(0, 300)}`);
      return {
        result: {
          outcome: "inconclusive_fetch_failed",
          final_verdict: null,
          classifications,
          fetch: {
            ...classificationFetchInfo(fetchRes),
            ok: false,
            error: `URL classify failed: ${message}; bytes classify failed: ${message2}`,
          },
        },
        modelCalls,
        cacheHits,
      };
    }
  }

  // 4. URL accepts → done.
  if (!urlClass.verdict.is_low_quality) {
    cacheVerdict(ctx, cacheKey, urlClass);
    return {
      result: {
        outcome: "accepted",
        final_verdict: urlClass.verdict,
        classifications,
        fetch: classificationFetchInfo(fetchRes),
      },
      modelCalls,
      cacheHits,
    };
  }

  // 5. URL rejects with non-placeholder phrasing → reject without bytes
  //    re-check (saves a model call).
  if (!looksLikePlaceholderVerdict(urlClass.verdict)) {
    cacheVerdict(ctx, cacheKey, urlClass);
    return {
      result: {
        outcome: "rejected_low_quality",
        final_verdict: urlClass.verdict,
        classifications,
        fetch: classificationFetchInfo(fetchRes),
      },
      modelCalls,
      cacheHits,
    };
  }

  // 6. URL verdict reads as placeholder → re-classify via local bytes.
  ctx.trace(`[hybrid] url-verdict-looks-like-placeholder: re-classifying via bytes`);
  let bytesClass: ClassificationRecord;
  try {
    bytesClass = await classifyByBytes(
      classifyArgs,
      fetchRes.bytes!,
      fetchRes.media_type!,
    );
    modelCalls += 1;
    classifications.push(bytesClass);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    ctx.trace(`[classify:bytes] failed err=${message.slice(0, 300)}`);
    return {
      result: {
        outcome: "inconclusive_fetch_failed",
        final_verdict: urlClass.verdict,
        classifications,
        fetch: {
          ...classificationFetchInfo(fetchRes),
          ok: false,
          error: `bytes classify failed: ${message}`,
        },
      },
      modelCalls,
      cacheHits,
    };
  }

  if (!bytesClass.verdict.is_low_quality) {
    cacheVerdict(ctx, cacheKey, bytesClass);
    return {
      result: {
        outcome: "accepted",
        final_verdict: bytesClass.verdict,
        classifications,
        fetch: classificationFetchInfo(fetchRes),
      },
      modelCalls,
      cacheHits,
    };
  }
  if (looksLikePlaceholderVerdict(bytesClass.verdict)) {
    return {
      result: {
        outcome: "inconclusive_placeholder",
        final_verdict: bytesClass.verdict,
        classifications,
        fetch: classificationFetchInfo(fetchRes),
      },
      modelCalls,
      cacheHits,
    };
  }
  cacheVerdict(ctx, cacheKey, bytesClass);
  return {
    result: {
      outcome: "rejected_low_quality",
      final_verdict: bytesClass.verdict,
      classifications,
      fetch: classificationFetchInfo(fetchRes),
    },
    modelCalls,
    cacheHits,
  };
}

function classificationFetchInfo(f: FetchResult): CandidateResult["fetch"] {
  return {
    ok: f.ok,
    status: f.status,
    content_type: f.content_type,
    byte_length: f.byte_length,
    error: f.error,
    unsupported_media: f.unsupported_media,
  };
}

function cacheVerdict(
  ctx: CandidateInternalContext,
  cacheKey: string,
  classification: ClassificationRecord,
): void {
  const entry: CachedVerdict = {
    verdict: classification.verdict,
    classified_at: new Date().toISOString(),
    model: ctx.model,
    attempt: classification.attempt,
  };
  ctx.cache[cacheKey] = entry;
  ctx.cacheUpdates[cacheKey] = entry;
}

export async function verifyAndSelectImage(
  trend: VerifyTrend,
  context: VerifyContext,
  options: VerifyOptions = {},
): Promise<VerifyResult> {
  if (!isVerifierEnabled(options.forceEnabled)) {
    return emptyResult(trend.imageUrl, "disabled");
  }
  if (trend.imagePinned === true) {
    return emptyResult(trend.imageUrl, "pinned");
  }

  const model = options.model ?? DEFAULT_MODEL;
  const fetchReferer = options.fetchReferer ?? "http://localhost:8082/";
  const maxAlts = options.maxAlts ?? DEFAULT_MAX_ALTS;
  const trace = options.trace ?? noopTrace;
  const cache: ImageQualityCache = options.cache ?? {};
  const cacheUpdates: ImageQualityCache = {};

  const client = getAnthropicClient(options.anthropicClient);

  const candidates: Array<{
    role: "primary" | "alt";
    altIndex: number | null;
    imageUrl: string;
  }> = [{ role: "primary", altIndex: null, imageUrl: trend.imageUrl }];
  const alts = (trend.alternativeImages ?? []).slice(0, maxAlts);
  alts.forEach((a, i) =>
    candidates.push({ role: "alt", altIndex: i, imageUrl: a.imageUrl }),
  );

  const cardCandidates: VerifyResult["candidates"] = [];
  const startMs = Date.now();
  let modelCalls = 0;
  let cacheHits = 0;
  let chosen: {
    role: "primary" | "alt";
    altIndex: number | null;
    imageUrl: string;
    via: "url" | "bytes";
  } | null = null;
  let primaryInconclusive = false;

  for (const cand of candidates) {
    const innerCtx: CandidateInternalContext = {
      client,
      model,
      trend,
      hub: context.hub,
      section: context.section,
      role: cand.role,
      altIndex: cand.altIndex,
      fetchReferer,
      cache,
      cacheUpdates,
      trace,
    };
    const { result, modelCalls: mc, cacheHits: ch } = await classifyCandidate(
      innerCtx,
      cand.imageUrl,
    );
    modelCalls += mc;
    cacheHits += ch;
    cardCandidates.push({
      role: cand.role,
      alt_index: cand.altIndex,
      image_url: cand.imageUrl,
      result,
    });
    if (result.outcome === "accepted") {
      const decidingAttempt =
        result.classifications.find((c) => !c.verdict.is_low_quality)?.attempt ??
        "url";
      chosen = {
        role: cand.role,
        altIndex: cand.altIndex,
        imageUrl: cand.imageUrl,
        via: decidingAttempt,
      };
      break;
    }
    if (cand.role === "primary") {
      if (
        result.outcome === "inconclusive_placeholder" ||
        result.outcome === "inconclusive_fetch_failed"
      ) {
        if (options.failClosedOnPrimaryInconclusive) {
          trace(
            `[card] primary inconclusive (${result.outcome}); fail-closed mode walking alternatives`,
          );
        } else {
          primaryInconclusive = true;
          trace(
            `[card] primary inconclusive (${result.outcome}); preserving primary, NOT walking alts`,
          );
          break;
        }
      }
    }
    // For alt candidates with rejected_low_quality or inconclusive_*, keep
    // walking to the next candidate.
  }

  const totalLatencyMs = Date.now() - startMs;

  if (chosen) {
    return {
      chosenImageUrl: chosen.imageUrl,
      chosenRole: chosen.role,
      chosenAltIndex: chosen.altIndex,
      viaBytes: chosen.via === "bytes",
      candidates: cardCandidates,
      modelCalls,
      cacheHits,
      totalLatencyMs,
      cacheUpdates,
    };
  }
  if (primaryInconclusive) {
    return {
      chosenImageUrl: trend.imageUrl,
      chosenRole: "preserve",
      chosenAltIndex: null,
      viaBytes: false,
      candidates: cardCandidates,
      modelCalls,
      cacheHits,
      totalLatencyMs,
      cacheUpdates,
    };
  }
  // All candidates rejected.
  return {
    chosenImageUrl: getCuratedDefaultImageUrl(context.hub),
    chosenRole: "default",
    chosenAltIndex: null,
    viaBytes: false,
    candidates: cardCandidates,
    modelCalls,
    cacheHits,
    totalLatencyMs,
    cacheUpdates,
  };
}
