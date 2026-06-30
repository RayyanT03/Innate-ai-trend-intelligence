import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import SimplePasswordGate from "./SimplePasswordGate";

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

const mockFetch = vi.fn();
global.fetch = mockFetch;

function mockSessionCheck(authenticated: boolean) {
  mockFetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ authenticated }),
  });
}

beforeEach(() => {
  localStorageMock.clear();
  vi.clearAllMocks();
});

describe("SimplePasswordGate", () => {
  it("renders password form when not authenticated", async () => {
    mockSessionCheck(false);

    render(
      <SimplePasswordGate>
        <div>Protected Content</div>
      </SimplePasswordGate>
    );

    await waitFor(() => {
      expect(
        screen.getByText("Innate AI Intelligence Hub")
      ).toBeInTheDocument();
    });

    expect(screen.getByPlaceholderText("Password")).toBeInTheDocument();
    expect(screen.getByText("Sign In")).toBeInTheDocument();
    expect(screen.queryByText("Protected Content")).not.toBeInTheDocument();
    expect(mockFetch).toHaveBeenCalledWith("/api/site-auth", {
      method: "GET",
      cache: "no-store",
      credentials: "include",
    });
  });

  it("shows children when the session cookie is already valid", async () => {
    mockSessionCheck(true);

    render(
      <SimplePasswordGate>
        <div>Protected Content</div>
      </SimplePasswordGate>
    );

    await waitFor(() => {
      expect(screen.getByText("Protected Content")).toBeInTheDocument();
    });
  });

  it("shows children after successful authentication without touching localStorage", async () => {
    mockSessionCheck(false);
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true }),
    });

    render(
      <SimplePasswordGate>
        <div>Protected Content</div>
      </SimplePasswordGate>
    );

    await waitFor(() => {
      expect(screen.getByPlaceholderText("Password")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText("Password"), {
      target: { value: "some-password" },
    });
    fireEvent.click(screen.getByText("Sign In"));

    await waitFor(() => {
      expect(screen.getByText("Protected Content")).toBeInTheDocument();
    });

    expect(mockFetch).toHaveBeenCalledWith("/api/site-auth", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "some-password" }),
    });
    expect(localStorageMock.setItem).not.toHaveBeenCalled();
  });

  it("shows error message on invalid password", async () => {
    mockSessionCheck(false);
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ success: false, error: "Invalid password" }),
    });

    render(
      <SimplePasswordGate>
        <div>Protected Content</div>
      </SimplePasswordGate>
    );

    await waitFor(() => {
      expect(screen.getByPlaceholderText("Password")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText("Password"), {
      target: { value: "wrong" },
    });
    fireEvent.click(screen.getByText("Sign In"));

    await waitFor(() => {
      expect(screen.getByText("Invalid password")).toBeInTheDocument();
    });

    expect(screen.queryByText("Protected Content")).not.toBeInTheDocument();
  });

  it("cleans up the legacy localStorage flag", async () => {
    mockSessionCheck(false);

    render(
      <SimplePasswordGate>
        <div>Protected Content</div>
      </SimplePasswordGate>
    );

    await waitFor(() => {
      expect(localStorageMock.removeItem).toHaveBeenCalledWith("innate-main-auth");
    });
  });
});
