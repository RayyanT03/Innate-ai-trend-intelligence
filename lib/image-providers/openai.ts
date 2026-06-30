import type {
  ImageSearchProvider,
  ImageSearchResult,
  ImageSearchOptions,
  SourcedImage,
} from "../image-sourcing";

/**
 * OpenAI Responses API with web_search_preview tool.
 *
 * Uses the Responses API (not Chat Completions) to leverage built-in web search.
 * The model searches the web and returns image URLs as a JSON array in its
 * text output. We also check annotations for url_citation entries as a fallback.
 *
 * NOTE: The tool type must be "web_search_preview" (not "web_search") — the
 * plain "web_search" variant returns empty results for image-finding prompts.
 */
export class OpenAIImageSearch implements ImageSearchProvider {
  name = "openai";

  private getApiKey(): string {
    const key = process.env.OPENAI_API_KEY;
    if (!key) throw new Error("OPENAI_API_KEY not set");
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
        ? ` Search specifically on these domains: ${options.domains.join(", ")}.`
        : "";

    const maxResults = options?.maxResults || 5;

    const prompt = `Search the web for high-quality images of "${query}" related to home interior design and trends.${domainHint}

Find ${maxResults} relevant images. For each image, provide:
1. The direct URL to the image file (src attribute, ending in .jpg, .jpeg, .png, .webp, etc.)
2. The page URL where the image appears
3. A short description of the image

Return ONLY a JSON array in this exact format:
[{"imageUrl": "https://example.com/photo.jpg", "originUrl": "https://example.com/page", "description": "description"}]

Important: You must return actual image file URLs you find on the web, not page URLs. Look at image src attributes on the pages you visit.`;

    const body = {
      model: "gpt-4o",
      tools: [{ type: "web_search_preview" as const }],
      input: prompt,
    };

    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(
        `OpenAI Responses API error ${response.status}: ${errorText}`
      );
    }

    const data = await response.json();
    const latencyMs = Date.now() - start;

    const images = this.extractImages(data);

    return {
      images: images.slice(0, maxResults),
      latencyMs,
      query,
      provider: this.name,
    };
  }

  private extractImages(responseData: Record<string, unknown>): SourcedImage[] {
    const images: SourcedImage[] = [];

    // The Responses API returns output as an array of items.
    // Look for message items with text content that may contain JSON image arrays.
    const output = responseData.output as Array<Record<string, unknown>> | undefined;
    if (!output) return images;

    for (const item of output) {
      if (item.type !== "message") continue;

      const content = item.content as Array<Record<string, unknown>> | undefined;
      if (!content) continue;

      for (const block of content) {
        if (block.type !== "output_text") continue;

        const text = block.text as string;
        if (!text) continue;

        // Try to extract JSON array from text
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
                    provider: "openai",
                  });
                }
              }
            }
          } catch {
            // JSON parse failed, try regex extraction
          }
        }

        // Also extract any URLs from annotations
        const annotations = block.annotations as Array<Record<string, unknown>> | undefined;
        if (annotations) {
          for (const ann of annotations) {
            if (ann.type === "url_citation" && ann.url) {
              const url = ann.url as string;
              if (this.looksLikeImageUrl(url)) {
                images.push({
                  imageUrl: url,
                  originUrl: url,
                  provider: "openai",
                });
              }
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
