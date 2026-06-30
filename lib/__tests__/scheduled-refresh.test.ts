import { describe, expect, it } from "vitest";

import {
  SCHEDULED_REFRESH_SECTIONS,
  buildScheduledRefreshPayload,
  getScheduledRefreshCategoryEngine,
  getScheduledRefreshApiPath,
  getNextSundayAt2300London,
  getScheduledRefreshLogPath,
  getScheduledRefreshRepoRoot,
  getScheduledRefreshStatusEndpoint,
  getSectionGenerationStatusPath,
} from "@/lib/scheduled-refresh";
import { isIncrementalRefreshEnabled } from "@/lib/incremental-refresh";

describe("scheduled refresh helpers", () => {
  it("resolves the repo root from the script url instead of process.cwd()", () => {
    expect(
      getScheduledRefreshRepoRoot(
        "file:///home/user/projects/innate-staging/scripts/scheduled-refresh.ts"
      )
    ).toBe("/home/user/projects/innate-staging");
  });

  it("builds refresh-log and status-file paths from the repo root", () => {
    const repoRoot = "/home/user/projects/innate-staging";

    expect(getScheduledRefreshLogPath(repoRoot)).toBe(
      "/home/user/projects/innate-staging/data/refresh-log.json"
    );
    expect(
      getSectionGenerationStatusPath(
        repoRoot,
        "home-overview",
        "interior-lifestyle"
      )
    ).toBe(
      "/home/user/projects/innate-staging/data/cache/home-overview/sections/interior-lifestyle/generation-status.json"
    );
  });

  it("computes the next Sunday 23:00 Europe/London during BST", () => {
    expect(
      getNextSundayAt2300London(new Date("2026-04-15T06:28:38.437Z"))
    ).toBe("2026-04-19T22:00:00.437Z");
  });

  it("computes the next Sunday 23:00 Europe/London during GMT", () => {
    expect(
      getNextSundayAt2300London(new Date("2026-12-15T10:00:00.000Z"))
    ).toBe("2026-12-20T23:00:00.000Z");
  });

  it("keeps weekly refresh coverage for shared Home and Beauty regeneration sections", () => {
    const keys = SCHEDULED_REFRESH_SECTIONS.map(
      (section) => `${section.hub}/${section.sectionId}`
    );

    expect(keys).toContain("home/sustained-themes");
    expect(keys).toContain("beauty/sustained-themes");
    expect(keys).toContain("home/emerging-themes");
    expect(keys).toContain("beauty/emerging-themes");
    expect(keys).toContain("home/interior-lifestyle");
    expect(keys).toContain("beauty/fragrance");
    expect(keys).toHaveLength(new Set(keys).size);
    expect(
      SCHEDULED_REFRESH_SECTIONS.every((section) =>
        isIncrementalRefreshEnabled(section.sectionId)
      )
    ).toBe(true);
  });

  it("uses background incremental streaming category payloads and stable route paths", () => {
    const homeCategory = {
      hub: "home",
      sectionId: "interior-lifestyle",
      type: "category",
    } as const;
    const beautyTheme = {
      hub: "beauty",
      sectionId: "sustained-themes",
      type: "theme",
    } as const;

    expect(getScheduledRefreshApiPath(homeCategory)).toBe(
      "/api/home/generate-section"
    );
    expect(getScheduledRefreshApiPath(beautyTheme)).toBe(
      "/api/beauty/generate-themes"
    );
    expect(buildScheduledRefreshPayload(homeCategory)).toEqual({
      sectionId: "interior-lifestyle",
      mode: "incremental",
      engine: "streaming",
      background: true,
      refreshTrigger: "scheduled",
    });
    expect(buildScheduledRefreshPayload(beautyTheme)).toEqual({
      sectionId: "sustained-themes",
      mode: "incremental",
      background: true,
      refreshTrigger: "scheduled",
    });
    expect(getScheduledRefreshStatusEndpoint("http://127.0.0.1:8082", beautyTheme)).toBe(
      "http://127.0.0.1:8082/api/beauty/section-generation-status?sectionId=sustained-themes"
    );
  });

  it("keeps an SDK rollback for scheduled category payloads", () => {
    const homeCategory = {
      hub: "home",
      sectionId: "interior-lifestyle",
      type: "category",
    } as const;

    expect(
      getScheduledRefreshCategoryEngine({
        SCHEDULED_INCREMENTAL_CATEGORY_ENGINE: "sdk",
      })
    ).toBe("sdk");
    expect(
      getScheduledRefreshCategoryEngine({
        SCHEDULED_INCREMENTAL_CATEGORY_ENGINE: "streaming",
      })
    ).toBe("streaming");
    expect(
      getScheduledRefreshCategoryEngine({
        SCHEDULED_INCREMENTAL_CATEGORY_ENGINE: "unexpected",
      })
    ).toBe("streaming");

    const original = process.env.SCHEDULED_INCREMENTAL_CATEGORY_ENGINE;
    try {
      process.env.SCHEDULED_INCREMENTAL_CATEGORY_ENGINE = "sdk";
      expect(buildScheduledRefreshPayload(homeCategory)).toMatchObject({
        sectionId: "interior-lifestyle",
        engine: "sdk",
      });
    } finally {
      if (original === undefined) {
        delete process.env.SCHEDULED_INCREMENTAL_CATEGORY_ENGINE;
      } else {
        process.env.SCHEDULED_INCREMENTAL_CATEGORY_ENGINE = original;
      }
    }
  });
});
