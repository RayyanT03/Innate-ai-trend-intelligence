import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin-auth";
import { readPlaygroundArtifactText } from "@/lib/agent-research/playground-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ jobId: string; artifactId: string }> }
) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  const { jobId, artifactId } = await context.params;
  const artifact = await readPlaygroundArtifactText({ jobId, artifactId });
  if (!artifact) {
    return new NextResponse("Not found", { status: 404 });
  }
  return new NextResponse(artifact.content, {
    headers: {
      "content-type": artifact.artifact.contentType,
    },
  });
}
