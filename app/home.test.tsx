import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

// Mock the hub loader to avoid async file I/O in tests
vi.mock("@/lib/hub-data", () => ({
  getHomeHubSections: vi.fn().mockImplementation(async () => {
    const data = await import("@/data/seed/home-trends.json");
    return data.default;
  }),
}));

vi.mock("@/lib/hub-state/server-auth", () => ({
  getHubUserFromServerCookies: vi.fn().mockResolvedValue(null),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

// Mock AtlasHomeClient to render sections without hooks complexity
vi.mock("@/components/hubs/atlas/AtlasHomeClient", () => ({
  default: ({ initialSections }: { initialSections: Array<{ id: string; title: string; subtitle: string; variant: string; trends: Array<{ slug: string; title: string; description: string; source: string; imageUrl: string; imageAlt: string }> }> }) => (
    <main>
      {initialSections.map((section) => (
        <section key={section.id}>
          <h2>{section.title}</h2>
          {section.trends.map((trend) => (
            <h3 key={trend.slug}>{trend.title}</h3>
          ))}
        </section>
      ))}
    </main>
  ),
}));

// Import after mocking
import Home from "./home/page";

describe("Home Page", () => {
  it("renders all 5 section titles", async () => {
    const HomeResolved = await Home({});
    render(HomeResolved);
    expect(screen.getByText("Sustained Trends")).toBeInTheDocument();
    expect(screen.getByText("Emerging Trends")).toBeInTheDocument();
    expect(screen.getByText("Point-in-Time Trends")).toBeInTheDocument();
    expect(screen.getByText("Customer Mindset")).toBeInTheDocument();
    expect(screen.getByText("Retailer Trends")).toBeInTheDocument();
  });

  it("renders 30 trend cards (h3 elements)", async () => {
    const HomeResolved = await Home({});
    render(HomeResolved);
    const headings = screen.getAllByRole("heading", { level: 3 });
    expect(headings).toHaveLength(30);
  });
});
