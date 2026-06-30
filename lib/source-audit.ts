import Anthropic from "@anthropic-ai/sdk";
import { JSDOM, VirtualConsole } from "jsdom";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

export type SourceAuditCategory = "home" | "beauty";
export type SourceAuditVerdict = "relevant" | "borderline" | "irrelevant" | "unreachable";
export type SourceAuditAction = "keep" | "review" | "remove";

export interface SourceAuditContext {
  category: SourceAuditCategory;
  trendTitle: string;
  trendDescription?: string;
  sectionId?: string;
  slug?: string;
  url: string;
  sourceLabel?: string;
  sourcePath: string;
}

export interface SourceFetchResult {
  url: string;
  finalUrl?: string;
  reachable: boolean;
  status?: number;
  title?: string;
  description?: string;
  excerpt?: string;
  error?: string;
}

export interface SourceAuditResult {
  context: SourceAuditContext;
  fetch: SourceFetchResult;
  verdict: SourceAuditVerdict;
  action: SourceAuditAction;
  confidence: number;
  reason: string;
  model?: string;
}

let anthropicClient: Anthropic | null = null;
const execFileAsync = promisify(execFile);

function getAnthropicClient(): Anthropic {
  if (!anthropicClient) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey || apiKey === "your-api-key-here") {
      throw new Error("ANTHROPIC_API_KEY is not configured in .env.local");
    }
    anthropicClient = new Anthropic({ apiKey });
  }
  return anthropicClient;
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

export function normalizeAuditUrl(value: string): string {
  const trimmed = value.trim();
  if (!isHttpUrl(trimmed)) {
    return "";
  }
  try {
    const parsed = new URL(trimmed);
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return "";
  }
}

export function extractSourceUrlsFromValue(value: unknown): string[] {
  const urls = new Set<string>();

  function walk(node: unknown, key = ""): void {
    if (!node) {
      return;
    }
    if (Array.isArray(node)) {
      if (key === "citationUrls" || key === "heroCitationUrls") {
        for (const item of node) {
          if (typeof item === "string") {
            const normalized = normalizeAuditUrl(item);
            if (normalized) {
              urls.add(normalized);
            }
          }
        }
        return;
      }
      for (const item of node) {
        walk(item);
      }
      return;
    }
    if (typeof node !== "object") {
      return;
    }

    for (const [childKey, childValue] of Object.entries(node as Record<string, unknown>)) {
      if (
        (childKey === "sourceUrl" ||
          childKey === "articleUrl" ||
          childKey === "threadUrl") &&
        typeof childValue === "string"
      ) {
        const normalized = normalizeAuditUrl(childValue);
        if (normalized) {
          urls.add(normalized);
        }
        continue;
      }
      walk(childValue, childKey);
    }
  }

  walk(value);
  return [...urls];
}

function textContent(document: Document, selector: string): string {
  return document.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim() || "";
}

function metaContent(document: Document, selector: string): string {
  return document.querySelector(selector)?.getAttribute("content")?.replace(/\s+/g, " ").trim() || "";
}

function removeNonContentNodes(document: Document): void {
  document
    .querySelectorAll(
      [
        "script",
        "style",
        "noscript",
        "svg",
        "nav",
        "header",
        "footer",
        "aside",
        "form",
        "button",
        "select",
        "iframe",
        "[aria-hidden='true']",
      ].join(",")
    )
    .forEach((node) => node.remove());
}

function wordsForScoring(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .split(/\s+/)
      .filter((word) => word.length >= 4)
  );
}

function scoreArticleText(text: string, query: string, index: number): number {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length < 80) return -Infinity;
  const textWords = wordsForScoring(normalized);
  const queryWords = wordsForScoring(query);
  const matches = [...queryWords].filter((word) => textWords.has(word)).length;
  const boilerplatePenalty =
    /\b(subscribe|newsletter|cookie|most read|related stories|leave a reply)\b/i.test(
      normalized.slice(0, 500)
    )
      ? 150
      : 0;
  return matches * 80 + Math.min(normalized.length, 5_000) / 25 - index * 2 - boilerplatePenalty;
}

function extractBestArticleText(
  document: Document,
  title: string,
  description: string
): string {
  removeNonContentNodes(document);

  const candidates: string[] = [];
  const paragraphs = Array.from(document.querySelectorAll("p"))
    .map((node) => node.textContent?.replace(/\s+/g, " ").trim() || "")
    .filter((text) => text.length >= 40);
  if (paragraphs.length > 0) {
    candidates.push(paragraphs.join(" "));
  }

  for (const selector of [
    "article",
    "main",
    "[itemprop='articleBody']",
    "[class*='article']",
    "[class*='post']",
    "[class*='entry']",
    "[class*='content']",
    "body",
  ]) {
    const text = textContent(document, selector);
    if (text.length >= 80) candidates.push(text);
  }

  const query = `${title} ${description}`;
  const best = candidates
    .map((text, index) => ({
      text,
      score: scoreArticleText(text, query, index),
    }))
    .sort((a, b) => b.score - a.score)[0];
  return best?.text.replace(/\s+/g, " ").trim() || "";
}

function extractPageSummary(html: string): Pick<SourceFetchResult, "title" | "description" | "excerpt"> {
  const lightweightHtml = html
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, "")
    .replace(/<link\b[^>]*rel=["']?stylesheet["']?[^>]*>/gi, "");
  const dom = new JSDOM(lightweightHtml, {
    virtualConsole: new VirtualConsole(),
  });
  const { document } = dom.window;
  const title =
    metaContent(document, 'meta[property="og:title"]') ||
    metaContent(document, 'meta[name="twitter:title"]') ||
    textContent(document, "title");
  const description =
    metaContent(document, 'meta[name="description"]') ||
    metaContent(document, 'meta[property="og:description"]') ||
    metaContent(document, 'meta[name="twitter:description"]');
  const article = extractBestArticleText(document, title, description);
  return {
    title,
    description,
    excerpt: article.slice(0, 2400),
  };
}

export function parseCurlHeadResult(
  url: string,
  output: string
): SourceFetchResult | null {
  const statusMatches = [...output.matchAll(/^HTTP\/\S+\s+(\d+)/gim)];
  const status = Number(statusMatches.at(-1)?.[1]);
  if (!Number.isFinite(status)) {
    return null;
  }

  const finalUrl =
    output.match(/^EFFECTIVE_URL:(.+)$/im)?.[1]?.trim() || url;
  return {
    url,
    finalUrl,
    reachable: status >= 200 && status < 400,
    status,
    title: status >= 200 && status < 400 ? finalUrl : undefined,
  };
}

async function fetchSourceStatusWithCurl(
  url: string,
  timeoutMs: number
): Promise<SourceFetchResult | null> {
  const maxTimeSeconds = Math.max(1, Math.ceil(timeoutMs / 1000));
  const args = [
    "-I",
    "-L",
    "--max-time",
    String(maxTimeSeconds),
    "-A",
    "Mozilla/5.0 (compatible; Innate-SourceAudit/1.0; +https://innate.ai)",
    "-w",
    "\nEFFECTIVE_URL:%{url_effective}\n",
    url,
  ];

  try {
    const { stdout } = await execFileAsync("curl", args, {
      timeout: timeoutMs + 2_000,
      maxBuffer: 200_000,
    });
    return parseCurlHeadResult(url, stdout);
  } catch (error) {
    const stdout = (error as { stdout?: string })?.stdout || "";
    return stdout ? parseCurlHeadResult(url, stdout) : null;
  }
}

export async function fetchSourceForAudit(
  url: string,
  timeoutMs = 15_000
): Promise<SourceFetchResult> {
  const normalized = normalizeAuditUrl(url);
  if (!normalized) {
    return {
      url,
      reachable: false,
      error: "invalid URL",
    };
  }

  try {
    const response = await fetch(normalized, {
      redirect: "follow",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; Innate-SourceAudit/1.0; +https://innate.ai)",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const contentType = response.headers.get("content-type") || "";
    const base: SourceFetchResult = {
      url: normalized,
      finalUrl: response.url,
      reachable: response.ok,
      status: response.status,
    };

    if (!response.ok) {
      return base;
    }
    if (!contentType.includes("text/html")) {
      return {
        ...base,
        title: response.url,
        description: contentType,
        excerpt: "",
      };
    }

    const html = await response.text();
    return {
      ...base,
      ...extractPageSummary(html),
    };
  } catch (error) {
    const fallback = await fetchSourceStatusWithCurl(normalized, timeoutMs);
    if (fallback) {
      return fallback;
    }
    return {
      url: normalized,
      reachable: false,
      error: error instanceof Error ? error.message : "fetch failed",
    };
  }
}

function normalizeWords(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .split(/\s+/)
      .filter((word) => word.length >= 4)
  );
}

export function heuristicSourceRelevance(
  context: SourceAuditContext,
  fetchResult: SourceFetchResult
): Pick<SourceAuditResult, "verdict" | "confidence" | "reason"> {
  if (!fetchResult.reachable) {
    return {
      verdict: "unreachable",
      confidence: 1,
      reason: fetchResult.error || `HTTP ${fetchResult.status || "failed"}`,
    };
  }

  const trendWords = normalizeWords(
    `${context.trendTitle} ${context.trendDescription || ""}`
  );
  const pageWords = normalizeWords(
    `${fetchResult.title || ""} ${fetchResult.description || ""} ${fetchResult.excerpt || ""}`
  );
  const overlap = [...trendWords].filter((word) => pageWords.has(word));
  if (overlap.length >= 2) {
    return {
      verdict: "relevant",
      confidence: 0.62,
      reason: `keyword overlap: ${overlap.slice(0, 6).join(", ")}`,
    };
  }
  if (overlap.length === 1) {
    return {
      verdict: "borderline",
      confidence: 0.5,
      reason: `limited keyword overlap: ${overlap[0]}`,
    };
  }
  return {
    verdict: "borderline",
    confidence: 0.45,
    reason: "no obvious keyword overlap; needs model or manual review",
  };
}

function parseJsonObject(text: string): Record<string, unknown> {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) {
      return JSON.parse(fenced[1].trim()) as Record<string, unknown>;
    }
    const objectMatch = trimmed.match(/\{[\s\S]*\}/);
    if (objectMatch) {
      return JSON.parse(objectMatch[0]) as Record<string, unknown>;
    }
    throw new Error("Model did not return JSON");
  }
}

function actionForVerdict(
  verdict: SourceAuditVerdict,
  confidence: number
): SourceAuditAction {
  if (verdict === "unreachable") {
    return "remove";
  }
  if (verdict === "irrelevant" && confidence >= 0.75) {
    return "remove";
  }
  if (verdict === "relevant") {
    return "keep";
  }
  return "review";
}

function isTransientOrBlockedFetchFailure(fetchResult: SourceFetchResult): boolean {
  if (fetchResult.status) {
    return (
      fetchResult.status === 401 ||
      fetchResult.status === 403 ||
      fetchResult.status === 408 ||
      fetchResult.status === 425 ||
      fetchResult.status === 429 ||
      fetchResult.status >= 500
    );
  }

  const error = (fetchResult.error || "").toLowerCase();
  return (
    error.includes("timeout") ||
    error.includes("timed out") ||
    error.includes("aborted") ||
    error.includes("econnreset") ||
    error.includes("socket") ||
    error.includes("fetch failed")
  );
}

export async function judgeSourceRelevanceWithAnthropic(
  context: SourceAuditContext,
  fetchResult: SourceFetchResult,
  model = process.env.SOURCE_AUDIT_ANTHROPIC_MODEL || "claude-haiku-4-5"
): Promise<Pick<SourceAuditResult, "verdict" | "confidence" | "reason" | "model">> {
  if (!fetchResult.reachable) {
    return {
      verdict: "unreachable",
      confidence: 1,
      reason: fetchResult.error || `HTTP ${fetchResult.status || "failed"}`,
      model,
    };
  }

  const anthropic = getAnthropicClient();
  const response = await anthropic.messages.create({
    model,
    max_tokens: 500,
    temperature: 0,
    system:
      "Judge whether a cited source materially supports a trend. Be conservative: keep borderline plausible sources for human review rather than removing them. Return only JSON.",
    messages: [
      {
        role: "user",
        content: JSON.stringify({
          trend: {
            category: context.category,
            sectionId: context.sectionId,
            title: context.trendTitle,
            description: context.trendDescription,
            sourceLabel: context.sourceLabel,
          },
          source: {
            url: context.url,
            finalUrl: fetchResult.finalUrl,
            title: fetchResult.title,
            description: fetchResult.description,
            excerpt: fetchResult.excerpt?.slice(0, 1800),
          },
          outputContract: {
            verdict: "relevant | borderline | irrelevant",
            confidence: "number from 0 to 1",
            reason: "short reason",
          },
        }),
      },
    ],
  });

  const content = response.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n");
  const parsed = parseJsonObject(content);
  const verdict =
    parsed.verdict === "relevant" ||
    parsed.verdict === "borderline" ||
    parsed.verdict === "irrelevant"
      ? parsed.verdict
      : "borderline";
  const confidence = Math.max(
    0,
    Math.min(1, Number(parsed.confidence ?? 0.5))
  );
  return {
    verdict,
    confidence,
    reason: String(parsed.reason || "No reason provided"),
    model,
  };
}

export async function auditSource(
  context: SourceAuditContext,
  options: {
    useAnthropic?: boolean;
    timeoutMs?: number;
    model?: string;
  } = {}
): Promise<SourceAuditResult> {
  const fetchResult = await fetchSourceForAudit(context.url, options.timeoutMs);
  return auditFetchedSource(context, fetchResult, options);
}

export async function auditFetchedSource(
  context: SourceAuditContext,
  fetchResult: SourceFetchResult,
  options: {
    useAnthropic?: boolean;
    model?: string;
  } = {}
): Promise<SourceAuditResult> {
  if (!fetchResult.reachable && isTransientOrBlockedFetchFailure(fetchResult)) {
    return {
      context,
      fetch: fetchResult,
      verdict: "borderline",
      confidence: 0.5,
      reason:
        fetchResult.error ||
        `HTTP ${fetchResult.status} may be transient, rate-limited, or bot-blocked; keep for manual browser review`,
      action: "review",
    };
  }
  if (
    fetchResult.reachable &&
    !fetchResult.title?.trim() &&
    !fetchResult.description?.trim()
  ) {
    return {
      context,
      fetch: fetchResult,
      verdict: "borderline",
      confidence: 0.5,
      reason: "link resolves but page content was not extractable; keep for manual review",
      action: "review",
    };
  }
  const judged =
    options.useAnthropic === false
      ? heuristicSourceRelevance(context, fetchResult)
      : await judgeSourceRelevanceWithAnthropic(
          context,
          fetchResult,
          options.model
        ).catch((error) => ({
          ...heuristicSourceRelevance(context, fetchResult),
          reason: `heuristic fallback after model error: ${
            error instanceof Error ? error.message : "unknown error"
          }`,
        }));

  return {
    context,
    fetch: fetchResult,
    verdict: judged.verdict,
    confidence: judged.confidence,
    reason: judged.reason,
    action: actionForVerdict(judged.verdict, judged.confidence),
    model:
      "model" in judged && typeof judged.model === "string"
        ? judged.model
        : undefined,
  };
}
