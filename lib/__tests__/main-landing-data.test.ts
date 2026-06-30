import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeData } from "@/types/home";

const mockGetHomeHubSections = vi.fn();
const mockGetBeautyHubSections = vi.fn();
const mockGetHomeHubSignature = vi.fn();
const mockGetBeautyHubSignature = vi.fn();

vi.mock("@/lib/hub-data", () => ({
  getHomeHubSections: (...args: unknown[]) => mockGetHomeHubSections(...args),
  getBeautyHubSections: (...args: unknown[]) => mockGetBeautyHubSections(...args),
  getHomeHubSignature: (...args: unknown[]) => mockGetHomeHubSignature(...args),
  getBeautyHubSignature: (...args: unknown[]) => mockGetBeautyHubSignature(...args),
}));

import {
  getMainLandingImageConfig,
  invalidateMainLandingImageCache,
  resolveSustainedPrimaryImage,
} from "@/lib/main-landing-data";

function makeSections(overrides?: {
  sustainedFirstImage?: string;
  sustainedSecondImage?: string;
  emergingImage?: string;
}): HomeData {
  return [
    {
      id: "sustained",
      title: "Sustained Trends",
      subtitle: "s",
      variant: "default",
      trends: [
        {
          slug: "trend-a",
          title: "Trend A",
          description: "desc",
          source: "Source A",
          imageUrl: overrides?.sustainedFirstImage ?? "https://example.com/a.jpg",
          imageAlt: "Alt A",
        },
        {
          slug: "trend-b",
          title: "Trend B",
          description: "desc",
          source: "Source B",
          imageUrl: overrides?.sustainedSecondImage ?? "https://example.com/b.jpg",
          imageAlt: "Alt B",
        },
      ],
    },
    {
      id: "emerging",
      title: "Emerging Trends",
      subtitle: "e",
      variant: "default",
      trends: [
        {
          slug: "trend-c",
          title: "Trend C",
          description: "desc",
          source: "Source C",
          imageUrl: overrides?.emergingImage ?? "https://example.com/c.jpg",
          imageAlt: "Alt C",
        },
      ],
    },
  ];
}

describe("main-landing-data", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-07T00:00:00.000Z"));
    invalidateMainLandingImageCache();
    mockGetHomeHubSignature.mockResolvedValue("home:v1");
    mockGetBeautyHubSignature.mockResolvedValue("beauty:v1:home:v1");
    mockGetHomeHubSections.mockResolvedValue(makeSections());
    mockGetBeautyHubSections.mockResolvedValue(makeSections());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    invalidateMainLandingImageCache();
  });

  it("selects the first sustained trend image when available", () => {
    const sections = makeSections({
      sustainedFirstImage: "https://example.com/first.jpg",
    });

    const selected = resolveSustainedPrimaryImage(sections, {
      imageUrl: "https://fallback.com/fallback.jpg",
      imageAlt: "fallback",
    });

    expect(selected.imageUrl).toBe("https://example.com/first.jpg");
    expect(selected.imageAlt).toBe("Alt A");
  });

  it("falls back to the next sustained image when first sustained trend image is missing", () => {
    const sections = makeSections({
      sustainedFirstImage: "",
      sustainedSecondImage: "https://example.com/second.jpg",
    });

    const selected = resolveSustainedPrimaryImage(sections, {
      imageUrl: "https://fallback.com/fallback.jpg",
      imageAlt: "fallback",
    });

    expect(selected.imageUrl).toBe("https://example.com/second.jpg");
    expect(selected.imageAlt).toBe("Alt B");
  });

  it("falls back deterministically when no sustained images exist", () => {
    const sections = makeSections({
      sustainedFirstImage: "",
      sustainedSecondImage: "",
      emergingImage: "",
    });

    const selected = resolveSustainedPrimaryImage(sections, {
      imageUrl: "https://fallback.com/fallback.jpg",
      imageAlt: "fallback",
    });

    expect(selected.imageUrl).toBe("https://fallback.com/fallback.jpg");
    expect(selected.imageAlt).toBe("fallback");
  });

  it("caches resolved main landing image config for matching signatures", async () => {
    await getMainLandingImageConfig();
    await getMainLandingImageConfig();

    expect(mockGetHomeHubSections).toHaveBeenCalledTimes(1);
    expect(mockGetBeautyHubSections).toHaveBeenCalledTimes(1);

    mockGetHomeHubSignature.mockResolvedValueOnce("home:v2");
    mockGetBeautyHubSignature.mockResolvedValueOnce("beauty:v2:home:v2");
    await getMainLandingImageConfig();

    expect(mockGetHomeHubSections).toHaveBeenCalledTimes(2);
    expect(mockGetBeautyHubSections).toHaveBeenCalledTimes(2);
  });
});
