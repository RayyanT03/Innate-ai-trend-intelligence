import { afterEach, describe, expect, it, vi } from "vitest";
import { safeJsonFetch } from "@/lib/safe-json-fetch";

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
});

function mockFetch(response: Response): void {
  global.fetch = vi.fn().mockResolvedValue(response) as typeof fetch;
}

describe("safeJsonFetch", () => {
  it("returns parsed JSON for successful responses", async () => {
    mockFetch(Response.json({ ok: true }));

    await expect(safeJsonFetch<{ ok: boolean }>("/api/test")).resolves.toEqual({
      ok: true,
    });
  });

  it("uses JSON error messages for failed responses", async () => {
    mockFetch(Response.json({ error: "Nope" }, { status: 400 }));

    await expect(safeJsonFetch("/api/test")).rejects.toThrow("Nope");
  });

  it("turns HTML failures into a friendly busy message", async () => {
    mockFetch(
      new Response("<html><body>Overloaded</body></html>", { status: 500 })
    );

    await expect(safeJsonFetch("/api/test")).rejects.toThrow(
      "The server was busy - please try again."
    );
  });

  it("does not expose JSON.parse token errors for successful non-JSON", async () => {
    mockFetch(new Response("<html>not json</html>", { status: 200 }));

    await expect(safeJsonFetch("/api/test")).rejects.toThrow(
      "The server returned an unexpected response. Please try again."
    );
  });
});
