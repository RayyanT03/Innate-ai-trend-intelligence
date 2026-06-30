import Anthropic from "@anthropic-ai/sdk";

import { DEFAULT_STRUCTURED_GENERATION_MODEL } from "../openai";
import type {
  ImageSearchOptions,
  ImageSearchProvider,
  ImageSearchResult,
  SourcedImage,
} from "../image-sourcing";

type RawImageCandidate = {
  imageUrl?: unknown;
  image_url?: unknown;
  url?: unknown;
  originUrl?: unknown;
  origin_url?: unknown;
  pageUrl?: unknown;
  page_url?: unknown;
};

let anthropicImageClient: Anthropic | null = null;

function getAnthropicImageClient(): Anthropic {
  if (!anthropicImageClient) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey || apiKey === "your-api-key-here") {
      throw new Error("ANTHROPIC_API_KEY not set");
    }
    anthropicImageClient = new Anthropic({ apiKey });
  }
  return anthropicImageClient;
}

function normalizeUrl(value: unknown): string {
  return typeof value === "string" && /^https?:\/\//i.test(value.trim())
    ? value.trim()
    : "";
}

function looksLikeImageUrl(url: string): boolean {
  return /\.(?:jpe?g|png|webp|gif|avif)(?:[?#].*)?$/i.test(url);
}

function readCandidate(candidate: RawImageCandidate, fallbackOrigin = ""): SourcedImage | null {
  const imageUrl = normalizeUrl(
    candidate.imageUrl || candidate.image_url || candidate.url
  );
  if (!imageUrl) {
    return null;
  }

  const originUrl =
    normalizeUrl(
      candidate.originUrl ||
        candidate.origin_url ||
        candidate.pageUrl ||
        candidate.page_url
    ) || fallbackOrigin;

  return {
    imageUrl,
    originUrl,
    provider: "anthropic",
  };
}

function collectFromParsedJson(parsed: unknown, fallbackOrigins: string[]): SourcedImage[] {
  const candidates: RawImageCandidate[] = [];

  if (Array.isArray(parsed)) {
    candidates.push(...(parsed as RawImageCandidate[]));
  } else if (parsed && typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;
    const values = [record.images, record.results, record.imageResults];
    for (const value of values) {
      if (Array.isArray(value)) {
        candidates.push(...(value as RawImageCandidate[]));
      }
    }
  }

  return candidates
    .map((candidate, index) =>
      readCandidate(candidate, fallbackOrigins[index] || fallbackOrigins[0] || "")
    )
    .filter((image): image is SourcedImage => Boolean(image));
}

function parseJsonCandidates(text: string, fallbackOrigins: string[]): SourcedImage[] {
  const snippets = [
    text.trim(),
    ...Array.from(text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)).map(
      (match) => match[1].trim()
    ),
    ...Array.from(text.matchAll(/(\[[\s\S]*?\])/g)).map((match) => match[1]),
    ...Array.from(text.matchAll(/(\{[\s\S]*?\})/g)).map((match) => match[1]),
  ];

  for (const snippet of snippets) {
    if (!snippet) {
      continue;
    }
    try {
      const images = collectFromParsedJson(JSON.parse(snippet), fallbackOrigins);
      if (images.length > 0) {
        return images;
      }
    } catch {
      // Try the next candidate snippet.
    }
  }

  return [];
}

function extractBareImageUrls(text: string, fallbackOrigins: string[]): SourcedImage[] {
  const urlRegex = /https?:\/\/[^\s"'<>]+\.(?:jpe?g|png|webp|gif|avif)(?:[^\s"'<>]*)?/gi;
  const matches = Array.from(text.matchAll(urlRegex));
  return matches.map((match, index) => ({
    imageUrl: match[0],
    originUrl: fallbackOrigins[index] || fallbackOrigins[0] || "",
    provider: "anthropic",
  }));
}

export function extractAnthropicImageCandidates(
  text: string,
  fallbackOrigins: string[] = []
): SourcedImage[] {
  const images = [
    ...parseJsonCandidates(text, fallbackOrigins),
    ...extractBareImageUrls(text, fallbackOrigins),
  ];
  const seen = new Set<string>();
  return images.filter((image) => {
    if (!looksLikeImageUrl(image.imageUrl) || seen.has(image.imageUrl)) {
      return false;
    }
    seen.add(image.imageUrl);
    return true;
  });
}

function getCitationUrls(blocks: Anthropic.TextBlock[]): string[] {
  const urls: string[] = [];
  for (const block of blocks) {
    for (const citation of block.citations || []) {
      if (citation.type === "web_search_result_location") {
        urls.push(citation.url);
      }
    }
  }
  return [...new Set(urls)];
}

function isAnthropicInaccessibleDomainError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /domains are not accessible to our user agent/i.test(error.message)
  );
}

/**
 * Experimental Anthropic web-search image provider.
 *
 * This is intentionally opt-in. Production image hydration still calls the
 * Perplexity provider directly until this path proves equivalent for cited
 * image quality, latency, and source provenance.
 */
export class AnthropicImageSearch implements ImageSearchProvider {
  name = "anthropic";
  private requestTimeoutMs = Number(
    process.env.ANTHROPIC_IMAGE_SEARCH_TIMEOUT_MS || 90_000
  );

  async findImages(
    query: string,
    options?: ImageSearchOptions
  ): Promise<ImageSearchResult> {
    const start = Date.now();
    const anthropic = getAnthropicImageClient();
    const maxResults = options?.maxResults || 5;
    const tool: Anthropic.Messages.WebSearchTool20250305 = {
      type: "web_search_20250305",
      name: "web_search",
      max_uses: Number(process.env.ANTHROPIC_IMAGE_SEARCH_MAX_USES || 4),
    };

    if (options?.domains && options.domains.length > 0) {
      tool.allowed_domains = options.domains.slice(0, 10);
    }

    const domainHint =
      options?.domains && options.domains.length > 0
        ? `Only use pages from these domains when possible: ${options.domains.join(", ")}.`
        : "";

    const request: Anthropic.MessageCreateParamsNonStreaming = {
        model:
          process.env.ANTHROPIC_IMAGE_SEARCH_MODEL ||
          DEFAULT_STRUCTURED_GENERATION_MODEL,
        max_tokens: 1600,
        temperature: 0,
        system:
          "Use web search to find image file URLs. Return only JSON. Do not invent URLs.",
        messages: [
          {
            role: "user",
            content: `Find ${maxResults} high-quality editorial image file URLs for "${query}".
${domainHint}

Return only a JSON array:
[{"imageUrl":"https://...jpg","originUrl":"https://article-or-page-url"}]

Rules:
- imageUrl must be a direct image file URL ending in jpg, jpeg, png, webp, gif, or avif.
- originUrl must be the article or page where the image appears.
- Prefer images from cited editorial/trend sources rather than logos, icons, or social profile images.
- If you cannot find a direct image file URL, return an empty array.`,
          },
        ],
        tools: [tool],
    };

    let response: Anthropic.Message;
    try {
      response = await anthropic.messages.create(request, {
        timeout: this.requestTimeoutMs,
      });
    } catch (error) {
      if (!tool.allowed_domains || !isAnthropicInaccessibleDomainError(error)) {
        throw error;
      }
      const retryTool = { ...tool };
      delete retryTool.allowed_domains;
      response = await anthropic.messages.create(
        { ...request, tools: [retryTool] },
        { timeout: this.requestTimeoutMs }
      );
    }

    const textBlocks = response.content.filter(
      (block): block is Anthropic.TextBlock => block.type === "text"
    );
    const content = textBlocks.map((block) => block.text).join("\n");
    const citationUrls = getCitationUrls(textBlocks);
    const images = extractAnthropicImageCandidates(content, citationUrls);

    return {
      images: images.slice(0, maxResults),
      latencyMs: Date.now() - start,
      query,
      provider: this.name,
    };
  }
}
