import { accessSync, constants, existsSync, statSync } from "node:fs";
import path from "node:path";

export type ProductionEnvRequirementLevel =
  | "required"
  | "required-one-of"
  | "recommended"
  | "recommended-one-of"
  | "optional";

export interface ProductionEnvRequirement {
  label: string;
  keys: readonly string[];
  level: ProductionEnvRequirementLevel;
  secret: boolean;
  protects: string;
  notes?: string;
}

export interface ProductionEnvStatus extends ProductionEnvRequirement {
  presentKeys: string[];
  missingKeys: string[];
  satisfied: boolean;
}

export type ProductionRuntimePathKind =
  | "persistent-runtime"
  | "versioned-runtime-config"
  | "persistent-evidence-input"
  | "optional-runtime-artifact";

export interface ProductionRuntimePath {
  relativePath: string;
  kind: ProductionRuntimePathKind;
  mustPersistAcrossDeploys: boolean;
  protects: string;
  examples?: readonly string[];
  notes?: string;
}

export interface ProductionRuntimePathStatus extends ProductionRuntimePath {
  absolutePath: string;
  exists: boolean;
  writable: boolean;
  inspectedPath: string;
  inspectedPathExists: boolean;
  type: "file" | "directory" | "missing";
}

export interface ProductionReadinessSummary {
  env: ProductionEnvStatus[];
  missingRequired: string[];
  missingRecommended: string[];
}

export type ProductionEnv = Record<string, string | undefined>;

export const PRODUCTION_ENV_REQUIREMENTS: ProductionEnvRequirement[] = [
  {
    label: "Admin password",
    keys: ["ADMIN_PASSWORD"],
    level: "required",
    secret: true,
    protects: "admin login, internal research/admin pages, and protected APIs",
  },
  {
    label: "Site gate password",
    keys: ["SITE_GATE_PASSWORD"],
    level: "required",
    secret: true,
    protects: "the public landing-page entry gate (/api/site-auth)",
    notes:
      "Production fails closed without it (landing page cannot be unlocked). Rotate with `npm run gate-passwords`.",
  },
  {
    label: "OpenAI API key",
    keys: ["OPENAI_API_KEY"],
    level: "optional",
    secret: true,
    protects:
      "explicit OpenAI model overrides, admin LLM tests, and legacy fallback workflows",
    notes:
      "Not required for default production generation after the Anthropic structured-generation cutover.",
  },
  {
    label: "Anthropic API key",
    keys: ["ANTHROPIC_API_KEY"],
    level: "required",
    secret: true,
    protects:
      "structured generation, supplemental evidence search, incremental refresh, Agent SDK adjacent checks, image quality verification, and deep-dive hydration workflows",
  },
  {
    label: "Public site origin",
    keys: ["NEXT_PUBLIC_SITE_URL", "SITE_URL"],
    level: "required-one-of",
    secret: false,
    protects:
      "absolute URLs, same-deployment self-fetch fallback, generated links, and production health checks",
  },
  {
    label: "Internal app origin",
    keys: ["INTERNAL_APP_ORIGIN", "APP_ORIGIN", "NEXT_PUBLIC_APP_ORIGIN"],
    level: "recommended-one-of",
    secret: false,
    protects:
      "cron/background workers that self-fetch the live deployment without relying on localhost defaults",
  },
  {
    label: "Internal job token",
    keys: ["INTERNAL_JOB_TOKEN"],
    level: "required",
    secret: true,
    protects:
      "production mutation routes used by cron, background workers, Prompt Lab previews, and release diagnostics",
    notes:
      "Must be present in the app service and any cron/script environment that calls protected generation or version routes.",
  },
  {
    label: "Session cookie security mode",
    keys: [
      "HUB_SESSION_COOKIE_SECURE",
      "ADMIN_SESSION_COOKIE_SECURE",
      "SITE_SESSION_COOKIE_SECURE",
    ],
    level: "recommended",
    secret: false,
    protects:
      "site, hub, and admin login cookies across plain-HTTP static-IP and HTTPS deployments",
    notes:
      "Set all to 0 for a plain http://<static-ip>:8082 handoff; set all to 1 after moving behind HTTPS.",
  },
  {
    label: "Perplexity API key",
    keys: ["PERPLEXITY_API_KEY"],
    level: "recommended",
    secret: true,
    protects:
      "current Perplexity image sourcing and source verification workflows",
    notes:
      "Treat as required for full-fidelity client demos until image sourcing and verification are migrated off Perplexity.",
  },
  {
    label: "Image quality verifier",
    keys: ["IMAGE_QUALITY_VERIFIER_ENABLED"],
    level: "recommended",
    secret: false,
    protects:
      "default-on image quality gating for future Home and Beauty trend generation",
    notes: "Set to true in production when image-quality gating is expected.",
  },
  {
    label: "Hub user state database",
    keys: ["HUB_STATE_DB_PATH"],
    level: "required",
    secret: false,
    protects:
      "hub user accounts, sessions, personalized card overlays, and cached citation metadata",
    notes:
      "Must point at persistent storage on Railway/Render before enabling real hub users.",
  },
  {
    label: "Hub upload object storage",
    keys: [
      "HUB_UPLOAD_ENDPOINT",
      "HUB_UPLOAD_BUCKET",
      "HUB_UPLOAD_ACCESS_KEY_ID",
      "HUB_UPLOAD_SECRET_ACCESS_KEY",
      "HUB_UPLOAD_PUBLIC_BASE_URL",
    ],
    level: "recommended",
    secret: true,
    protects:
      "manual trend-card photo uploads across deploys and multi-instance production environments",
    notes:
      "Uploads default to local disk under data/uploads. Set HUB_UPLOAD_STORAGE=object plus these keys when moving to Railway/Render object storage or any multi-instance setup.",
  },
  {
    label: "Claude Agent SDK auth mode",
    keys: ["CLAUDE_AGENT_SDK_AUTH_MODE"],
    level: "optional",
    secret: false,
    protects:
      "OAuth-only vs API-key auth for all Claude Agent SDK generation and the claude CLI wrapper",
    notes:
      "Flip with `npm run claude-auth -- api_key|oauth` (edits .env.local, restarts innate.service, verifies via /api/admin/claude-auth-status?probe=1). Client handover deployments must use api_key — there is no ~/.claude OAuth login on client machines.",
  },
  {
    label: "Google Gemini API key",
    keys: ["GEMINI_API_KEY"],
    level: "optional",
    secret: true,
    protects: "Gemini image/search provider experiments when selected",
  },
];

export const PRODUCTION_RUNTIME_STATE_PATHS: ProductionRuntimePath[] = [
  {
    relativePath: "data/cache",
    kind: "persistent-runtime",
    mustPersistAcrossDeploys: true,
    protects:
      "all generated hub sections, deep dives, evidence DB files, citation fetches, and refresh request records",
  },
  {
    relativePath: "data/cache/home-overview/sections",
    kind: "persistent-runtime",
    mustPersistAcrossDeploys: true,
    protects:
      "Home hub section versions, active pointers, incremental card pools, and background generation status",
    examples: [
      "<section>/active.txt",
      "<section>/vN.json",
      "<section>/card-pool.json",
      "<section>/generation-status.json",
    ],
  },
  {
    relativePath: "data/cache/beauty-overview/sections",
    kind: "persistent-runtime",
    mustPersistAcrossDeploys: true,
    protects:
      "Beauty hub section versions, active pointers, incremental card pools, and background generation status",
    examples: [
      "<section>/active.txt",
      "<section>/vN.json",
      "<section>/card-pool.json",
      "<section>/generation-status.json",
    ],
  },
  {
    relativePath: "data/cache/home",
    kind: "persistent-runtime",
    mustPersistAcrossDeploys: true,
    protects:
      "generated Home deep-dive versions, active pointers, and background deep-dive status",
    examples: ["<slug>/active.txt", "<slug>/vN.json", "<slug>/status.json"],
  },
  {
    relativePath: "data/cache/beauty",
    kind: "persistent-runtime",
    mustPersistAcrossDeploys: true,
    protects:
      "generated Beauty deep-dive versions, active pointers, and background deep-dive status",
    examples: ["<slug>/active.txt", "<slug>/vN.json", "<slug>/status.json"],
  },
  {
    relativePath: "data/cache/citation-fetch",
    kind: "persistent-runtime",
    mustPersistAcrossDeploys: true,
    protects:
      "bounded Home/Beauty deep-dive citation fetch normalization and first-party image hydration caches",
  },
  {
    relativePath: "data/cache/trend-evidence.sqlite",
    kind: "persistent-runtime",
    mustPersistAcrossDeploys: true,
    protects:
      "scraped evidence lookup, grounding, source verification, and local evidence generation workflows",
    notes:
      "SQLite sidecar files such as -wal and -shm should stay with the DB during live operation or backup.",
  },
  {
    relativePath: "data/cache/hub-state.sqlite",
    kind: "persistent-runtime",
    mustPersistAcrossDeploys: true,
    protects:
      "hub accounts, sessions, per-user card overlays, uploaded-image selections, and citation date cache",
    notes:
      "In production prefer HUB_STATE_DB_PATH on persistent storage or a managed database migration before enabling users.",
  },
  {
    relativePath: "data/uploads",
    kind: "persistent-runtime",
    mustPersistAcrossDeploys: true,
    protects:
      "local trend-card photo uploads while object storage is not configured",
    notes:
      "Default local upload target. Mount as persistent storage for current single-instance deployments; migrate to object storage before horizontal scaling.",
  },
  {
    relativePath: "data/cache/trend-refresh-requests",
    kind: "persistent-runtime",
    mustPersistAcrossDeploys: true,
    protects: "scrape refresh request records emitted by insufficient-evidence flows",
  },
  {
    relativePath: "data/refresh-log.json",
    kind: "persistent-runtime",
    mustPersistAcrossDeploys: true,
    protects: "weekly refresh history and the `/refresh-status` page",
  },
  {
    relativePath: "data/prompts",
    kind: "versioned-runtime-config",
    mustPersistAcrossDeploys: true,
    protects: "editable Home/Beauty/deep-dive prompt contracts and output schemas",
  },
  {
    relativePath: "data/sources",
    kind: "versioned-runtime-config",
    mustPersistAcrossDeploys: true,
    protects: "approved Home and Beauty source universes",
  },
  {
    relativePath: "data/config",
    kind: "versioned-runtime-config",
    mustPersistAcrossDeploys: true,
    protects: "trend generation policies and source usage policies",
  },
  {
    relativePath: "data/seed",
    kind: "versioned-runtime-config",
    mustPersistAcrossDeploys: true,
    protects: "seed hub and representative deep-dive fallback content",
  },
  {
    relativePath: "data-collection/collected",
    kind: "persistent-evidence-input",
    mustPersistAcrossDeploys: true,
    protects:
      "raw collected evidence used to rebuild or refresh the trend evidence index",
  },
  {
    relativePath: "public/agent-research",
    kind: "optional-runtime-artifact",
    mustPersistAcrossDeploys: false,
    protects:
      "internal research playground run artifacts, if the playground is used in production",
  },
];

export const PRODUCTION_GENERATED_NOISE_PATHS = [
  "test-results",
  "playwright-report",
  "e2e/screenshots",
  "tasks/audits",
  "tasks/evals",
  "data/snapshots",
] as const;

function hasEnvValue(env: ProductionEnv, key: string): boolean {
  return typeof env[key] === "string" && env[key]!.trim().length > 0;
}

function isOneOf(level: ProductionEnvRequirementLevel): boolean {
  return level === "required-one-of" || level === "recommended-one-of";
}

function isRequired(level: ProductionEnvRequirementLevel): boolean {
  return level === "required" || level === "required-one-of";
}

function isRecommended(level: ProductionEnvRequirementLevel): boolean {
  return level === "recommended" || level === "recommended-one-of";
}

export function summarizeProductionReadiness(
  env: ProductionEnv = process.env
): ProductionReadinessSummary {
  const statuses = PRODUCTION_ENV_REQUIREMENTS.map((requirement) => {
    const presentKeys = requirement.keys.filter((key) => hasEnvValue(env, key));
    const missingKeys = requirement.keys.filter((key) => !hasEnvValue(env, key));
    const satisfied = isOneOf(requirement.level)
      ? presentKeys.length > 0
      : missingKeys.length === 0;

    return {
      ...requirement,
      presentKeys,
      missingKeys,
      satisfied,
    };
  });

  return {
    env: statuses,
    missingRequired: statuses
      .filter((status) => isRequired(status.level) && !status.satisfied)
      .map((status) => status.label),
    missingRecommended: statuses
      .filter((status) => isRecommended(status.level) && !status.satisfied)
      .map((status) => status.label),
  };
}

function canAccess(filePath: string, mode: number): boolean {
  try {
    accessSync(filePath, mode);
    return true;
  } catch {
    return false;
  }
}

export function getProductionRuntimePathStatuses(
  repoRoot: string = process.cwd()
): ProductionRuntimePathStatus[] {
  return PRODUCTION_RUNTIME_STATE_PATHS.map((runtimePath) => {
    const absolutePath = path.resolve(repoRoot, runtimePath.relativePath);
    const exists = existsSync(absolutePath);
    const type = exists
      ? statSync(absolutePath).isDirectory()
        ? "directory"
        : "file"
      : "missing";
    const inspectedPath = exists ? absolutePath : path.dirname(absolutePath);
    const inspectedPathExists = existsSync(inspectedPath);
    const writable =
      inspectedPathExists && canAccess(inspectedPath, constants.W_OK);

    return {
      ...runtimePath,
      absolutePath,
      exists,
      writable,
      inspectedPath,
      inspectedPathExists,
      type,
    };
  });
}
