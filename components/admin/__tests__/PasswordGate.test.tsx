import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import PasswordGate from "../PasswordGate";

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
  vi.clearAllMocks();
});

describe("PasswordGate", () => {
  it("renders password form when not authenticated", async () => {
    render(
      <PasswordGate>
        <div>Protected Content</div>
      </PasswordGate>
    );

    await waitFor(() => {
      expect(screen.getByText("Admin Access")).toBeInTheDocument();
    });

    expect(screen.getByPlaceholderText("Password")).toBeInTheDocument();
    expect(screen.getByText("Sign In")).toBeInTheDocument();
    expect(screen.queryByText("Protected Content")).not.toBeInTheDocument();
  });

  it("shows children after successful authentication", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true }),
    });

    render(
      <PasswordGate>
        <div>Protected Content</div>
      </PasswordGate>
    );

    await waitFor(() => {
      expect(screen.getByPlaceholderText("Password")).toBeInTheDocument();
    });

    const input = screen.getByPlaceholderText("Password");
    fireEvent.change(input, { target: { value: "test-password" } });
    fireEvent.click(screen.getByText("Sign In"));

    await waitFor(() => {
      expect(screen.getByText("Protected Content")).toBeInTheDocument();
    });

    expect(localStorageMock.setItem).toHaveBeenCalledWith(
      "innate-admin-auth",
      "true"
    );
  });

  it("shows children when already authenticated via localStorage", async () => {
    localStorageMock.getItem.mockReturnValueOnce("true");
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ authenticated: true }),
    });

    render(
      <PasswordGate>
        <div>Protected Content</div>
      </PasswordGate>
    );

    await waitFor(() => {
      expect(screen.getByText("Protected Content")).toBeInTheDocument();
    });

    expect(mockFetch).toHaveBeenCalledWith("/api/admin/auth", {
      method: "GET",
      cache: "no-store",
      credentials: "include",
    });
  });

  it("shows error message on invalid password", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ success: false, error: "Invalid password" }),
    });

    render(
      <PasswordGate>
        <div>Protected Content</div>
      </PasswordGate>
    );

    await waitFor(() => {
      expect(screen.getByPlaceholderText("Password")).toBeInTheDocument();
    });

    const input = screen.getByPlaceholderText("Password");
    fireEvent.change(input, { target: { value: "wrong" } });
    fireEvent.click(screen.getByText("Sign In"));

    await waitFor(() => {
      expect(screen.getByText("Invalid password")).toBeInTheDocument();
    });

    expect(screen.queryByText("Protected Content")).not.toBeInTheDocument();
  });
});
