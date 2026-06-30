import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin-auth";
import { readPlaygroundArtifactText, readPlaygroundJob } from "@/lib/agent-research/playground-store";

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
  if (!job?.finalTextArtifactId) {
    return new NextResponse("Not found", { status: 404 });
  }
  const artifact = await readPlaygroundArtifactText({
    jobId,
    artifactId: job.finalTextArtifactId,
  });
  if (!artifact) {
    return new NextResponse("Not found", { status: 404 });
  }
  return new NextResponse(artifact.content, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
    },
  });
}
