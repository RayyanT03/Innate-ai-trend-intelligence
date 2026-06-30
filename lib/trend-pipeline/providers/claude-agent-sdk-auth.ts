import "server-only";

export type ClaudeAgentSdkAuthMode = "api_key" | "oauth_only";

export function resolveClaudeAgentSdkAuthMode(): ClaudeAgentSdkAuthMode {
  return process.env.CLAUDE_AGENT_SDK_AUTH_MODE === "oauth_only"
    ? "oauth_only"
    : "api_key";
}

export function buildClaudeAgentSdkEnv(
  clientApp: string,
  authMode: ClaudeAgentSdkAuthMode = resolveClaudeAgentSdkAuthMode()
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CLAUDE_AGENT_SDK_CLIENT_APP: clientApp,
  };

  if (authMode === "oauth_only") {
    delete env.ANTHROPIC_API_KEY;
    return env;
  }

  // api_key mode: the bundled Claude Code CLI normally only accepts
  // ANTHROPIC_API_KEY when the key's trailing-20-char fingerprint is approved
  // in its on-disk config — which the SDK's isolated session never reads, so it
  // reports "Not logged in" even with a valid key in the env. Setting
  // CLAUDE_CODE_SIMPLE flips the CLI into the branch that uses
  // process.env.ANTHROPIC_API_KEY directly (x-api-key), bypassing the approval
  // gate. (Verified against the SDK's cli.js: zY() → direct key use.)
  if (env.ANTHROPIC_API_KEY && !env.CLAUDE_CODE_SIMPLE) {
    env.CLAUDE_CODE_SIMPLE = "1";
  }

  return env;
}
