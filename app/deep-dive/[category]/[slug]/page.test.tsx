import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDeepDiveData: vi.fn(),
  getDeepDiveDataVersion: vi.fn(),
  getDeepDiveGenerationState: vi.fn(),
  getHubUserFromServerCookies: vi.fn(),
  assessDeepDiveTargetPayloadSafety: vi.fn(),
  detectStrongDeepDiveTemplateMarkers: vi.fn(),
  isCurrentHubPromotedDeepDiveTarget: vi.fn(),
  generateAndCacheDeepDive: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("notFound");
  }),
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));

vi.mock("@/components/deep-dive/home/DeepDiveHomeLayout", () => ({
  default: ({ slug }: { slug: string }) => (
    <div data-testid="home-layout">{slug}</div>
  ),
}));

vi.mock("@/components/deep-dive/beauty/DeepDiveBeautyLayout", () => ({
  default: ({ slug }: { slug: string }) => (
    <div data-testid="beauty-layout">{slug}</div>
  ),
}));

vi.mock("@/components/deep-dive/shared/DeepDiveEmptyState", () => ({
  default: ({
    trendName,
    status = "absent",
  }: {
    trendName: string;
    status?: string;
  }) => (
    <div data-testid="empty-state" data-status={status}>
      {trendName}
    </div>
  ),
}));

vi.mock("@/lib/data", () => ({
  getDeepDiveData: mocks.getDeepDiveData,
  getDeepDiveDataVersion: mocks.getDeepDiveDataVersion,
  getDeepDiveGenerationState: mocks.getDeepDiveGenerationState,
  SEED_MAP: { home: {}, beauty: {} },
}));

vi.mock("@/lib/deep-dive-citations", () => ({
  enrichHomeMarketDynamicsCitations: vi.fn((data) => data),
}));

vi.mock("@/lib/home-deep-dive-utils", () => ({
  enrichHomeCitationCatalog: vi.fn(async (data) => data),
}));

vi.mock("@/lib/beauty-deep-dive-builder", () => ({
  hydrateBeautyDeepDiveImages: vi.fn(async (data) => data),
  normalizeBeautyDeepDiveData: vi.fn((data) => data),
}));

vi.mock("@/lib/beauty-deep-dive-utils", () => ({
  enrichBeautyCitationCatalog: vi.fn(async (data) => data),
}));

vi.mock("@/lib/deep-dive-generation", () => ({
  generateAndCacheDeepDive: mocks.generateAndCacheDeepDive,
}));

vi.mock("@/lib/hub-state/server-auth", () => ({
  getHubUserFromServerCookies: mocks.getHubUserFromServerCookies,
}));

vi.mock("@/lib/deep-dive-target-safety", () => ({
  assessDeepDiveTargetPayloadSafety: mocks.assessDeepDiveTargetPayloadSafety,
  detectStrongDeepDiveTemplateMarkers: mocks.detectStrongDeepDiveTemplateMarkers,
  isCurrentHubPromotedDeepDiveTarget: mocks.isCurrentHubPromotedDeepDiveTarget,
}));

import DeepDivePage from "./page";

async function renderPage(category: "home" | "beauty", slug: string) {
  const page = await DeepDivePage({
    params: Promise.resolve({ category, slug }),
    searchParams: Promise.resolve({}),
  });
  render(page);
}

describe("DeepDivePage cache-miss behaviour", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getHubUserFromServerCookies.mockResolvedValue({
      id: "admin",
      role: "admin",
    });
    mocks.isCurrentHubPromotedDeepDiveTarget.mockResolvedValue(true);
    mocks.assessDeepDiveTargetPayloadSafety.mockResolvedValue({
      safe: true,
      strongTemplateMarkers: [],
    });
    mocks.detectStrongDeepDiveTemplateMarkers.mockReturnValue([]);
    mocks.getDeepDiveGenerationState.mockResolvedValue({
      status: "absent",
      updatedAtUtc: "2026-06-15T23:40:00.000Z",
    });
    mocks.getDeepDiveData.mockResolvedValue(null);
    mocks.getDeepDiveDataVersion.mockResolvedValue(null);
  });

  it("does not generate synchronously for a Home deep-dive cache miss", async () => {
    await renderPage("home", "new-card-profile");

    expect(screen.getByTestId("empty-state")).toHaveAttribute(
      "data-status",
      "absent"
    );
    expect(screen.getByText("New Card Profile")).toBeInTheDocument();
    expect(mocks.generateAndCacheDeepDive).not.toHaveBeenCalled();
    expect(mocks.isCurrentHubPromotedDeepDiveTarget).not.toHaveBeenCalled();
  });

  it("does not build the hub target index for a normal saved Home profile view", async () => {
    mocks.getDeepDiveData.mockResolvedValueOnce({
      data: { title: "Legacy Saved Profile" },
      source: "cache",
      version: "v1",
    });

    await renderPage("home", "legacy-saved-profile");

    expect(screen.getByTestId("empty-state")).toHaveAttribute(
      "data-status",
      "failed"
    );
    expect(mocks.detectStrongDeepDiveTemplateMarkers).toHaveBeenCalledWith({
      title: "Legacy Saved Profile",
    });
    expect(mocks.assessDeepDiveTargetPayloadSafety).not.toHaveBeenCalled();
    expect(mocks.isCurrentHubPromotedDeepDiveTarget).not.toHaveBeenCalled();
  });

  it("does not generate synchronously for a Beauty deep-dive cache miss", async () => {
    await renderPage("beauty", "new-beauty-profile");

    expect(screen.getByTestId("empty-state")).toHaveAttribute(
      "data-status",
      "absent"
    );
    expect(screen.getByText("New Beauty Profile")).toBeInTheDocument();
    expect(mocks.generateAndCacheDeepDive).not.toHaveBeenCalled();
    expect(mocks.isCurrentHubPromotedDeepDiveTarget).not.toHaveBeenCalled();
  });

  it("keeps pending generation as a fast pending page", async () => {
    mocks.getDeepDiveGenerationState.mockResolvedValueOnce({
      status: "pending",
      updatedAtUtc: "2026-06-15T23:40:00.000Z",
    });

    await renderPage("home", "queued-profile");

    expect(screen.getByTestId("empty-state")).toHaveAttribute(
      "data-status",
      "pending"
    );
    expect(mocks.generateAndCacheDeepDive).not.toHaveBeenCalled();
  });
});
