// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const runClaudeViaCliMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/trend-pipeline/providers/claude-cli-transport", () => ({
  runClaudeViaCli: runClaudeViaCliMock,
}));

import { GET } from "./route";
import { adminSessionCookieValue } from "@/lib/admin-auth";

const ADMIN_PASSWORD = "test-admin-password";

function get(options: { probe?: boolean; authed?: boolean } = {}) {
  const url = new URL("http://example.com/api/admin/claude-auth-status");
  if (options.probe) url.searchParams.set("probe", "1");
  const headers: Record<string, string> = {};
  if (options.authed !== false) {
    headers.cookie = `innate-admin-session=${adminSessionCookieValue()}`;
  }
  return GET(new NextRequest(url, { headers }));
}

const ORIGINAL_ENV = {
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  CLAUDE_AGENT_SDK_AUTH_MODE: process.env.CLAUDE_AGENT_SDK_AUTH_MODE,
};

beforeEach(() => {
  runClaudeViaCliMock.mockReset();
  process.env.ADMIN_PASSWORD = ADMIN_PASSWORD;
  process.env.ANTHROPIC_API_KEY = "test-anthropic-key";
});

afterEach(() => {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

describe("GET /api/admin/claude-auth-status", () => {
  it("rejects unauthenticated requests", async () => {
    const response = await get({ authed: false });
    expect(response.status).toBe(401);
    expect(runClaudeViaCliMock).not.toHaveBeenCalled();
  });

  it("reports api_key mode without making an SDK call", async () => {
    process.env.CLAUDE_AGENT_SDK_AUTH_MODE = "api_key";
    const response = await get();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.authMode).toBe("api_key");
    expect(body.sdkEnvHasAnthropicApiKey).toBe(true);
    expect(body.processEnvHasAnthropicApiKey).toBe(true);
    expect(body.probe).toBeUndefined();
    expect(runClaudeViaCliMock).not.toHaveBeenCalled();
  });

  it("reports oauth_only mode with the API key stripped from the SDK env", async () => {
    process.env.CLAUDE_AGENT_SDK_AUTH_MODE = "oauth_only";
    const response = await get();
    const body = await response.json();
    expect(body.authMode).toBe("oauth_only");
    expect(body.sdkEnvHasAnthropicApiKey).toBe(false);
    expect(body.processEnvHasAnthropicApiKey).toBe(true);
  });

  it("runs a live probe and reports the SDK apiKeySource", async () => {
    process.env.CLAUDE_AGENT_SDK_AUTH_MODE = "api_key";
    runClaudeViaCliMock.mockResolvedValue({
      type: "result",
      subtype: "success",
      is_error: false,
      total_cost_usd: 0.001,
      result: "OK",
    });

    const response = await get({ probe: true });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.probe.ok).toBe(true);
    expect(body.probe.apiKeySource).toBe("ANTHROPIC_API_KEY");
    expect(body.probe.resultPreview).toBe("OK");
    expect(runClaudeViaCliMock).toHaveBeenCalledTimes(1);
    const sdkEnv = runClaudeViaCliMock.mock.calls[0][0].env;
    expect(sdkEnv.ANTHROPIC_API_KEY).toBe("test-anthropic-key");
  });

  it("strips the API key from the probe env in oauth_only mode", async () => {
    process.env.CLAUDE_AGENT_SDK_AUTH_MODE = "oauth_only";
    runClaudeViaCliMock.mockResolvedValue({
      type: "result",
      subtype: "success",
      is_error: false,
      total_cost_usd: 0,
      result: "OK",
    });

    const response = await get({ probe: true });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.probe.ok).toBe(true);
    const sdkEnv = runClaudeViaCliMock.mock.calls[0][0].env;
    expect(sdkEnv.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it("returns 502 when the probe errors", async () => {
    process.env.CLAUDE_AGENT_SDK_AUTH_MODE = "api_key";
    runClaudeViaCliMock.mockResolvedValue({
      type: "result",
      subtype: "error_during_execution",
      is_error: true,
    });

    const response = await get({ probe: true });
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.probe.ok).toBe(false);
  });
});
