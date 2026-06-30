import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// We need to import the verifier AFTER setting up env defaults so the
// shared-singleton Anthropic client is initialized lazily. Tests inject a
// stub client via `options.anthropicClient`, bypassing the singleton.
import {
  verifyAndSelectImage,
  urlHash,
  type ImageQualityCache,
  type Verdict,
  type VerifyTrend,
} from "@/lib/image-quality-verifier";
import { getCuratedDefaultImageUrl } from "@/lib/image-quality-defaults";

const MODEL = "claude-haiku-4-5-20251001";

interface StubMessage {
  text: string;
  usage?: { input_tokens: number; output_tokens: number };
}

interface FetchStubEntry {
  status?: number;
  contentType?: string;
  body?: Buffer;
  throws?: Error;
}

function jsonVerdict(v: Partial<Verdict>): string {
  const verdict: Verdict = {
    is_low_quality: false,
    quality_score: 90,
    primary_reason: "none",
    details: "",
    flags: [],
    ...v,
  };
  return JSON.stringify(verdict);
}

function makeStubAnthropic(replies: StubMessage[]): {
  client: {
    messages: { create: ReturnType<typeof vi.fn> };
  };
  calls: Array<{ image: unknown; userText: string }>;
} {
  const calls: Array<{ image: unknown; userText: string }> = [];
  const queue = [...replies];
  const create = vi.fn(async (req: { messages: { content: unknown[] }[] }) => {
    if (queue.length === 0) {
      throw new Error("Anthropic stub exhausted (no more queued replies)");
    }
    const next = queue.shift()!;
    const userMsg = req.messages[0];
    const content = userMsg?.content as Array<{
      type: string;
      source?: unknown;
      text?: string;
    }>;
    const imageBlock = content.find((c) => c.type === "image");
    const textBlock = content.find((c) => c.type === "text");
    calls.push({
      image: imageBlock?.source,
      userText: textBlock?.text ?? "",
    });
    return {
      content: [{ type: "text", text: next.text }],
      usage: next.usage ?? { input_tokens: 100, output_tokens: 30 },
    };
  });
  return {
    client: { messages: { create } },
    calls,
  };
}

function makeFetchStub(entries: Record<string, FetchStubEntry>): {
  fetchSpy: ReturnType<typeof vi.spyOn>;
  calls: string[];
} {
  const calls: string[] = [];
  const fetchSpy = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : (input as Request).url ?? String(input);
      calls.push(url);
      const entry = entries[url];
      if (!entry) {
        throw new Error(`Unhandled fetch in test: ${url}`);
      }
      if (entry.throws) throw entry.throws;
      const status = entry.status ?? 200;
      const headers = new Headers();
      if (entry.contentType) headers.set("content-type", entry.contentType);
      const body = entry.body ?? Buffer.alloc(0);
      // Use Response with the buffer.
      return new Response(body as unknown as BodyInit, { status, headers });
    });
  return { fetchSpy, calls };
}

const realImage = (sizeKb = 100): Buffer => Buffer.alloc(sizeKb * 1024, 0xab);

const trendBase: VerifyTrend = {
  imageUrl: "https://example.com/primary.jpg",
  imageAlt: "Some alt text",
  title: "Test Trend",
  alternativeImages: [
    { imageUrl: "https://example.com/alt0.jpg", originUrl: "", provider: "" },
    { imageUrl: "https://example.com/alt1.jpg", originUrl: "", provider: "" },
  ],
};

const ctx = { hub: "home" as const, section: "test-section" };

describe("image-quality-verifier", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    delete process.env.IMAGE_QUALITY_VERIFIER_ENABLED;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("env flag off → returns disabled, no Anthropic, no fetch", async () => {
    const stub = makeStubAnthropic([]);
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const result = await verifyAndSelectImage(trendBase, ctx, {
      anthropicClient: stub.client as never,
      // No forceEnabled; env flag stays unset; verifier should no-op.
    });

    expect(result.chosenRole).toBe("disabled");
    expect(result.chosenImageUrl).toBe(trendBase.imageUrl);
    expect(result.modelCalls).toBe(0);
    expect(stub.client.messages.create).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("imagePinned=true → returns primary unchanged with role pinned", async () => {
    const stub = makeStubAnthropic([]);
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const result = await verifyAndSelectImage(
      { ...trendBase, imagePinned: true },
      ctx,
      { anthropicClient: stub.client as never, forceEnabled: true },
    );

    expect(result.chosenRole).toBe("pinned");
    expect(result.chosenImageUrl).toBe(trendBase.imageUrl);
    expect(result.modelCalls).toBe(0);
    expect(stub.client.messages.create).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("URL-mode passes → primary chosen, no bytes call", async () => {
    const stub = makeStubAnthropic([
      { text: jsonVerdict({ is_low_quality: false, quality_score: 92 }) },
    ]);
    const fetch = makeFetchStub({
      "https://example.com/primary.jpg": {
        contentType: "image/jpeg",
        body: realImage(),
      },
    });

    const result = await verifyAndSelectImage(trendBase, ctx, {
      anthropicClient: stub.client as never,
      forceEnabled: true,
    });

    expect(result.chosenRole).toBe("primary");
    expect(result.chosenImageUrl).toBe(trendBase.imageUrl);
    expect(result.viaBytes).toBe(false);
    expect(result.modelCalls).toBe(1);
    expect(fetch.calls).toEqual(["https://example.com/primary.jpg"]);
    // Cache update written.
    expect(Object.keys(result.cacheUpdates)).toHaveLength(1);
  });

  it("URL-mode placeholder + bytes accepts → primary chosen via bytes", async () => {
    const stub = makeStubAnthropic([
      {
        text: jsonVerdict({
          is_low_quality: true,
          quality_score: 5,
          primary_reason: "unaesthetic",
          details: "no image available — placeholder",
          flags: ["unaesthetic"],
        }),
      },
      {
        text: jsonVerdict({
          is_low_quality: false,
          quality_score: 88,
        }),
      },
    ]);
    makeFetchStub({
      "https://example.com/primary.jpg": {
        contentType: "image/webp",
        body: realImage(),
      },
    });

    const result = await verifyAndSelectImage(trendBase, ctx, {
      anthropicClient: stub.client as never,
      forceEnabled: true,
    });

    expect(result.chosenRole).toBe("primary");
    expect(result.chosenImageUrl).toBe(trendBase.imageUrl);
    expect(result.viaBytes).toBe(true);
    expect(result.modelCalls).toBe(2);
  });

  it("URL-mode placeholder + bytes ALSO placeholder → preserve primary inconclusive", async () => {
    const stub = makeStubAnthropic([
      {
        text: jsonVerdict({
          is_low_quality: true,
          quality_score: 5,
          primary_reason: "unaesthetic",
          details: "no image available",
          flags: [],
        }),
      },
      {
        text: jsonVerdict({
          is_low_quality: true,
          quality_score: 8,
          primary_reason: "unaesthetic",
          details: "this image is missing or broken",
          flags: [],
        }),
      },
    ]);
    makeFetchStub({
      "https://example.com/primary.jpg": {
        contentType: "image/jpeg",
        body: realImage(),
      },
    });

    const result = await verifyAndSelectImage(trendBase, ctx, {
      anthropicClient: stub.client as never,
      forceEnabled: true,
    });

    expect(result.chosenRole).toBe("preserve");
    expect(result.chosenImageUrl).toBe(trendBase.imageUrl);
    expect(result.modelCalls).toBe(2);
    expect(Object.keys(result.cacheUpdates)).toHaveLength(0);
  });

  it("URL-mode rejects with non-placeholder → walks to alt[0] which passes", async () => {
    const stub = makeStubAnthropic([
      {
        text: jsonVerdict({
          is_low_quality: true,
          quality_score: 25,
          primary_reason: "text_heavy",
          details: "this is a logo on a flat background",
          flags: ["text_heavy"],
        }),
      },
      { text: jsonVerdict({ is_low_quality: false, quality_score: 90 }) },
    ]);
    makeFetchStub({
      "https://example.com/primary.jpg": {
        contentType: "image/jpeg",
        body: realImage(),
      },
      "https://example.com/alt0.jpg": {
        contentType: "image/jpeg",
        body: realImage(),
      },
    });

    const result = await verifyAndSelectImage(trendBase, ctx, {
      anthropicClient: stub.client as never,
      forceEnabled: true,
    });

    expect(result.chosenRole).toBe("alt");
    expect(result.chosenAltIndex).toBe(0);
    expect(result.chosenImageUrl).toBe("https://example.com/alt0.jpg");
    expect(result.modelCalls).toBe(2);
  });

  it("all candidates rejected → curated home default returned", async () => {
    const lowText = jsonVerdict({
      is_low_quality: true,
      quality_score: 25,
      primary_reason: "text_heavy",
      details: "logo image",
      flags: ["text_heavy"],
    });
    const stub = makeStubAnthropic([
      { text: lowText }, // primary
      { text: lowText }, // alt[0]
      { text: lowText }, // alt[1]
    ]);
    makeFetchStub({
      "https://example.com/primary.jpg": {
        contentType: "image/jpeg",
        body: realImage(),
      },
      "https://example.com/alt0.jpg": {
        contentType: "image/jpeg",
        body: realImage(),
      },
      "https://example.com/alt1.jpg": {
        contentType: "image/jpeg",
        body: realImage(),
      },
    });

    const result = await verifyAndSelectImage(trendBase, ctx, {
      anthropicClient: stub.client as never,
      forceEnabled: true,
    });

    expect(result.chosenRole).toBe("default");
    expect(result.chosenImageUrl).toBe(getCuratedDefaultImageUrl("home"));
    expect(result.modelCalls).toBe(3);
  });

  it("hub=beauty + needs-default returns beauty curated default", async () => {
    const lowText = jsonVerdict({
      is_low_quality: true,
      quality_score: 10,
      primary_reason: "text_heavy",
      details: "wordmark logo",
      flags: [],
    });
    const stub = makeStubAnthropic([
      { text: lowText },
      { text: lowText },
      { text: lowText },
    ]);
    makeFetchStub({
      "https://example.com/primary.jpg": {
        contentType: "image/jpeg",
        body: realImage(),
      },
      "https://example.com/alt0.jpg": {
        contentType: "image/jpeg",
        body: realImage(),
      },
      "https://example.com/alt1.jpg": {
        contentType: "image/jpeg",
        body: realImage(),
      },
    });

    const result = await verifyAndSelectImage(
      trendBase,
      { hub: "beauty", section: "fragrance" },
      { anthropicClient: stub.client as never, forceEnabled: true },
    );

    expect(result.chosenRole).toBe("default");
    expect(result.chosenImageUrl).toBe(getCuratedDefaultImageUrl("beauty"));
  });

  it("cache hit on primary skips Anthropic + fetch", async () => {
    const stub = makeStubAnthropic([]);
    const fetch = makeFetchStub({});
    const cache: ImageQualityCache = {
      [urlHash(trendBase.imageUrl)]: {
        verdict: {
          is_low_quality: false,
          quality_score: 95,
          primary_reason: "none",
          details: "",
          flags: [],
        },
        classified_at: "2026-04-28T00:00:00Z",
        model: MODEL,
        attempt: "url",
      },
    };

    const result = await verifyAndSelectImage(trendBase, ctx, {
      anthropicClient: stub.client as never,
      forceEnabled: true,
      cache,
    });

    expect(result.chosenRole).toBe("primary");
    expect(result.cacheHits).toBe(1);
    expect(result.modelCalls).toBe(0);
    expect(stub.client.messages.create).not.toHaveBeenCalled();
    expect(fetch.calls).toEqual([]);
  });

  it("AVIF content-type from primary fetch → skips primary and walks to alt", async () => {
    const stub = makeStubAnthropic([
      { text: jsonVerdict({ is_low_quality: false, quality_score: 91 }) },
    ]);
    makeFetchStub({
      "https://example.com/primary.jpg": {
        contentType: "image/avif",
        body: realImage(),
      },
      "https://example.com/alt0.jpg": {
        contentType: "image/jpeg",
        body: realImage(),
      },
    });

    const result = await verifyAndSelectImage(trendBase, ctx, {
      anthropicClient: stub.client as never,
      forceEnabled: true,
    });

    expect(result.candidates[0].result.outcome).toBe(
      "skipped_unsupported_media"
    );
    expect(result.chosenRole).toBe("alt");
    expect(result.chosenAltIndex).toBe(0);
    expect(result.chosenImageUrl).toBe("https://example.com/alt0.jpg");
    expect(result.modelCalls).toBe(1);
  });

  it("AVIF primary URL skips fetch and walks to supported alt", async () => {
    const stub = makeStubAnthropic([
      { text: jsonVerdict({ is_low_quality: false, quality_score: 91 }) },
    ]);
    const fetch = makeFetchStub({
      "https://example.com/alt0.jpg": {
        contentType: "image/jpeg",
        body: realImage(),
      },
    });

    const result = await verifyAndSelectImage(
      {
        ...trendBase,
        imageUrl: "https://example.com/primary.avif",
      },
      ctx,
      {
        anthropicClient: stub.client as never,
        forceEnabled: true,
      },
    );

    expect(result.candidates[0].result.outcome).toBe(
      "skipped_unsupported_media"
    );
    expect(result.chosenRole).toBe("alt");
    expect(result.chosenAltIndex).toBe(0);
    expect(result.chosenImageUrl).toBe("https://example.com/alt0.jpg");
    expect(fetch.calls).toEqual(["https://example.com/alt0.jpg"]);
    expect(result.modelCalls).toBe(1);
  });

  it("AVIF primary with no supported alternatives falls back to curated default", async () => {
    const stub = makeStubAnthropic([]);
    makeFetchStub({
      "https://example.com/primary.jpg": {
        contentType: "image/avif",
        body: realImage(),
      },
    });

    const result = await verifyAndSelectImage(
      { ...trendBase, alternativeImages: [] },
      ctx,
      {
        anthropicClient: stub.client as never,
        forceEnabled: true,
      },
    );

    expect(result.candidates[0].result.outcome).toBe(
      "skipped_unsupported_media"
    );
    expect(result.chosenRole).toBe("default");
    expect(result.chosenImageUrl).toBe(getCuratedDefaultImageUrl("home"));
    expect(result.modelCalls).toBe(0);
    expect(stub.client.messages.create).not.toHaveBeenCalled();
  });

  it("primary fetch network error → preserve, do not walk alts", async () => {
    const stub = makeStubAnthropic([]);
    makeFetchStub({
      "https://example.com/primary.jpg": {
        throws: new Error("ENOTFOUND"),
      },
      "https://example.com/alt0.jpg": {
        contentType: "image/jpeg",
        body: realImage(),
      },
    });

    const result = await verifyAndSelectImage(trendBase, ctx, {
      anthropicClient: stub.client as never,
      forceEnabled: true,
    });

    expect(result.chosenRole).toBe("preserve");
    expect(result.chosenImageUrl).toBe(trendBase.imageUrl);
    expect(result.modelCalls).toBe(0);
    expect(stub.client.messages.create).not.toHaveBeenCalled();
    // Should have stopped at the primary; alt0 never fetched.
    expect(result.candidates).toHaveLength(1);
  });

  it("fail-closed primary fetch error → walks to supported alt", async () => {
    const stub = makeStubAnthropic([
      { text: jsonVerdict({ is_low_quality: false, quality_score: 89 }) },
    ]);
    makeFetchStub({
      "https://example.com/primary.jpg": {
        throws: new Error("ENOTFOUND"),
      },
      "https://example.com/alt0.jpg": {
        contentType: "image/jpeg",
        body: realImage(),
      },
    });

    const result = await verifyAndSelectImage(trendBase, ctx, {
      anthropicClient: stub.client as never,
      forceEnabled: true,
      failClosedOnPrimaryInconclusive: true,
    });

    expect(result.chosenRole).toBe("alt");
    expect(result.chosenAltIndex).toBe(0);
    expect(result.chosenImageUrl).toBe("https://example.com/alt0.jpg");
    expect(result.modelCalls).toBe(1);
    expect(result.candidates).toHaveLength(2);
  });

  it("tiny payload (< MIN_BYTES) on primary → preserve", async () => {
    const stub = makeStubAnthropic([]);
    makeFetchStub({
      "https://example.com/primary.jpg": {
        contentType: "image/jpeg",
        body: Buffer.alloc(1024, 0), // 1 KB, below 3 KB threshold
      },
    });

    const result = await verifyAndSelectImage(trendBase, ctx, {
      anthropicClient: stub.client as never,
      forceEnabled: true,
    });

    expect(result.chosenRole).toBe("preserve");
    expect(result.modelCalls).toBe(0);
  });
});
