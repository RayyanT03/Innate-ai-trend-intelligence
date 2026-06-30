import { describe, expect, it } from "vitest";
import {
  buildClaudeAgentSdkEnv,
} from "@/lib/trend-pipeline/providers/claude-agent-sdk-auth";

describe("Claude Agent SDK auth env", () => {
  it("removes the Anthropic API key in oauth_only mode", () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    const env = buildClaudeAgentSdkEnv("innate-test/0.1", "oauth_only");
    expect(env.CLAUDE_AGENT_SDK_CLIENT_APP).toBe("innate-test/0.1");
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it("keeps the Anthropic API key in api_key mode", () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    const env = buildClaudeAgentSdkEnv("innate-test/0.1", "api_key");
    expect(env.CLAUDE_AGENT_SDK_CLIENT_APP).toBe("innate-test/0.1");
    expect(env.ANTHROPIC_API_KEY).toBe("test-key");
  });
});
