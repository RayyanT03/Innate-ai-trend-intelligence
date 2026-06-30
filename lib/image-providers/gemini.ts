import type {
  ImageSearchProvider,
  ImageSearchResult,
  ImageSearchOptions,
  SourcedImage,
} from "../image-sourcing";

/**
 * Models to try in order. Per-model free-tier quotas are independent,
 * so if one model is exhausted we fall through to the next.
 */
const MODEL_FALLBACK_CHAIN = [
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
];

/**
 * Google Gemini API with google_search grounding tool.
 *
 * Uses Gemini's built-in Google Search grounding to find images.
 * The groundingMetadata in the response may include search results
 * with image URLs.
 */
export class GeminiImageSearch implements ImageSearchProvider {
  name = "gemini";

  private getApiKey(): string {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error("GEMINI_API_KEY not set");
    return key;
  }

  async findImages(
    query: string,
    options?: ImageSearchOptions
  ): Promise<ImageSearchResult> {
    const start = Date.now();
    const apiKey = this.getApiKey();

    const domainHint =
      options?.domains && options.domains.length > 0
        ? ` Focus on these sources: ${options.domains.join(", ")}.`
        : "";

    const maxResults = options?.maxResults || 5;

    const prompt = `Find ${maxResults} high-quality images of "${query}" related to home interior design and trends.${domainHint}

For each image, provide the direct image URL and the page URL where it was found.

Return ONLY a JSON array with this exact format:
[{"imageUrl": "direct_image_url", "originUrl": "page_url"}]

If you cannot find direct image URLs, return an empty array [].`;

    const body = {
      contents: [
        {
          role: "user",
          parts: [{ text: prompt }],
        },
      ],
      tools: [{ google_search: {} }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 2048,
      },
    };

    // Try each model in the fallback chain until one succeeds
    let lastError: Error | null = null;

    for (const model of MODEL_FALLBACK_CHAIN) {
      try {
        const data = await this.callModel(model, apiKey, body);
        const latencyMs = Date.now() - start;
        const images = this.extractImages(data);

        return {
          images: images.slice(0, maxResults),
          latencyMs,
          query,
          provider: this.name,
        };
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        const is429 = lastError.message.includes("429");
        console.warn(
          `[Gemini] model=${model} failed (${is429 ? "rate limited" : "error"}): ${lastError.message.slice(0, 200)}`
        );
        // Only fall through to next model on 429; other errors are not quota-related
        if (!is429) {
          throw lastError;
        }
      }
    }

    // All models exhausted
    throw new Error(
      `All Gemini models rate-limited. Last error: ${lastError?.message ?? "unknown"}`
    );
  }

  /**
   * Call a single Gemini model and return the parsed JSON response.
   * Throws on non-2xx status.
   */
  private async callModel(
    model: string,
    apiKey: string,
    body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Gemini API error ${response.status}: ${errorText}`);
    }

    return response.json() as Promise<Record<string, unknown>>;
  }

  private extractImages(
    responseData: Record<string, unknown>
  ): SourcedImage[] {
    const images: SourcedImage[] = [];

    const candidates = responseData.candidates as
      | Array<Record<string, unknown>>
      | undefined;
    if (!candidates || candidates.length === 0) return images;

    const candidate = candidates[0];

    // Extract from text content (model may return JSON with image URLs)
    const content = candidate.content as Record<string, unknown> | undefined;
    if (content) {
      const parts = content.parts as
        | Array<Record<string, unknown>>
        | undefined;
      if (parts) {
        for (const part of parts) {
          const text = part.text as string | undefined;
          if (!text) continue;

          const jsonMatch = text.match(/\[[\s\S]*\]/);
          if (jsonMatch) {
            try {
              const parsed = JSON.parse(jsonMatch[0]);
              if (Array.isArray(parsed)) {
                for (const item of parsed) {
                  if (item.imageUrl && typeof item.imageUrl === "string") {
                    images.push({
                      imageUrl: item.imageUrl,
                      originUrl: item.originUrl || "",
                      provider: "gemini",
                    });
                  } else if (
                    item.originUrl &&
                    typeof item.originUrl === "string"
                  ) {
                    // Model returned page URL but no image URL -- still useful
                    images.push({
                      imageUrl: "",
                      originUrl: item.originUrl,
                      provider: "gemini",
                    });
                  }
                }
              }
            } catch {
              // JSON parse failed
            }
          }
        }
      }
    }

    // Extract from groundingMetadata
    const groundingMetadata = candidate.groundingMetadata as
      | Record<string, unknown>
      | undefined;
    if (groundingMetadata) {
      const chunks = groundingMetadata.groundingChunks as
        | Array<Record<string, unknown>>
        | undefined;
      if (chunks) {
        for (const chunk of chunks) {
          const web = chunk.web as Record<string, unknown> | undefined;
          if (web && web.uri) {
            const uri = web.uri as string;
            if (this.looksLikeImageUrl(uri)) {
              images.push({
                imageUrl: uri,
                originUrl: web.title ? `${web.title}` : uri,
                provider: "gemini",
              });
            }
          }
        }
      }

    }

    return images;
  }

  private looksLikeImageUrl(url: string): boolean {
    const imageExtensions = [".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif"];
    const lower = url.toLowerCase();
    return imageExtensions.some((ext) => lower.includes(ext));
  }
}
