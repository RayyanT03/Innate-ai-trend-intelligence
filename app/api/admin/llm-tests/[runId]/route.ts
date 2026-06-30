import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { loadRun, deleteRun } from "@/lib/llm-test/results-store";

/**
 * GET /api/admin/llm-tests/[runId] — Get a single run's details
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ runId: string }> },
) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  const { runId } = await params;
  const run = await loadRun(runId);

  if (!run) {
    return NextResponse.json(
      { error: `Run not found: ${runId}` },
      { status: 404 },
    );
  }

  return NextResponse.json(run);
}

/**
 * DELETE /api/admin/llm-tests/[runId] — Delete a test run
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ runId: string }> },
) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  const { runId } = await params;
  const deleted = await deleteRun(runId);

  if (!deleted) {
    return NextResponse.json(
      { error: `Run not found: ${runId}` },
      { status: 404 },
    );
  }

  return NextResponse.json({ success: true });
}
