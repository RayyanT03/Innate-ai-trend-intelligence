import type {
  ImageSearchProvider,
  ImageSearchResult,
  ImageSearchOptions,
  SourcedImage,
} from "../image-sourcing";

/**
 * Perplexity Sonar API with return_images support.
 *
 * Uses the Sonar model with `return_images: true` to get structured
 * image results from web search. Supports domain filtering via
 * `search_domain_filter`.
 */
export class PerplexityImageSearch implements ImageSearchProvider {
  name = "perplexity";
  private requestTimeoutMs = Number(
    process.env.PERPLEXITY_IMAGE_TIMEOUT_MS || 15_000
  );

  private getApiKey(): string {
    const key = process.env.PERPLEXITY_API_KEY;
    if (!key) throw new Error("PERPLEXITY_API_KEY not set");
    return key;
  }

  async findImages(
    query: string,
    options?: ImageSearchOptions
  ): Promise<ImageSearchResult> {
    const start = Date.now();
    const apiKey = this.getApiKey();

    const maxResults = options?.maxResults || 5;

    const prompt = `Find ${maxResults} high-quality images of "${query}" related to home interior design and trends. Show me the most relevant, high-resolution images from reputable design and trend publications.`;

    const body: Record<string, unknown> = {
      model: "sonar",
      messages: [
        {
          role: "user",
          content: prompt,
        },
      ],
      return_images: true,
      return_related_questions: false,
    };

    // Add domain filtering if specified
    if (options?.domains && options.domains.length > 0) {
      body.search_domain_filter = options.domains.slice(0, 20);
    }

    const response = await fetch(
      "https://api.perplexity.ai/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.requestTimeoutMs),
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(
        `Perplexity API error ${response.status}: ${errorText}`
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

  /**
   * Perplexity returns images as an array of objects:
   * { image_url: string, origin_url: string, height: number, width: number, title: string }
   *
   * Falls back to extracting image URLs from message content markdown if the
   * structured images array is missing or empty.
   */
  private extractImages(
    responseData: Record<string, unknown>
  ): SourcedImage[] {
    const images: SourcedImage[] = [];

    // Perplexity returns images as objects with image_url, origin_url, width, height, title
    const rawImages = responseData.images as
      | Array<{
          image_url?: string;
          origin_url?: string;
          width?: number;
          height?: number;
          title?: string;
        }>
      | undefined;

    if (rawImages && Array.isArray(rawImages)) {
      for (const img of rawImages) {
        const url = img.image_url;
        if (typeof url === "string" && url.startsWith("http")) {
          images.push({
            imageUrl: url,
            originUrl: img.origin_url || "",
            width: img.width,
            height: img.height,
            provider: "perplexity",
          });
        }
      }
    }

    // Fallback: extract from message content if no structured images
    if (images.length === 0) {
      // Perplexity returns top-level `citations: string[]` alongside `choices`
      const citations = (responseData.citations as string[] | undefined) || [];

      const choices = responseData.choices as
        | Array<Record<string, unknown>>
        | undefined;
      if (choices && choices.length > 0) {
        const message = choices[0].message as
          | Record<string, unknown>
          | undefined;
        if (message) {
          const content = message.content as string | undefined;
          if (content) {
            // Extract markdown image URLs
            const mdImageRegex = /!\[.*?\]\((https?:\/\/[^\s)]+)\)/g;
            let match;
            while ((match = mdImageRegex.exec(content)) !== null) {
              images.push({
                imageUrl: match[1],
                originUrl: citations[images.length] || "",
                provider: "perplexity",
              });
            }

            // Extract bare URLs that look like images
            const urlRegex =
              /https?:\/\/[^\s"'<>]+\.(?:jpg|jpeg|png|webp|gif|avif)[^\s"'<>]*/gi;
            let urlMatch;
            while ((urlMatch = urlRegex.exec(content)) !== null) {
              const url = urlMatch[0];
              if (!images.some((img) => img.imageUrl === url)) {
                images.push({
                  imageUrl: url,
                  originUrl: citations[images.length] || "",
                  provider: "perplexity",
                });
              }
            }
          }
        }
      }

      // If still no images but we have citations, assign remaining citations
      // to existing images that lack originUrl
      if (citations.length > 0) {
        for (let i = 0; i < images.length; i++) {
          if (!images[i].originUrl && citations[i]) {
            images[i].originUrl = citations[i];
          }
        }
      }
    }

    return images;
  }
}
