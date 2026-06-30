import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROUTE_ROOTS = [
  "app/api/admin",
  "app/api/agent-research",
  "app/agent-research",
] as const;

const EXEMPT_ROUTES = new Set(["app/api/admin/auth/route.ts"]);

function routeFiles(root: string): string[] {
  const absoluteRoot = path.join(process.cwd(), root);
  if (!existsSync(absoluteRoot)) return [];

  return readdirSync(absoluteRoot).flatMap((entry) => {
    const absolutePath = path.join(absoluteRoot, entry);
    const relativePath = path
      .relative(process.cwd(), absolutePath)
      .split(path.sep)
      .join("/");

    if (statSync(absolutePath).isDirectory()) {
      return routeFiles(relativePath);
    }

    return entry === "route.ts" ? [relativePath] : [];
  });
}

const internalRouteFiles = ROUTE_ROOTS.flatMap((root) => routeFiles(root))
  .filter((filePath) => !EXEMPT_ROUTES.has(filePath))
  .sort();

describe("internal route auth coverage", () => {
  it.each(internalRouteFiles)("%s requires admin route auth", (filePath) => {
    const source = readFileSync(path.join(process.cwd(), filePath), "utf8");
    expect(source).toMatch(/requireAdmin\s*\(/);
  });

  it("protects the agent research page tree before rendering", () => {
    const source = readFileSync(
      path.join(process.cwd(), "app/agent-research/layout.tsx"),
      "utf8"
    );

    expect(source).toMatch(/requireAdminPage\s*\(/);
  });
});
