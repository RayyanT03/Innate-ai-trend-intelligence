import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin-auth";
import {
  readPlaygroundArtifactText,
  readPlaygroundJob,
} from "@/lib/agent-research/playground-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  const { jobId } = await context.params;
  const job = await readPlaygroundJob(jobId);
  if (!job) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  const finalTextArtifact = job.finalTextArtifactId
    ? await readPlaygroundArtifactText({
        jobId: job.id,
        artifactId: job.finalTextArtifactId,
      })
    : null;
  const finalJsonArtifact = job.finalJsonArtifactId
    ? await readPlaygroundArtifactText({
        jobId: job.id,
        artifactId: job.finalJsonArtifactId,
      })
    : null;
  return NextResponse.json({
    job,
    finalTextUrl: job.finalTextArtifactId
      ? `/agent-research/playground/runs/${job.id}/raw.txt`
      : null,
    finalJsonUrl: job.finalJsonArtifactId
      ? `/agent-research/playground/runs/${job.id}/output.json`
      : null,
    artifactLinks: job.artifacts.map((artifact) => ({
      ...artifact,
      href: `/agent-research/playground/runs/${job.id}/artifacts/${artifact.id}`,
    })),
    finalTextPreview: finalTextArtifact?.content ?? null,
    finalJsonPreview: finalJsonArtifact?.content ?? null,
  });
}
