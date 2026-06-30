import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The Anthropic SDK refuses to instantiate in the jsdom test environment
// without `dangerouslyAllowBrowser: true`. Mock the SDK so constructing the
// shared client (which `verifyAndSelectImage` does eagerly even on cache
// hits) succeeds. Test cases that hit the cache never call `messages.create`,
// so the stub never needs to return real responses.
vi.mock("@anthropic-ai/sdk", () => {
  class FakeAnthropic {
    messages = {
      create: vi.fn(async () => {
        throw new Error("Anthropic.messages.create called from a cache-only test");
      }),
    };
  }
  return { default: FakeAnthropic, Anthropic: FakeAnthropic };
});

import {
  verifyAndOrderTrendImages,
  isVerifierEnabledForSection,
} from "@/lib/image-quality-integration";
import { getCuratedDefaultImageUrl } from "@/lib/image-quality-defaults";
import type { HomeTrend } from "@/types/home";

const MODEL = "claude-haiku-4-5-20251001";

const sampleTrend = (overrides: Partial<HomeTrend> = {}): HomeTrend => ({
  title: "Test Trend",
  description: "desc",
  source: "WGSN",
  imageUrl: "https://example.com/primary.jpg",
  imageAlt: "alt",
  slug: "test-trend",
  alternativeImages: [
    { imageUrl: "https://example.com/alt0.jpg", originUrl: "", provider: "" },
    { imageUrl: "https://example.com/alt1.jpg", originUrl: "", provider: "" },
  ],
  ...overrides,
});

describe("isVerifierEnabledForSection", () => {
  beforeEach(() => {
    delete process.env.IMAGE_QUALITY_VERIFIER_ENABLED;
    delete process.env.IMAGE_QUALITY_VERIFIER_SECTIONS;
  });

  it("returns false when env flag unset", () => {
    expect(isVerifierEnabledForSection("colour-aesthetics")).toBe(false);
  });

  it("returns true when env flag is true and no allowlist", () => {
    process.env.IMAGE_QUALITY_VERIFIER_ENABLED = "true";
    expect(isVerifierEnabledForSection("colour-aesthetics")).toBe(true);
    expect(isVerifierEnabledForSection("anything")).toBe(true);
  });

  it("returns true only for sections on the allowlist", () => {
    process.env.IMAGE_QUALITY_VERIFIER_ENABLED = "true";
    process.env.IMAGE_QUALITY_VERIFIER_SECTIONS =
      "colour-aesthetics,interior-lifestyle";
    expect(isVerifierEnabledForSection("colour-aesthetics")).toBe(true);
    expect(isVerifierEnabledForSection("interior-lifestyle")).toBe(true);
    expect(isVerifierEnabledForSection("trade-shows")).toBe(false);
  });

  it("treats empty allowlist as all-sections-eligible", () => {
    process.env.IMAGE_QUALITY_VERIFIER_ENABLED = "true";
    process.env.IMAGE_QUALITY_VERIFIER_SECTIONS = "";
    expect(isVerifierEnabledForSection("anything")).toBe(true);
  });

  it("returns false when env flag is set to anything other than 'true'", () => {
    process.env.IMAGE_QUALITY_VERIFIER_ENABLED = "1";
    expect(isVerifierEnabledForSection("colour-aesthetics")).toBe(false);
  });

  it("returns false when sectionId is undefined and an allowlist is set", () => {
    process.env.IMAGE_QUALITY_VERIFIER_ENABLED = "true";
    process.env.IMAGE_QUALITY_VERIFIER_SECTIONS = "colour-aesthetics";
    expect(isVerifierEnabledForSection(undefined)).toBe(false);
  });
});

describe("verifyAndOrderTrendImages", () => {
  beforeEach(() => {
    delete process.env.IMAGE_QUALITY_VERIFIER_ENABLED;
    delete process.env.IMAGE_QUALITY_VERIFIER_SECTIONS;
    // The verifier eagerly constructs an Anthropic client even when every
    // candidate is a cache hit; provide a dummy key so the constructor
    // doesn't throw.
    process.env.ANTHROPIC_API_KEY = "test-key-placeholder";
  });

  afterEach(() => {
    // Don't restore SDK mock — it is module-scoped via vi.mock at the top.
  });

  it("with no context: returns input array unchanged (true no-op)", async () => {
    const input = [sampleTrend()];
    const result = await verifyAndOrderTrendImages(input, "home", undefined);
    expect(result).toBe(input);
  });

  it("with context but env flag off: returns input array unchanged", async () => {
    const input = [sampleTrend()];
    const result = await verifyAndOrderTrendImages(input, "home", {
      sectionId: "colour-aesthetics",
    });
    expect(result).toBe(input);
  });

  it("with context but section not on allowlist: returns input array unchanged", async () => {
    process.env.IMAGE_QUALITY_VERIFIER_ENABLED = "true";
    process.env.IMAGE_QUALITY_VERIFIER_SECTIONS = "interior-lifestyle";
    const input = [sampleTrend()];
    const result = await verifyAndOrderTrendImages(input, "home", {
      sectionId: "colour-aesthetics",
    });
    expect(result).toBe(input);
  });

  it("verifier ON + primary passes (via cache): returns trend with chosen primary unchanged, no cache updates", async () => {
    process.env.IMAGE_QUALITY_VERIFIER_ENABLED = "true";
    const { urlHash } = await import("@/lib/image-quality-verifier");
    const cache = {
      [urlHash("https://example.com/primary.jpg")]: {
        verdict: {
          is_low_quality: false,
          quality_score: 95,
          primary_reason: "none",
          details: "",
          flags: [],
        },
        classified_at: "2026-04-29T00:00:00Z",
        model: MODEL,
        attempt: "url" as const,
      },
    };
    const cacheUpdates: Array<Record<string, unknown>> = [];
    const result = await verifyAndOrderTrendImages([sampleTrend()], "home", {
      sectionId: "any",
      cache,
      onCardVerified: (_t, r) => cacheUpdates.push(r.cacheUpdates),
    });
    expect(result[0].imageUrl).toBe("https://example.com/primary.jpg");
    // Cache hit means no new updates flow through onCardVerified.
    expect(cacheUpdates).toEqual([{}]);
  });

  it("verifier ON + primary rejected + alt[0] passes: reorders so alt[0] becomes primary, rejected primary moves to alts[0]", async () => {
    process.env.IMAGE_QUALITY_VERIFIER_ENABLED = "true";
    const { urlHash } = await import("@/lib/image-quality-verifier");
    const cache = {
      [urlHash("https://example.com/primary.jpg")]: {
        verdict: {
          is_low_quality: true,
          quality_score: 25,
          primary_reason: "text_heavy",
          details: "logo on flat",
          flags: ["text_heavy"],
        },
        classified_at: "2026-04-29T00:00:00Z",
        model: MODEL,
        attempt: "url" as const,
      },
      [urlHash("https://example.com/alt0.jpg")]: {
        verdict: {
          is_low_quality: false,
          quality_score: 92,
          primary_reason: "none",
          details: "",
          flags: [],
        },
        classified_at: "2026-04-29T00:00:00Z",
        model: MODEL,
        attempt: "url" as const,
      },
    };

    const result = await verifyAndOrderTrendImages([sampleTrend()], "home", {
      sectionId: "any",
      cache,
    });

    expect(result[0].imageUrl).toBe("https://example.com/alt0.jpg");
    // Rejected primary preserved as the first alt with audit provider.
    const alts = result[0].alternativeImages ?? [];
    expect(alts[0].imageUrl).toBe("https://example.com/primary.jpg");
    expect(alts[0].provider).toBe("rejected-primary");
    // alt[1] should still be in the alts list.
    expect(alts.some((a) => a.imageUrl === "https://example.com/alt1.jpg")).toBe(
      true,
    );
  });

  it("verifier ON + all candidates rejected: chosen image is the curated home default; rejected primary tagged with default-used provider", async () => {
    process.env.IMAGE_QUALITY_VERIFIER_ENABLED = "true";
    const { urlHash } = await import("@/lib/image-quality-verifier");
    const lowVerdict = {
      verdict: {
        is_low_quality: true,
        quality_score: 10,
        primary_reason: "text_heavy",
        details: "logo",
        flags: [],
      },
      classified_at: "2026-04-29T00:00:00Z",
      model: MODEL,
      attempt: "url" as const,
    };
    const cache = {
      [urlHash("https://example.com/primary.jpg")]: lowVerdict,
      [urlHash("https://example.com/alt0.jpg")]: lowVerdict,
      [urlHash("https://example.com/alt1.jpg")]: lowVerdict,
    };
    const result = await verifyAndOrderTrendImages([sampleTrend()], "home", {
      sectionId: "any",
      cache,
    });
    expect(result[0].imageUrl).toBe(getCuratedDefaultImageUrl("home"));
    const alts = result[0].alternativeImages ?? [];
    expect(alts[0].provider).toBe("rejected-primary-curated-default-used");
    expect(alts[0].imageUrl).toBe("https://example.com/primary.jpg");
  });

  it("verifier ON + hub=beauty + needs-default: returns beauty curated default", async () => {
    process.env.IMAGE_QUALITY_VERIFIER_ENABLED = "true";
    const { urlHash } = await import("@/lib/image-quality-verifier");
    const lowVerdict = {
      verdict: {
        is_low_quality: true,
        quality_score: 10,
        primary_reason: "text_heavy",
        details: "logo",
        flags: [],
      },
      classified_at: "2026-04-29T00:00:00Z",
      model: MODEL,
      attempt: "url" as const,
    };
    const cache = {
      [urlHash("https://example.com/primary.jpg")]: lowVerdict,
      [urlHash("https://example.com/alt0.jpg")]: lowVerdict,
      [urlHash("https://example.com/alt1.jpg")]: lowVerdict,
    };
    const result = await verifyAndOrderTrendImages([sampleTrend()], "beauty", {
      sectionId: "fragrance",
      cache,
    });
    expect(result[0].imageUrl).toBe(getCuratedDefaultImageUrl("beauty"));
  });

  it("imagePinned=true: skipped entirely; primary unchanged even when cache says low-quality", async () => {
    process.env.IMAGE_QUALITY_VERIFIER_ENABLED = "true";
    const { urlHash } = await import("@/lib/image-quality-verifier");
    const cache = {
      [urlHash("https://example.com/primary.jpg")]: {
        verdict: {
          is_low_quality: true,
          quality_score: 10,
          primary_reason: "text_heavy",
          details: "logo",
          flags: [],
        },
        classified_at: "2026-04-29T00:00:00Z",
        model: MODEL,
        attempt: "url" as const,
      },
    };
    const pinnedTrend = sampleTrend({ imagePinned: true });
    const result = await verifyAndOrderTrendImages([pinnedTrend], "home", {
      sectionId: "any",
      cache,
    });
    expect(result[0].imageUrl).toBe(pinnedTrend.imageUrl);
    expect(result[0].alternativeImages).toEqual(pinnedTrend.alternativeImages);
  });

  it("onCardVerified callback throwing does not abort the pipeline", async () => {
    process.env.IMAGE_QUALITY_VERIFIER_ENABLED = "true";
    const { urlHash } = await import("@/lib/image-quality-verifier");
    const cache = {
      [urlHash("https://example.com/primary.jpg")]: {
        verdict: {
          is_low_quality: false,
          quality_score: 95,
          primary_reason: "none",
          details: "",
          flags: [],
        },
        classified_at: "2026-04-29T00:00:00Z",
        model: MODEL,
        attempt: "url" as const,
      },
    };
    const result = await verifyAndOrderTrendImages([sampleTrend()], "home", {
      sectionId: "any",
      cache,
      onCardVerified: () => {
        throw new Error("intentional test error");
      },
    });
    expect(result[0].imageUrl).toBe("https://example.com/primary.jpg");
  });
});
