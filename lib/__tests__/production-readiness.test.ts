import { mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  PRODUCTION_GENERATED_NOISE_PATHS,
  PRODUCTION_RUNTIME_STATE_PATHS,
  getProductionRuntimePathStatuses,
  summarizeProductionReadiness,
} from "@/lib/production-readiness";

describe("production readiness contract", () => {
  it("reports required env readiness without exposing secret values", () => {
    const summary = summarizeProductionReadiness({
      ADMIN_PASSWORD: "client-admin-secret",
      SITE_GATE_PASSWORD: "site-gate-secret",
      OPENAI_API_KEY: "sk-prod-secret",
      ANTHROPIC_API_KEY: "anthropic-prod-secret",
      SITE_URL: "https://innate.example",
      INTERNAL_JOB_TOKEN: "internal-job-secret",
      PERPLEXITY_API_KEY: "perplexity-prod-secret",
      HUB_STATE_DB_PATH: "/mnt/data/hub-state.sqlite",
      HUB_UPLOAD_ENDPOINT: "https://objects.example",
      HUB_UPLOAD_BUCKET: "innate-uploads",
      HUB_UPLOAD_ACCESS_KEY_ID: "upload-key",
      HUB_UPLOAD_SECRET_ACCESS_KEY: "upload-secret",
      HUB_UPLOAD_PUBLIC_BASE_URL: "https://cdn.example",
      HUB_SESSION_COOKIE_SECURE: "0",
      ADMIN_SESSION_COOKIE_SECURE: "0",
      SITE_SESSION_COOKIE_SECURE: "0",
    });

    expect(summary.missingRequired).toEqual([]);
    expect(
      summary.env.find((status) => status.label === "Public site origin")
        ?.presentKeys
    ).toEqual(["SITE_URL"]);
    expect(
      summary.env.find(
        (status) => status.label === "Session cookie security mode"
      )?.presentKeys
    ).toEqual([
      "HUB_SESSION_COOKIE_SECURE",
      "ADMIN_SESSION_COOKIE_SECURE",
      "SITE_SESSION_COOKIE_SECURE",
    ]);
    expect(JSON.stringify(summary)).not.toContain("client-admin-secret");
    expect(JSON.stringify(summary)).not.toContain("site-gate-secret");
    expect(JSON.stringify(summary)).not.toContain("sk-prod-secret");
    expect(JSON.stringify(summary)).not.toContain("anthropic-prod-secret");
    expect(JSON.stringify(summary)).not.toContain("internal-job-secret");
    expect(JSON.stringify(summary)).not.toContain("perplexity-prod-secret");
    expect(JSON.stringify(summary)).not.toContain("upload-secret");
  });

  it("flags missing required generation/admin/origin variables", () => {
    const summary = summarizeProductionReadiness({});

    expect(summary.missingRequired).toEqual([
      "Admin password",
      "Site gate password",
      "Anthropic API key",
      "Public site origin",
      "Internal job token",
      "Hub user state database",
    ]);
    expect(summary.missingRecommended).toContain("Internal app origin");
    expect(summary.missingRecommended).toContain(
      "Session cookie security mode"
    );
    expect(summary.missingRecommended).toContain("Perplexity API key");
    expect(summary.missingRecommended).toContain("Hub upload object storage");
  });

  it("pins runtime state that must survive Google Cloud or Render deploys", () => {
    const paths = PRODUCTION_RUNTIME_STATE_PATHS.map(
      (item) => item.relativePath
    );

    expect(paths).toEqual(
      expect.arrayContaining([
        "data/cache",
        "data/cache/home-overview/sections",
        "data/cache/beauty-overview/sections",
        "data/cache/home",
        "data/cache/beauty",
        "data/cache/citation-fetch",
        "data/cache/trend-evidence.sqlite",
        "data/cache/hub-state.sqlite",
        "data/uploads",
        "data/cache/trend-refresh-requests",
        "data/refresh-log.json",
        "data/prompts",
        "data/sources",
        "data/config",
        "data/seed",
        "data-collection/collected",
      ])
    );

    const homeSections = PRODUCTION_RUNTIME_STATE_PATHS.find(
      (item) => item.relativePath === "data/cache/home-overview/sections"
    );
    const beautySections = PRODUCTION_RUNTIME_STATE_PATHS.find(
      (item) => item.relativePath === "data/cache/beauty-overview/sections"
    );

    expect(homeSections?.mustPersistAcrossDeploys).toBe(true);
    expect(homeSections?.examples).toEqual(
      expect.arrayContaining(["<section>/card-pool.json"])
    );
    expect(beautySections?.mustPersistAcrossDeploys).toBe(true);
    expect(beautySections?.examples).toEqual(
      expect.arrayContaining(["<section>/generation-status.json"])
    );
  });

  it("keeps generated audit/test outputs out of runtime-state persistence", () => {
    expect(PRODUCTION_GENERATED_NOISE_PATHS).toEqual(
      expect.arrayContaining([
        "test-results",
        "playwright-report",
        "e2e/screenshots",
        "tasks/audits",
        "tasks/evals",
        "data/snapshots",
      ])
    );

    const runtimePaths = new Set(
      PRODUCTION_RUNTIME_STATE_PATHS.map((item) => item.relativePath)
    );
    for (const noisePath of PRODUCTION_GENERATED_NOISE_PATHS) {
      expect(runtimePaths.has(noisePath)).toBe(false);
    }
  });

  it("inspects runtime path status without creating missing files", async () => {
    const tempRoot = await fsTempDir("production-readiness-");
    try {
      await mkdir(path.join(tempRoot, "data", "cache"), { recursive: true });
      await writeFile(
        path.join(tempRoot, "data", "refresh-log.json"),
        "{}\n",
        "utf8"
      );

      const statuses = getProductionRuntimePathStatuses(tempRoot);
      const refreshLog = statuses.find(
        (status) => status.relativePath === "data/refresh-log.json"
      );
      const homeSections = statuses.find(
        (status) =>
          status.relativePath === "data/cache/home-overview/sections"
      );

      expect(refreshLog).toMatchObject({
        exists: true,
        type: "file",
        writable: true,
      });
      expect(homeSections).toMatchObject({
        exists: false,
        type: "missing",
        inspectedPathExists: false,
      });
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });
});

async function fsTempDir(prefix: string): Promise<string> {
  const root = await import("node:fs/promises");
  return root.mkdtemp(path.join(os.tmpdir(), prefix));
}
