import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, it, expect, vi } from "vitest";

// Mock next/navigation
vi.mock("next/navigation", () => ({
  usePathname: () => "/admin",
  useSearchParams: () => new URLSearchParams("category=home"),
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
  }),
}));

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: vi.fn((key: string) => store[key] ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value;
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key];
    }),
    clear: vi.fn(() => {
      store = {};
    }),
  };
})();

Object.defineProperty(window, "localStorage", { value: localStorageMock });

// Mock fetch
const mockFetch = vi.fn();
global.fetch = mockFetch;

beforeEach(() => {
  localStorageMock.clear();
  mockFetch.mockReset();
});

describe("Admin Layout", () => {
  it("renders password gate when not authenticated", async () => {
    // Dynamically import after mocks are set up
    const AdminLayout = (await import("../../admin/layout")).default;

    render(
      <AdminLayout>
        <div>Dashboard Content</div>
      </AdminLayout>
    );

    await waitFor(() => {
      expect(screen.getByText("Admin Access")).toBeInTheDocument();
    });

    expect(screen.getByPlaceholderText("Password")).toBeInTheDocument();
    expect(screen.queryByText("Dashboard Content")).not.toBeInTheDocument();
  });

  it("renders sidebar and content when authenticated", async () => {
    localStorageMock.getItem.mockReturnValue("true");
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ authenticated: true }),
    });

    const AdminLayout = (await import("../../admin/layout")).default;

    render(
      <AdminLayout>
        <div>Dashboard Content</div>
      </AdminLayout>
    );

    await waitFor(() => {
      expect(screen.getByText("Dashboard Content")).toBeInTheDocument();
    });

    expect(mockFetch).toHaveBeenCalledWith("/api/admin/auth", {
      method: "GET",
      cache: "no-store",
      credentials: "include",
    });

    expect(screen.getByText("Innate AI")).toBeInTheDocument();
    expect(screen.getByText("Admin Panel")).toBeInTheDocument();
    expect(screen.getByText("Dashboard")).toBeInTheDocument();
    expect(screen.getByText("Prompt Lab (Home)")).toBeInTheDocument();
    expect(screen.getByText("Prompt Lab (Beauty)")).toBeInTheDocument();
    expect(screen.getByText("Back to Site")).toBeInTheDocument();
  });
});
