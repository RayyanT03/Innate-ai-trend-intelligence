import "server-only";

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";
import { runWithGenerationSlot } from "@/lib/generation-concurrency";

export interface ClaudeCliTransportOptions {
  prompt: string;
  model: string;
  env: NodeJS.ProcessEnv;
  allowedTools: string[];
  maxBudgetUsd: number;
}

export function resolveAnthropicApiKey(): string | undefined {
  const fromEnv = process.env.ANTHROPIC_API_KEY?.trim();
  if (fromEnv) return fromEnv;

  try {
    const raw = readFileSync(path.join(process.cwd(), ".env.local"), "utf8");
    const match = raw.match(/^[ \t]*ANTHROPIC_API_KEY[ \t]*=[ \t]*(.+)$/m);
    if (match) {
      return match[1].trim().replace(/^['"]|['"]$/g, "");
    }
  } catch {
    // Fall through to undefined; the CLI will surface the auth failure.
  }

  return undefined;
}

export function buildClaudeCliEnv(baseEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const apiKey = resolveAnthropicApiKey();
  const existingNodeOptions = baseEnv.NODE_OPTIONS?.trim();
  const maxOldSpaceMb = process.env.CLAUDE_CLI_MAX_OLD_SPACE_MB?.trim() || "1024";
  const memoryFlag = `--max-old-space-size=${maxOldSpaceMb}`;
  const nextNodeOptions = existingNodeOptions?.includes("--max-old-space-size=")
    ? existingNodeOptions
    : [existingNodeOptions, memoryFlag].filter(Boolean).join(" ");

  return {
    ...baseEnv,
    ...(apiKey ? { ANTHROPIC_API_KEY: apiKey } : {}),
    CLAUDE_AGENT_SDK_AUTH_MODE: "api_key",
    CLAUDE_CODE_SIMPLE: "1",
    HOME: baseEnv.HOME || process.env.HOME || "/root",
    PATH: baseEnv.PATH || process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
    NODE_OPTIONS: nextNodeOptions,
  };
}

async function spawnClaudeCli(
  args: ClaudeCliTransportOptions
): Promise<SDKResultMessage> {
  const cliEnv = buildClaudeCliEnv(args.env);
  const cliPath = path.join(
    process.cwd(),
    "node_modules",
    "@anthropic-ai",
    "claude-agent-sdk",
    "cli.js"
  );
  const cliArgs = [
    cliPath,
    "--print",
    "--model",
    args.model,
    "--output-format",
    "json",
    "--permission-mode",
    "dontAsk",
  ];
  if (args.allowedTools.length > 0) {
    cliArgs.push("--allowed-tools", args.allowedTools.join(","));
  }

  return new Promise<SDKResultMessage>((resolve, reject) => {
    const child = spawn(process.execPath, cliArgs, {
      cwd: process.cwd(),
      env: cliEnv,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      const trimmed = stdout.trim();
      if (code !== 0 || !trimmed) {
        console.error(
          "[agent-cli] cli.js failed:",
          JSON.stringify({
            exitCode: code,
            cliEnvHasApiKey: Boolean(cliEnv.ANTHROPIC_API_KEY),
            stderr: stderr.slice(0, 400),
            stdoutHead: trimmed.slice(0, 200),
          })
        );
      }
      if (!trimmed) {
        reject(
          new Error(
            `claude CLI exited (code ${code}) with no output: ${stderr.slice(0, 500)}`
          )
        );
        return;
      }
      try {
        resolve(JSON.parse(trimmed) as SDKResultMessage);
      } catch {
        reject(
          new Error(
            `claude CLI returned unparseable output (code ${code}): ${trimmed.slice(0, 500)}`
          )
        );
      }
    });
    child.stdin.write(args.prompt);
    child.stdin.end();
  });
}

export function runClaudeViaCli(
  args: ClaudeCliTransportOptions
): Promise<SDKResultMessage> {
  return runWithGenerationSlot(`claude-cli:${args.model}`, () =>
    spawnClaudeCli(args)
  );
}
