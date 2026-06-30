import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockSearchHubs = vi.fn();

vi.mock("@/lib/hub-search", () => ({
  searchHubs: (...args: unknown[]) => mockSearchHubs(...args),
}));

const { GET } = await import("./route");

function request(path: string) {
  return new NextRequest(`http://localhost${path}`);
}

describe("hub search API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("passes query and all scope to the shared search service", async () => {
    mockSearchHubs.mockResolvedValue({
      query: "barrier repair",
      scope: "all",
      total: 0,
      results: [],
    });

    const response = await GET(
      request("/api/hub-search?q=barrier%20repair&scope=all")
    );
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.query).toBe("barrier repair");
    expect(mockSearchHubs).toHaveBeenCalledWith({
      query: "barrier repair",
      scope: "all",
    });
  });

  it("allows category-scoped searches", async () => {
    mockSearchHubs.mockResolvedValue({
      query: "pantone",
      scope: "home",
      total: 1,
      results: [],
    });

    const response = await GET(request("/api/hub-search?q=pantone&scope=home"));

    expect(response.status).toBe(200);
    expect(mockSearchHubs).toHaveBeenCalledWith({
      query: "pantone",
      scope: "home",
    });
  });

  it("returns a safe 500 response when search fails", async () => {
    mockSearchHubs.mockRejectedValue(new Error("boom"));

    const response = await GET(
      request(`/api/hub-search?q=${"x".repeat(180)}`)
    );
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data.error).toBe("Search failed");
    expect(data.query).toHaveLength(120);
  });
});
