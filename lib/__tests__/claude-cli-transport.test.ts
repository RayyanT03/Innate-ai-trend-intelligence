import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";

const mockSpawn = vi.hoisted(() => vi.fn());

vi.mock("node:child_process", () => ({
  default: { spawn: mockSpawn },
  spawn: mockSpawn,
}));

import {
  buildClaudeCliEnv,
  runClaudeViaCli,
} from "@/lib/trend-pipeline/providers/claude-cli-transport";
import { __resetGenerationConcurrencyForTests } from "@/lib/generation-concurrency";

const originalApiKey = process.env.ANTHROPIC_API_KEY;
const originalMemory = process.env.CLAUDE_CLI_MAX_OLD_SPACE_MB;

afterEach(() => {
  vi.clearAllMocks();
  __resetGenerationConcurrencyForTests();
  if (originalApiKey === undefined) {
    delete process.env.ANTHROPIC_API_KEY;
  } else {
    process.env.ANTHROPIC_API_KEY = originalApiKey;
  }
  if (originalMemory === undefined) {
    delete process.env.CLAUDE_CLI_MAX_OLD_SPACE_MB;
  } else {
    process.env.CLAUDE_CLI_MAX_OLD_SPACE_MB = originalMemory;
  }
});

function mockSuccessfulSpawn(): void {
  mockSpawn.mockImplementation(() => {
    const child = new EventEmitter() as EventEmitter & {
      stdout: EventEmitter;
      stderr: EventEmitter;
      stdin: { write: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> };
    };
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdin = { write: vi.fn(), end: vi.fn() };
    process.nextTick(() => {
      child.stdout.emit(
        "data",
        JSON.stringify({
          type: "result",
          subtype: "success",
          is_error: false,
          result: "{\"ok\":true}",
          total_cost_usd: 0.01,
        })
      );
      child.emit("close", 0);
    });
    return child;
  });
}

describe("claude CLI transport", () => {
  it("adds API-key auth and CLI memory caps to the subprocess env", () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    process.env.CLAUDE_CLI_MAX_OLD_SPACE_MB = "1536";

    expect(
      buildClaudeCliEnv({
        NODE_ENV: "test",
        NODE_OPTIONS: "--conditions=react-server",
      })
    ).toMatchObject({
      ANTHROPIC_API_KEY: "test-key",
      CLAUDE_AGENT_SDK_AUTH_MODE: "api_key",
      CLAUDE_CODE_SIMPLE: "1",
      NODE_OPTIONS: "--conditions=react-server --max-old-space-size=1536",
    });
  });

  it("spawns the bundled CLI with prompt stdin and allowed tools", async () => {
    process.env.ANTHROPIC_API_KEY = "test-key";
    mockSuccessfulSpawn();

    await expect(
      runClaudeViaCli({
        prompt: "Return JSON",
        model: "claude-sonnet-4-6",
        env: { NODE_ENV: "test", PATH: "/usr/bin" },
        allowedTools: ["WebFetch"],
        maxBudgetUsd: 1,
      })
    ).resolves.toMatchObject({ subtype: "success", is_error: false });

    const [command, args, options] = mockSpawn.mock.calls[0];
    expect(command).toBe(process.execPath);
    expect(args).toEqual(
      expect.arrayContaining([
        expect.stringContaining("node_modules/@anthropic-ai/claude-agent-sdk/cli.js"),
        "--print",
        "--model",
        "claude-sonnet-4-6",
        "--allowed-tools",
        "WebFetch",
      ])
    );
    expect(options.env.ANTHROPIC_API_KEY).toBe("test-key");
    const child = mockSpawn.mock.results[0].value;
    expect(child.stdin.write).toHaveBeenCalledWith("Return JSON");
    expect(child.stdin.end).toHaveBeenCalled();
  });
});
