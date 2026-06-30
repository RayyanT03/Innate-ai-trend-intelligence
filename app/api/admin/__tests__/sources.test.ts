import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  ADMIN_SESSION_COOKIE,
  adminSessionCookieValue,
} from "@/lib/admin-auth";

const mockGetSources = vi.fn();
const mockSaveSources = vi.fn();

vi.mock("@/lib/sources", () => ({
  getSources: (...args: unknown[]) => mockGetSources(...args),
  saveSources: (...args: unknown[]) => mockSaveSources(...args),
}));

// Must import after vi.mock
const { GET, PUT } = await import("../sources/route");

// Next.js route handlers receive NextRequest, which extends Request
// but we need nextUrl.searchParams. Use the real NextRequest constructor.
import { NextRequest } from "next/server";

function makeNextGetRequest(category: string | null) {
  const url = category
    ? `http://localhost/api/admin/sources?category=${category}`
    : "http://localhost/api/admin/sources";
  return new NextRequest(url, { method: "GET", headers: adminHeaders() });
}

function makeNextPutRequest(body: unknown) {
  return new NextRequest("http://localhost/api/admin/sources", {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...adminHeaders() },
    body: JSON.stringify(body),
  });
}

const sampleSources = {
  agencies: ["Coveteur", "Scentmate"],
  online: ["Mintel", "Pantone"],
};

const ORIGINAL_ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const ADMIN_PASSWORD = "test-admin-password";

function adminHeaders() {
  return {
    cookie: `${ADMIN_SESSION_COOKIE}=${adminSessionCookieValue()}`,
  };
}

function restoreAdminPassword() {
  if (ORIGINAL_ADMIN_PASSWORD === undefined) {
    delete process.env.ADMIN_PASSWORD;
    return;
  }

  process.env.ADMIN_PASSWORD = ORIGINAL_ADMIN_PASSWORD;
}

describe("Sources API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.ADMIN_PASSWORD = ADMIN_PASSWORD;
  });

  afterEach(() => {
    restoreAdminPassword();
  });

  describe("GET", () => {
    it("returns sources for valid category", async () => {
      mockGetSources.mockResolvedValue(sampleSources);

      const res = await GET(makeNextGetRequest("home"));
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data).toEqual(sampleSources);
      expect(mockGetSources).toHaveBeenCalledWith("home");
    });

    it("returns 401 without an admin session", async () => {
      const res = await GET(
        new NextRequest("http://localhost/api/admin/sources?category=home", {
          method: "GET",
        })
      );
      const data = await res.json();

      expect(res.status).toBe(401);
      expect(data.error).toBe("Unauthorized");
      expect(mockGetSources).not.toHaveBeenCalled();
    });

    it('maps "home-overview" to home sources', async () => {
      mockGetSources.mockResolvedValue(sampleSources);

      const res = await GET(makeNextGetRequest("home-overview"));
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data).toEqual(sampleSources);
      expect(mockGetSources).toHaveBeenCalledWith("home-overview");
    });

    it("returns 400 for invalid category", async () => {
      const res = await GET(makeNextGetRequest("invalid"));
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.error).toContain("Invalid category");
    });

    it("returns 400 for missing category", async () => {
      const res = await GET(makeNextGetRequest(null));
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.error).toContain("Invalid category");
    });
  });

  describe("PUT", () => {
    it("saves sources and returns success", async () => {
      mockSaveSources.mockResolvedValue(undefined);

      const res = await PUT(
        makeNextPutRequest({ category: "beauty", sources: sampleSources })
      );
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data).toEqual({ success: true });
      expect(mockSaveSources).toHaveBeenCalledWith("beauty", sampleSources);
    });

    it("maps home-overview to home when saving", async () => {
      mockSaveSources.mockResolvedValue(undefined);

      const res = await PUT(
        makeNextPutRequest({ category: "home-overview", sources: sampleSources })
      );
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data).toEqual({ success: true });
      expect(mockSaveSources).toHaveBeenCalledWith("home", sampleSources);
    });

    it("returns 400 for missing category", async () => {
      const res = await PUT(
        makeNextPutRequest({ sources: sampleSources })
      );
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.error).toContain("Invalid category");
    });

    it("returns 400 for invalid sources shape (empty object)", async () => {
      const res = await PUT(
        makeNextPutRequest({ category: "home", sources: {} })
      );
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.error).toContain("non-empty object");
    });

    it("returns 400 for invalid sources shape (non-string array)", async () => {
      const res = await PUT(
        makeNextPutRequest({
          category: "home",
          sources: { agencies: [1, 2, 3] },
        })
      );
      const data = await res.json();

      expect(res.status).toBe(400);
      expect(data.error).toContain("array of strings");
    });
  });
});
