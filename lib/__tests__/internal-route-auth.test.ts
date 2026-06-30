import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { closeHubStateDb } from "@/lib/hub-state/db";
import {
  createHubSession,
  createHubUser,
  HUB_SESSION_COOKIE,
} from "@/lib/hub-state/auth";
import {
  getConfiguredInternalJobToken,
  getInternalJobAuthHeaders,
  INTERNAL_JOB_TOKEN_HEADER,
  isInternalJobRequest,
} from "@/lib/internal-job-auth";
import {
  requireHubGenerationAccess,
  requireHubAdminOrInternalJob,
  requireHubUserOrInternalJob,
} from "@/lib/internal-route-auth";

let tempDir = "";

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), "internal-route-auth-"));
  process.env.HUB_STATE_DB_PATH = path.join(tempDir, "hub-state.sqlite");
});

afterEach(async () => {
  closeHubStateDb();
  delete process.env.HUB_STATE_DB_PATH;
  await rm(tempDir, { recursive: true, force: true });
});

function request(headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/home/generate-section", {
    method: "POST",
    headers,
  });
}

describe("internal route auth", () => {
  it("accepts a matching internal job token without a hub session", () => {
    const env = { INTERNAL_JOB_TOKEN: "job-secret" };
    const req = request({ [INTERNAL_JOB_TOKEN_HEADER]: "job-secret" });

    expect(getConfiguredInternalJobToken(env)).toBe("job-secret");
    expect(getInternalJobAuthHeaders(env)).toEqual({
      [INTERNAL_JOB_TOKEN_HEADER]: "job-secret",
    });
    expect(isInternalJobRequest(req, env)).toBe(true);
    expect(requireHubAdminOrInternalJob(req, env)).toBeNull();
  });

  it("rejects missing, mismatched, or unconfigured internal job tokens", () => {
    expect(
      isInternalJobRequest(
        request({ [INTERNAL_JOB_TOKEN_HEADER]: "wrong" }),
        { INTERNAL_JOB_TOKEN: "job-secret" }
      )
    ).toBe(false);
    expect(
      isInternalJobRequest(
        request({ [INTERNAL_JOB_TOKEN_HEADER]: "job-secret" }),
        {}
      )
    ).toBe(false);
    expect(requireHubAdminOrInternalJob(request(), {})?.status).toBe(401);
  });

  it("accepts hub admins and rejects signed-in non-admin members", async () => {
    const admin = await createHubUser({
      email: "admin@example.com",
      password: "secret",
      role: "admin",
    });
    const member = await createHubUser({
      email: "member@example.com",
      password: "secret",
      role: "member",
    });

    const adminSession = createHubSession(admin.id);
    const memberSession = createHubSession(member.id);

    expect(
      requireHubAdminOrInternalJob(
        request({
          cookie: `${HUB_SESSION_COOKIE}=${encodeURIComponent(
            adminSession.token
          )}`,
        }),
        {}
      )
    ).toBeNull();

    expect(
      requireHubAdminOrInternalJob(
        request({
          cookie: `${HUB_SESSION_COOKIE}=${encodeURIComponent(
            memberSession.token
          )}`,
        }),
        {}
      )?.status
    ).toBe(403);
  });

  it("allows any signed-in hub user or internal job through pre-parse auth", async () => {
    const member = await createHubUser({
      email: "member@example.com",
      password: "secret",
      role: "member",
    });
    const memberSession = createHubSession(member.id);

    expect(requireHubUserOrInternalJob(request(), {})?.status).toBe(401);
    expect(
      requireHubUserOrInternalJob(
        request({
          cookie: `${HUB_SESSION_COOKIE}=${encodeURIComponent(
            memberSession.token
          )}`,
        }),
        {}
      )
    ).toBeNull();
    expect(
      requireHubUserOrInternalJob(
        request({ [INTERNAL_JOB_TOKEN_HEADER]: "job-secret" }),
        { INTERNAL_JOB_TOKEN: "job-secret" }
      )
    ).toBeNull();
  });

  it("allows members to run only manual incremental background refreshes", async () => {
    const member = await createHubUser({
      email: "member@example.com",
      password: "secret",
      role: "member",
    });
    const memberSession = createHubSession(member.id);
    const memberRequest = request({
      cookie: `${HUB_SESSION_COOKIE}=${encodeURIComponent(
        memberSession.token
      )}`,
    });

    expect(
      requireHubGenerationAccess(memberRequest, {
        sectionId: "colour-aesthetics",
        mode: "incremental",
        background: true,
        refreshTrigger: "manual",
        persistSectionConfig: true,
      })
    ).toBeNull();

    expect(
      requireHubGenerationAccess(memberRequest, {
        sectionId: "colour-aesthetics",
        mode: "full",
        background: true,
        refreshTrigger: "manual",
      })?.status
    ).toBe(403);

    expect(
      requireHubGenerationAccess(memberRequest, {
        sectionId: "colour-aesthetics",
        mode: "incremental",
        background: true,
        refreshTrigger: "manual",
        promptOverride: "change the prompt",
      })?.status
    ).toBe(403);

    expect(
      requireHubGenerationAccess(memberRequest, {
        sectionId: "colour-aesthetics",
        mode: "incremental",
        background: true,
        refreshTrigger: "manual",
        modelOverride: "expensive-model",
      })?.status
    ).toBe(403);

    expect(
      requireHubGenerationAccess(memberRequest, {
        sectionId: "colour-aesthetics",
        mode: "incremental",
        background: false,
        refreshTrigger: "manual",
      })?.status
    ).toBe(403);
  });

  it("keeps full generation available to hub admins and internal jobs", async () => {
    const admin = await createHubUser({
      email: "admin@example.com",
      password: "secret",
      role: "admin",
    });
    const adminSession = createHubSession(admin.id);
    const fullRefreshPayload = {
      sectionId: "colour-aesthetics",
      mode: "full",
      background: true,
      refreshTrigger: "manual",
      promptOverride: "admin prompt override",
    };

    expect(
      requireHubGenerationAccess(
        request({
          cookie: `${HUB_SESSION_COOKIE}=${encodeURIComponent(
            adminSession.token
          )}`,
        }),
        fullRefreshPayload,
        {}
      )
    ).toBeNull();

    expect(
      requireHubGenerationAccess(
        request({ [INTERNAL_JOB_TOKEN_HEADER]: "job-secret" }),
        fullRefreshPayload,
        { INTERNAL_JOB_TOKEN: "job-secret" }
      )
    ).toBeNull();
  });
});
