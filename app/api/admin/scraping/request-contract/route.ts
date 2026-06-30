import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { requireAdmin } from "@/lib/admin-auth";

export async function GET(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  try {
    const root = process.cwd();
    const [profilesRaw, targetsRaw, sampleRequestRaw] = await Promise.all([
      fs.readFile(path.join(root, "data-collection", "config", "run-profiles.json"), "utf8"),
      fs.readFile(path.join(root, "data-collection", "config", "source-targets.json"), "utf8"),
      fs.readFile(
        path.join(root, "data-collection", "config", "sample-scrape-request-1w-fast.json"),
        "utf8"
      ),
    ]);
    const profiles = JSON.parse(profilesRaw) as { profiles?: unknown[] };
    const targets = JSON.parse(targetsRaw) as { sources?: unknown[] };
    const sampleRequest = JSON.parse(sampleRequestRaw);

    return NextResponse.json({
      contract_version: 1,
      request_schema_summary: {
        required_fields: ["sources", "profile or {mode + window}"],
        optional_fields: [
          "request_id",
          "label",
          "until_date",
          "target_scope",
          "target_ids",
          "verify",
          "probe_before_collect",
          "allow_undated",
          "dedupe_existing",
          "playwright_fallback",
          "max_articles",
        ],
      },
      run_profiles: profiles.profiles || [],
      configured_sources: Array.isArray(targets.sources) ? targets.sources.length : 0,
      sample_request: sampleRequest,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
