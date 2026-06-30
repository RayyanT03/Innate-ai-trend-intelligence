import { describe, expect, it } from "vitest";

import { extractAnthropicImageCandidates } from "../image-providers/anthropic";

describe("extractAnthropicImageCandidates", () => {
  it("extracts JSON image arrays with origin URLs", () => {
    const images = extractAnthropicImageCandidates(
      JSON.stringify([
        {
          imageUrl: "https://cdn.example.com/photo.jpg",
          originUrl: "https://www.dezeen.com/article",
        },
      ])
    );

    expect(images).toEqual([
      {
        imageUrl: "https://cdn.example.com/photo.jpg",
        originUrl: "https://www.dezeen.com/article",
        provider: "anthropic",
      },
    ]);
  });

  it("uses citation URLs as fallback origins for bare image URLs", () => {
    const images = extractAnthropicImageCandidates(
      "The image is https://assets.example.com/hero.webp",
      ["https://www.allure.com/story/example"]
    );

    expect(images[0]).toEqual({
      imageUrl: "https://assets.example.com/hero.webp",
      originUrl: "https://www.allure.com/story/example",
      provider: "anthropic",
    });
  });

  it("filters page URLs and duplicate image URLs", () => {
    const images = extractAnthropicImageCandidates(
      JSON.stringify([
        {
          imageUrl: "https://www.example.com/article",
          originUrl: "https://www.example.com/article",
        },
        {
          imageUrl: "https://cdn.example.com/photo.png",
          originUrl: "https://www.example.com/article",
        },
        {
          imageUrl: "https://cdn.example.com/photo.png",
          originUrl: "https://www.example.com/duplicate",
        },
      ])
    );

    expect(images).toHaveLength(1);
    expect(images[0].imageUrl).toBe("https://cdn.example.com/photo.png");
  });
});
