import { NextResponse } from "next/server";

import { getHubUserFromRequest } from "@/lib/hub-state/auth";
import { isInternalJobRequest } from "@/lib/internal-job-auth";

export function requireHubAdminOrInternalJob(
  request: Request,
  env: Record<string, string | undefined> = process.env
): NextResponse | null {
  if (isInternalJobRequest(request, env)) {
    return null;
  }

  const user = getHubUserFromRequest(request);
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 }
    );
  }

  if (user.role !== "admin") {
    return NextResponse.json(
      { error: "Admin access required" },
      { status: 403 }
    );
  }

  return null;
}

export function requireHubUserOrInternalJob(
  request: Request,
  env: Record<string, string | undefined> = process.env
): NextResponse | null {
  if (isInternalJobRequest(request, env)) {
    return null;
  }

  const user = getHubUserFromRequest(request);
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 }
    );
  }

  return null;
}

export interface HubGenerationAccessPayload {
  sectionId?: unknown;
  mode?: unknown;
  background?: unknown;
  refreshTrigger?: unknown;
  dryRun?: unknown;
  debug?: unknown;
  verifySources?: unknown;
  customInstructions?: unknown;
  promptOverride?: unknown;
  previewPromptOverride?: unknown;
  sourceGroups?: unknown;
  persistSectionConfig?: unknown;
  model?: unknown;
  modelOverride?: unknown;
  apiMode?: unknown;
  reasoningEffort?: unknown;
  executionProvider?: unknown;
  engine?: unknown;
  promptVariant?: unknown;
}

function hasNonEmptyString(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function hasRestrictedMemberGenerationOverride(
  payload: HubGenerationAccessPayload
): boolean {
  if (
    payload.dryRun === true ||
    payload.debug === true ||
    payload.verifySources === true
  ) {
    return true;
  }

  if (
    hasNonEmptyString(payload.customInstructions) ||
    hasNonEmptyString(payload.promptOverride) ||
    hasNonEmptyString(payload.previewPromptOverride) ||
    hasNonEmptyString(payload.model) ||
    hasNonEmptyString(payload.modelOverride) ||
    hasNonEmptyString(payload.apiMode) ||
    hasNonEmptyString(payload.reasoningEffort) ||
    hasNonEmptyString(payload.executionProvider) ||
    hasNonEmptyString(payload.engine) ||
    hasNonEmptyString(payload.promptVariant)
  ) {
    return true;
  }

  if (Array.isArray(payload.sourceGroups) && payload.sourceGroups.length > 0) {
    return true;
  }

  return (
    payload.persistSectionConfig !== undefined &&
    payload.persistSectionConfig !== true
  );
}

export function requireHubGenerationAccess(
  request: Request,
  payload: HubGenerationAccessPayload,
  env: Record<string, string | undefined> = process.env
): NextResponse | null {
  if (isInternalJobRequest(request, env)) {
    return null;
  }

  const user = getHubUserFromRequest(request);
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401 }
    );
  }

  if (user.role === "admin") {
    return null;
  }

  if (
    payload.mode === "incremental" &&
    payload.background === true &&
    payload.refreshTrigger === "manual" &&
    !hasRestrictedMemberGenerationOverride(payload)
  ) {
    return null;
  }

  return NextResponse.json(
    {
      error:
        "Members can only run incremental manual background refreshes. Full regeneration and prompt/model overrides require an admin.",
    },
    { status: 403 }
  );
}
