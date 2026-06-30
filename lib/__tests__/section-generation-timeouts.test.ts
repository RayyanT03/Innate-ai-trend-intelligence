import { describe, expect, it } from "vitest";

import {
  DEFAULT_SECTION_GENERATION_WORKER_TIMEOUT_MS,
  DEFAULT_SCHEDULED_REFRESH_POLL_TIMEOUT_BUFFER_MS,
  formatDurationMs,
  getScheduledRefreshPollTimeoutMs,
  getSectionGenerationWorkerTimeoutMs,
} from "@/lib/section-generation-timeouts";

describe("section generation timeout helpers", () => {
  it("defaults worker fetches to one hour", () => {
    expect(getSectionGenerationWorkerTimeoutMs({})).toBe(
      DEFAULT_SECTION_GENERATION_WORKER_TIMEOUT_MS
    );
  });

  it("defaults scheduled polling to the worker timeout plus a buffer", () => {
    expect(getScheduledRefreshPollTimeoutMs({})).toBe(
      DEFAULT_SECTION_GENERATION_WORKER_TIMEOUT_MS +
        DEFAULT_SCHEDULED_REFRESH_POLL_TIMEOUT_BUFFER_MS
    );
  });

  it("honors explicit worker and scheduled poll timeout overrides", () => {
    expect(
      getSectionGenerationWorkerTimeoutMs({
        SECTION_GENERATION_WORKER_TIMEOUT_MS: "120000",
      })
    ).toBe(120000);
    expect(
      getScheduledRefreshPollTimeoutMs({
        SECTION_GENERATION_WORKER_TIMEOUT_MS: "120000",
        SCHEDULED_REFRESH_SECTION_TIMEOUT_MS: "180000",
      })
    ).toBe(180000);
  });

  it("falls back for invalid timeout values", () => {
    expect(
      getSectionGenerationWorkerTimeoutMs({
        SECTION_GENERATION_WORKER_TIMEOUT_MS: "-1",
      })
    ).toBe(DEFAULT_SECTION_GENERATION_WORKER_TIMEOUT_MS);
  });

  it("formats timeout durations for logs", () => {
    expect(formatDurationMs(45_000)).toBe("45s");
    expect(formatDurationMs(3_900_000)).toBe("65m");
  });
});
