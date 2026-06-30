import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  fetchImageDataUri,
  fetchImagesMap,
} from "@/lib/export/fetch-image-data-uri";

function imageResponse(mime: string, bytes: number, contentLength?: number) {
  const body = new Uint8Array(bytes).fill(1);
  return {
    ok: true,
    headers: {
      get: (key: string) => {
        if (key === "content-type") return mime;
        if (key === "content-length")
          return contentLength === undefined ? null : String(contentLength);
        return null;
      },
    },
    arrayBuffer: async () => body.buffer,
  } as unknown as Response;
}

describe("fetchImageDataUri", () => {
  beforeEach(() => vi.restoreAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it("returns a base64 data URI for a valid image", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => imageResponse("image/jpeg", 1024))
    );
    const result = await fetchImageDataUri("https://example.com/a.jpg");
    expect(result).not.toBeNull();
    expect(result?.mime).toBe("image/jpeg");
    expect(result?.dataUri.startsWith("data:image/jpeg;base64,")).toBe(true);
    expect(result?.bytes).toBe(1024);
  });

  it("returns null for a non-image content-type", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => imageResponse("text/html", 1024))
    );
    expect(await fetchImageDataUri("https://example.com/page")).toBeNull();
  });

  it("returns null when content-length exceeds the cap", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => imageResponse("image/png", 10, 10 * 1024 * 1024))
    );
    expect(await fetchImageDataUri("https://example.com/huge.png")).toBeNull();
  });

  it("returns null when the downloaded buffer exceeds the cap", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => imageResponse("image/png", 6 * 1024 * 1024))
    );
    expect(await fetchImageDataUri("https://example.com/big.png")).toBeNull();
  });

  it("returns null on a non-ok response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, headers: { get: () => null } }) as unknown as Response)
    );
    expect(await fetchImageDataUri("https://example.com/404.png")).toBeNull();
  });

  it("returns null on network rejection / timeout", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("timeout");
      })
    );
    expect(await fetchImageDataUri("https://example.com/slow.png")).toBeNull();
  });

  it("returns null for an unparseable URL", async () => {
    expect(await fetchImageDataUri("not a url")).toBeNull();
  });

  it("resolves relative URLs against the origin", async () => {
    const fetchMock = vi.fn(async () => imageResponse("image/png", 16));
    vi.stubGlobal("fetch", fetchMock);
    await fetchImageDataUri("/uploads/x.png", "http://localhost:8083");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8083/uploads/x.png",
      expect.any(Object)
    );
  });
});

describe("fetchImagesMap", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("fetches unique urls once and keys by original url", async () => {
    const fetchMock = vi.fn(async () => imageResponse("image/png", 16));
    vi.stubGlobal("fetch", fetchMock);
    const map = await fetchImagesMap(
      [
        "https://e.com/1.png",
        "https://e.com/1.png", // duplicate
        "https://e.com/2.png",
      ],
      undefined,
      2
    );
    expect(map.size).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(map.get("https://e.com/1.png")).not.toBeNull();
  });

  it("records null for failures without throwing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("boom");
      })
    );
    const map = await fetchImagesMap(["https://e.com/x.png"]);
    expect(map.get("https://e.com/x.png")).toBeNull();
  });
});
