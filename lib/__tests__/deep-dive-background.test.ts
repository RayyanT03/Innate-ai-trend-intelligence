import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSpawn = vi.fn();
const mockGetDeepDiveGenerationState = vi.fn();
const mockMarkDeepDiveGenerationPending = vi.fn();

vi.mock("node:child_process", () => ({
  default: { spawn: (...args: unknown[]) => mockSpawn(...args) },
  spawn: (...args: unknown[]) => mockSpawn(...args),
}));

vi.mock("@/lib/data", () => ({
  getDeepDiveGenerationState: (...args: unknown[]) =>
    mockGetDeepDiveGenerationState(...args),
  markDeepDiveGenerationPending: (...args: unknown[]) =>
    mockMarkDeepDiveGenerationPending(...args),
}));

import { enqueueDeepDiveGeneration } from "@/lib/deep-dive-background";

describe("deep-dive background queue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSpawn.mockReturnValue({ unref: vi.fn() });
    mockGetDeepDiveGenerationState.mockResolvedValue({ status: "absent" });
  });

  it("spawns the local tsx worker for absent deep dives", async () => {
    const result = await enqueueDeepDiveGeneration("home", "test-trend");

    expect(result).toEqual({ queued: true, status: "pending" });
    expect(mockMarkDeepDiveGenerationPending).toHaveBeenCalledWith(
      "home",
      "test-trend"
    );
    const [command, args, options] = mockSpawn.mock.calls[0];
    expect(command).toContain("node_modules/.bin/tsx");
    expect(args).toEqual(
      expect.arrayContaining([
        expect.stringContaining("scripts/run-deep-dive-job.ts"),
        "--category",
        "home",
        "--slug",
        "test-trend",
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
  });

  it("does not spawn when a deep dive is already pending and fresh", async () => {
    mockGetDeepDiveGenerationState.mockResolvedValue({
      status: "pending",
      startedAtUtc: new Date().toISOString(),
    });

    const result = await enqueueDeepDiveGeneration("home", "test-trend");

    expect(result).toEqual({ queued: false, status: "pending" });
    expect(mockMarkDeepDiveGenerationPending).not.toHaveBeenCalled();
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  it("requeues a stale pending deep dive", async () => {
    mockGetDeepDiveGenerationState.mockResolvedValue({
      status: "pending",
      startedAtUtc: "2026-06-18T00:00:00.000Z",
    });

    const result = await enqueueDeepDiveGeneration("beauty", "test-trend");

    expect(result).toEqual({ queued: true, status: "pending" });
    expect(mockMarkDeepDiveGenerationPending).toHaveBeenCalledWith(
      "beauty",
      "test-trend"
    );
    expect(mockSpawn).toHaveBeenCalledTimes(1);
  });

  it("does not requeue ready deep dives", async () => {
    mockGetDeepDiveGenerationState.mockResolvedValue({ status: "ready" });

    const result = await enqueueDeepDiveGeneration("home", "test-trend");

    expect(result).toEqual({ queued: false, status: "ready" });
    expect(mockMarkDeepDiveGenerationPending).not.toHaveBeenCalled();
    expect(mockSpawn).not.toHaveBeenCalled();
  });
});
