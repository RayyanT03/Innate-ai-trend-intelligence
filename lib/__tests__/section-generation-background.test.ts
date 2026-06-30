import { describe, expect, it, vi, beforeEach } from "vitest";

const mockSpawn = vi.fn();
const mockGetSectionGenerationState = vi.fn();
const mockMarkSectionGenerationPending = vi.fn();
const mockShouldApplyGenerationBackpressure = vi.fn();

vi.mock("node:child_process", () => ({
  default: { spawn: (...args: unknown[]) => mockSpawn(...args) },
  spawn: (...args: unknown[]) => mockSpawn(...args),
}));

vi.mock("@/lib/data", () => ({
  getSectionGenerationState: (...args: unknown[]) =>
    mockGetSectionGenerationState(...args),
  markSectionGenerationPending: (...args: unknown[]) =>
    mockMarkSectionGenerationPending(...args),
}));

vi.mock("@/lib/generation-concurrency", () => ({
  shouldApplyGenerationBackpressure: (...args: unknown[]) =>
    mockShouldApplyGenerationBackpressure(...args),
}));

import {
  enqueueSectionGeneration,
  type SectionJobApiPath,
} from "@/lib/section-generation-background";

function decodePayloadFromSpawn(): Record<string, unknown> {
  const args = mockSpawn.mock.calls[0]?.[1] as string[];
  const payloadFlagIndex = args.indexOf("--payload-base64");
  return JSON.parse(
    Buffer.from(args[payloadFlagIndex + 1], "base64").toString("utf8")
  ) as Record<string, unknown>;
}

describe("section generation background queue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSpawn.mockReturnValue({ unref: vi.fn() });
    mockGetSectionGenerationState.mockResolvedValue({ status: "ready" });
    mockShouldApplyGenerationBackpressure.mockReturnValue(false);
  });

  it.each([
    ["/api/home/generate-section", "home-overview", "interior-lifestyle"],
    ["/api/beauty/generate-section", "beauty-overview", "fragrance"],
    ["/api/home/generate-themes", "home-overview", "sustained-themes"],
    ["/api/beauty/generate-themes", "beauty-overview", "emerging-themes"],
  ] as const)(
    "queues %s with stable worker arguments",
    async (apiPath, dashboardCategory, sectionId) => {
      const result = await enqueueSectionGeneration({
        apiPath: apiPath as SectionJobApiPath,
        dashboardCategory,
        sectionId,
        mode: "incremental",
        payload: {
          sectionId,
          mode: "incremental",
          engine: "sdk",
          background: true,
        },
      });

      expect(result).toEqual({ queued: true, status: "pending" });
      expect(mockMarkSectionGenerationPending).toHaveBeenCalledWith(
        sectionId,
        dashboardCategory,
        "incremental"
      );
      expect(mockSpawn).toHaveBeenCalledTimes(1);

      const [command, args, options] = mockSpawn.mock.calls[0];
      expect(command).toContain("node_modules/.bin/tsx");
      expect(args).toEqual(
        expect.arrayContaining([
          expect.stringContaining("scripts/run-section-generation-job.ts"),
          "--api-path",
          apiPath,
          "--dashboard-category",
          dashboardCategory,
          "--section-id",
          sectionId,
          "--mode",
          "incremental",
        ])
      );
      expect(options).toMatchObject({
        cwd: process.cwd(),
        detached: true,
        stdio: "ignore",
      });
      expect(String(options.env.NODE_OPTIONS)).toContain(
        "--conditions=react-server"
      );
      expect(decodePayloadFromSpawn()).toEqual({
        sectionId,
        mode: "incremental",
        engine: "sdk",
        background: true,
      });
    }
  );

  it("does not spawn another worker when the section is already pending", async () => {
    mockGetSectionGenerationState.mockResolvedValue({ status: "pending" });

    const result = await enqueueSectionGeneration({
      apiPath: "/api/home/generate-section",
      dashboardCategory: "home-overview",
      sectionId: "interior-lifestyle",
      mode: "incremental",
      payload: { sectionId: "interior-lifestyle", background: true },
    });

    expect(result).toEqual({ queued: false, status: "pending" });
    expect(mockMarkSectionGenerationPending).not.toHaveBeenCalled();
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  it("requeues a stale pending section", async () => {
    mockGetSectionGenerationState.mockResolvedValue({
      status: "pending",
      startedAtUtc: "2026-06-18T00:00:00.000Z",
    });

    const result = await enqueueSectionGeneration({
      apiPath: "/api/home/generate-section",
      dashboardCategory: "home-overview",
      sectionId: "interior-lifestyle",
      mode: "incremental",
      payload: { sectionId: "interior-lifestyle", background: true },
    });

    expect(result).toEqual({ queued: true, status: "pending" });
    expect(mockMarkSectionGenerationPending).toHaveBeenCalled();
    expect(mockSpawn).toHaveBeenCalledTimes(1);
  });

  it("returns busy when generation backpressure is active", async () => {
    mockShouldApplyGenerationBackpressure.mockReturnValue(true);

    const result = await enqueueSectionGeneration({
      apiPath: "/api/home/generate-section",
      dashboardCategory: "home-overview",
      sectionId: "interior-lifestyle",
      mode: "incremental",
      payload: { sectionId: "interior-lifestyle", background: true },
    });

    expect(result).toMatchObject({ queued: false, status: "busy" });
    expect(mockGetSectionGenerationState).not.toHaveBeenCalled();
    expect(mockMarkSectionGenerationPending).not.toHaveBeenCalled();
    expect(mockSpawn).not.toHaveBeenCalled();
  });
});
