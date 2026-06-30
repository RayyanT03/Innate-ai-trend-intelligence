import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const MUTATING_METHODS = ["POST", "PUT", "PATCH", "DELETE"] as const;
type MutatingMethod = (typeof MUTATING_METHODS)[number];

interface GuardExpectation {
  description: string;
  pattern: RegExp;
  filePath?: string;
  minimumMatches?: number;
}

interface RouteProtection {
  methods: readonly MutatingMethod[];
  protection: string;
  expectations: readonly GuardExpectation[];
}

const adminGuard = expectation("requires admin session", /requireAdmin\s*\(/);
const adminOrInternalGuard = expectation(
  "requires hub admin or internal job auth",
  /requireHubAdminOrInternalJob\s*\(/
);
const hubUserGuard = expectation(
  "requires a signed-in hub user",
  /getHubUserFromRequest\s*\(/
);
const hubAdminRoleGuard = expectation(
  "enforces hub admin role",
  /role\s*!==\s*["']admin["']/
);
const delegatedCardAction = expectation(
  "delegates to shared card-action handler",
  /handleCardActionPost\s*\(/
);
const delegatedSectionUpdate = expectation(
  "delegates to shared section-update handler",
  /handleSectionUpdate\s*\(/
);
const delegatedSectionConfig = expectation(
  "delegates to shared section-config handler",
  /handleSectionConfigUpdate\s*\(/
);
const generationUserPolicy = [
  expectation(
    "requires user or internal job before body parsing",
    /requireHubUserOrInternalJob\s*\(/
  ),
  expectation(
    "enforces generation access policy",
    /requireHubGenerationAccess\s*\(/
  ),
] as const;

const ROUTE_PROTECTIONS = {
  "app/api/admin/auth/route.ts": route(["POST"], "admin session login", [
    expectation("validates ADMIN_PASSWORD", /ADMIN_PASSWORD/),
    expectation("sets signed admin cookie", /adminSessionCookieValue\s*\(/),
  ]),
  "app/api/admin/llm-tests/[runId]/route.ts": route(
    ["DELETE"],
    "admin-only LLM test deletion",
    [adminGuard]
  ),
  "app/api/admin/llm-tests/playground/route.ts": route(
    ["POST"],
    "admin-only LLM playground",
    [adminGuard]
  ),
  "app/api/admin/llm-tests/route.ts": route(
    ["POST"],
    "admin-only LLM test runs",
    [adminGuard]
  ),
  "app/api/admin/prompt-lab/history/route.ts": route(
    ["POST"],
    "admin-only Prompt Lab restore",
    [adminGuard]
  ),
  "app/api/admin/prompt-lab/publish/route.ts": route(
    ["POST"],
    "admin-only Prompt Lab publish",
    [adminGuard]
  ),
  "app/api/admin/prompt-lab/run/route.ts": route(
    ["POST"],
    "admin-only Prompt Lab dry run",
    [adminGuard]
  ),
  "app/api/admin/prompt-lab/shared-prompts/route.ts": route(
    ["POST"],
    "admin-only shared prompt publish/restore",
    [adminGuard]
  ),
  "app/api/admin/prompts/route.ts": route(
    ["PUT"],
    "admin-only legacy prompt config write",
    [adminGuard]
  ),
  "app/api/admin/sources/route.ts": route(
    ["PUT"],
    "admin-only source config write",
    [adminGuard]
  ),
  "app/api/agent-research/playground/jobs/route.ts": route(
    ["POST"],
    "admin-only agent research job spawn",
    [adminGuard]
  ),
  "app/api/auth/login/route.ts": route(["POST"], "hub user session login", [
    expectation("authenticates hub credentials", /authenticateHubUser\s*\(/),
    expectation("creates hub session cookie", /createHubSession\s*\(/),
  ]),
  "app/api/auth/change-password/route.ts": route(
    ["POST"],
    "signed-in hub user password change",
    [
      expectation("requires a signed-in hub user", /getHubUserFromRequest\s*\(/),
      expectation("changes the current user's password", /changeHubUserPassword\s*\(/),
    ]
  ),
  "app/api/auth/logout/route.ts": route(["POST"], "hub user session logout", [
    expectation("destroys current hub session", /destroyHubSession\s*\(/),
    expectation("expires hub session cookie", /maxAge:\s*0/),
  ]),
  "app/api/beauty-skin-body/generate-section/route.ts": route(
    ["POST"],
    "admin/internal skin-body generation",
    [adminOrInternalGuard]
  ),
  "app/api/beauty-skin-body/section-versions/route.ts": route(
    ["POST"],
    "admin/internal skin-body version activation",
    [adminOrInternalGuard]
  ),
  "app/api/beauty-skin-body/update-section/route.ts": route(
    ["POST"],
    "hub-user delegated skin-body section edits",
    [
      delegatedSectionUpdate,
      expectation("shared handler requires hub user", /getHubUserFromRequest\s*\(/, {
        filePath: "lib/section-update-route.ts",
      }),
    ]
  ),
  "app/api/beauty/card-action/route.ts": route(
    ["POST"],
    "hub-user delegated beauty card action",
    [
      delegatedCardAction,
      expectation("shared handler requires hub user", /getHubUserFromRequest\s*\(/, {
        filePath: "lib/card-action-route.ts",
      }),
    ]
  ),
  "app/api/beauty/generate-new-section/route.ts": route(
    ["POST"],
    "admin/internal beauty section creation",
    [adminOrInternalGuard]
  ),
  "app/api/beauty/generate-section/route.ts": route(
    ["POST"],
    "hub-user/internal beauty section generation policy",
    generationUserPolicy
  ),
  "app/api/beauty/generate-themes/route.ts": route(
    ["POST"],
    "hub-user/internal beauty theme generation policy",
    generationUserPolicy
  ),
  "app/api/beauty/section-config/route.ts": route(
    ["POST"],
    "admin/internal delegated beauty section config",
    [
      delegatedSectionConfig,
      expectation(
        "shared handler requires hub admin or internal job",
        /requireHubAdminOrInternalJob\s*\(/,
        { filePath: "lib/section-config-route.ts" }
      ),
    ]
  ),
  "app/api/beauty/section-versions/route.ts": route(
    ["POST"],
    "admin/internal beauty version activation",
    [adminOrInternalGuard]
  ),
  "app/api/beauty/update-section/route.ts": route(
    ["POST"],
    "hub-user delegated beauty section edits",
    [
      delegatedSectionUpdate,
      expectation("shared handler requires hub user", /getHubUserFromRequest\s*\(/, {
        filePath: "lib/section-update-route.ts",
      }),
    ]
  ),
  "app/api/citations/resolve/route.ts": route(
    ["POST"],
    "hub-user read-through citation resolver",
    [hubUserGuard]
  ),
  "app/api/deep-dive/generate-section/route.ts": route(
    ["POST"],
    "admin/internal deep-dive section generation",
    [adminOrInternalGuard]
  ),
  "app/api/deep-dive/generate/route.ts": route(
    ["POST"],
    "admin/internal full deep-dive generation",
    [adminOrInternalGuard]
  ),
  "app/api/deep-dive/remediate-links/route.ts": route(
    ["POST"],
    "admin/internal deep-dive link remediation",
    [adminOrInternalGuard]
  ),
  "app/api/deep-dive/restore/route.ts": route(
    ["POST"],
    "admin/internal deep-dive restore",
    [adminOrInternalGuard]
  ),
  "app/api/deep-dive/update-section/route.ts": route(
    ["POST"],
    "admin/internal deep-dive manual section write",
    [adminOrInternalGuard]
  ),
  "app/api/deep-dive/uploaded-photos/route.ts": route(
    ["POST"],
    "hub-user deep-dive uploaded photo management",
    [hubUserGuard]
  ),
  "app/api/deep-dive/versions/route.ts": route(
    ["POST", "DELETE"],
    "admin/internal deep-dive version activation/deletion",
    [
      {
        ...adminOrInternalGuard,
        minimumMatches: 2,
      },
    ]
  ),
  "app/api/home/card-action/route.ts": route(
    ["POST"],
    "hub-user delegated home card action",
    [
      delegatedCardAction,
      expectation("shared handler requires hub user", /getHubUserFromRequest\s*\(/, {
        filePath: "lib/card-action-route.ts",
      }),
    ]
  ),
  "app/api/home/generate-section/route.ts": route(
    ["POST"],
    "hub-user/internal home section generation policy",
    generationUserPolicy
  ),
  "app/api/home/generate-themes/route.ts": route(
    ["POST"],
    "hub-user/internal home theme generation policy",
    generationUserPolicy
  ),
  "app/api/home/generate/route.ts": route(
    ["POST"],
    "admin/internal full home generation",
    [adminOrInternalGuard]
  ),
  "app/api/home/remediate-section/route.ts": route(
    ["POST"],
    "admin/internal home remediation",
    [adminOrInternalGuard]
  ),
  "app/api/home/section-config/route.ts": route(
    ["POST"],
    "admin/internal delegated home section config",
    [
      delegatedSectionConfig,
      expectation(
        "shared handler requires hub admin or internal job",
        /requireHubAdminOrInternalJob\s*\(/,
        { filePath: "lib/section-config-route.ts" }
      ),
    ]
  ),
  "app/api/home/section-versions/route.ts": route(
    ["POST"],
    "admin/internal home version activation",
    [adminOrInternalGuard]
  ),
  "app/api/home/update-section/route.ts": route(
    ["POST"],
    "hub-user delegated home section edits",
    [
      delegatedSectionUpdate,
      expectation("shared handler requires hub user", /getHubUserFromRequest\s*\(/, {
        filePath: "lib/section-update-route.ts",
      }),
    ]
  ),
  "app/api/hub/users/[userId]/disable/route.ts": route(
    ["POST"],
    "hub-admin user disable",
    [hubUserGuard, hubAdminRoleGuard]
  ),
  "app/api/hub/users/[userId]/reset-password/route.ts": route(
    ["POST"],
    "hub-admin user password reset",
    [hubUserGuard, hubAdminRoleGuard]
  ),
  "app/api/hub/users/[userId]/route.ts": route(
    ["DELETE"],
    "hub-admin disabled user purge",
    [hubUserGuard, hubAdminRoleGuard]
  ),
  "app/api/hub/users/route.ts": route(["POST"], "hub-admin user creation", [
    expectation("uses shared hub-admin guard", /requireHubAdmin\s*\(/),
    hubUserGuard,
    hubAdminRoleGuard,
  ]),
  "app/api/notifications/read-state/route.ts": route(
    ["POST"],
    "signed-in user notification read-state write",
    [hubUserGuard]
  ),
  "app/api/site-auth/route.ts": route(["POST"], "site gate session login", [
    expectation("loads site gate password", /getSiteGatePassword\s*\(/),
    expectation("sets signed site session cookie", /siteSessionCookieValue\s*\(/),
  ]),
  "app/api/uploads/deep-dive-photo/route.ts": route(
    ["POST"],
    "hub-user deep-dive binary upload",
    [hubUserGuard]
  ),
  "app/api/uploads/trend-image/route.ts": route(
    ["POST"],
    "hub-user trend binary upload",
    [hubUserGuard]
  ),
} satisfies Record<string, RouteProtection>;

function route(
  methods: readonly MutatingMethod[],
  protection: string,
  expectations: readonly GuardExpectation[]
): RouteProtection {
  return { methods, protection, expectations };
}

function expectation(
  description: string,
  pattern: RegExp,
  options: { filePath?: string; minimumMatches?: number } = {}
): GuardExpectation {
  return {
    description,
    pattern,
    filePath: options.filePath,
    minimumMatches: options.minimumMatches,
  };
}

function sourceFor(filePath: string): string {
  return readFileSync(path.join(process.cwd(), filePath), "utf8");
}

function routeFilesUnderApi(): string[] {
  const root = path.join(process.cwd(), "app", "api");
  const files: string[] = [];

  function visit(dir: string) {
    for (const entry of readdirSync(dir)) {
      const absolute = path.join(dir, entry);
      const stat = statSync(absolute);
      if (stat.isDirectory()) {
        visit(absolute);
      } else if (entry === "route.ts") {
        files.push(path.relative(process.cwd(), absolute).split(path.sep).join("/"));
      }
    }
  }

  visit(root);
  return files.sort();
}

function exportedMethods(source: string): string[] {
  return [
    ...source.matchAll(
      /export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b/g
    ),
  ].map((match) => match[1]);
}

function exportedMutatingMethods(source: string): MutatingMethod[] {
  const methods = exportedMethods(source).filter((method): method is MutatingMethod =>
    (MUTATING_METHODS as readonly string[]).includes(method)
  );
  return methods.sort(
    (left, right) => MUTATING_METHODS.indexOf(left) - MUTATING_METHODS.indexOf(right)
  );
}

describe("production mutation route auth coverage", () => {
  it("classifies every mutating app/api route handler", () => {
    const discovered = routeFilesUnderApi()
      .filter((filePath) => exportedMutatingMethods(sourceFor(filePath)).length > 0)
      .sort();
    const classified = Object.keys(ROUTE_PROTECTIONS).sort();

    expect(classified).toEqual(discovered);
  });

  it.each(Object.entries(ROUTE_PROTECTIONS))(
    "%s has reviewed protection: %s",
    (filePath, protection) => {
      const routeSource = sourceFor(filePath);
      expect(exportedMutatingMethods(routeSource)).toEqual(protection.methods);

      for (const guard of protection.expectations) {
        const source = guard.filePath ? sourceFor(guard.filePath) : routeSource;
        const matches = countMatches(source, guard.pattern);
        expect(
          matches,
          `${filePath} (${protection.protection}) missing ${guard.description}`
        ).toBeGreaterThanOrEqual(guard.minimumMatches ?? 1);
      }
    }
  );

  it("keeps delegated mutation helpers guarded at their shared choke points", () => {
    const sectionConfig = sourceFor("lib/section-config-route.ts");
    const sectionUpdate = sourceFor("lib/section-update-route.ts");
    const cardAction = sourceFor("lib/card-action-route.ts");

    expect(sectionConfig).toMatch(/requireHubAdminOrInternalJob\s*\(/);
    expect(sectionUpdate).toMatch(/getHubUserFromRequest\s*\(/);
    expect(cardAction).toMatch(/getHubUserFromRequest\s*\(/);
  });
});

function countMatches(source: string, pattern: RegExp): number {
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  return [...source.matchAll(new RegExp(pattern.source, flags))].length;
}
