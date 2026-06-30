import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import {
  buildClaudeAgentSdkEnv,
  resolveClaudeAgentSdkAuthMode,
} from "@/lib/trend-pipeline/providers/claude-agent-sdk-auth";
import { runClaudeViaCli } from "@/lib/trend-pipeline/providers/claude-cli-transport";

export const dynamic = "force-dynamic";

const PROBE_CLIENT_APP = "innate-auth-status/0.1";
const PROBE_PROMPT = "Reply with exactly OK.";

interface AuthProbeResult {
  ok: boolean;
  apiKeySource: string | null;
  subtype: string | null;
  isError: boolean | null;
  totalCostUsd: number | null;
  resultPreview: string | null;
}

async function runAuthProbe(env: NodeJS.ProcessEnv): Promise<AuthProbeResult> {
  const result = await runClaudeViaCli({
    prompt: PROBE_PROMPT,
    env,
    allowedTools: [],
    maxBudgetUsd: 1,
    model: process.env.CLAUDE_AGENT_SDK_SMOKE_MODEL || "claude-sonnet-4-6",
  });

  return {
    ok: result.subtype === "success" && result.is_error !== true,
    apiKeySource: env.ANTHROPIC_API_KEY ? "ANTHROPIC_API_KEY" : null,
    subtype: result.subtype ?? null,
    isError: result.is_error ?? null,
    totalCostUsd: result.total_cost_usd ?? null,
    resultPreview:
      result.subtype === "success" && typeof result.result === "string"
        ? result.result.slice(0, 80)
        : null,
  };
}

export async function GET(request: NextRequest) {
  const authError = requireAdmin(request);
  if (authError) return authError;

  const authMode = resolveClaudeAgentSdkAuthMode();
  const sdkEnv = buildClaudeAgentSdkEnv(PROBE_CLIENT_APP);
  const base = {
    authMode,
    sdkEnvHasAnthropicApiKey: Boolean(sdkEnv.ANTHROPIC_API_KEY),
    processEnvHasAnthropicApiKey: Boolean(process.env.ANTHROPIC_API_KEY),
  };

  if (request.nextUrl.searchParams.get("probe") !== "1") {
    return NextResponse.json(base);
  }

  try {
    const probe = await runAuthProbe(sdkEnv);
    return NextResponse.json({ ...base, probe }, { status: probe.ok ? 200 : 502 });
  } catch (error) {
    return NextResponse.json(
      {
        ...base,
        probe: {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        },
      },
      { status: 502 }
    );
  }
}
