import "server-only";

import type { ZodType } from "zod";
import { buildClaudeAgentSdkEnv } from "@/lib/trend-pipeline/providers/claude-agent-sdk-auth";
import { zodToJsonSchema } from "@/lib/llm-test/schema-converter";
import { runClaudeViaCli } from "@/lib/trend-pipeline/providers/claude-cli-transport";

function extractStructuredJsonFromText(text: string): unknown {
  const trimmed = text.trim();
  const candidates = [
    trimmed.match(/```json\s*([\s\S]*?)\s*```/i)?.[1]?.trim(),
    trimmed,
  ].filter((value): value is string => Boolean(value));

  const arrayStart = trimmed.indexOf("[");
  const arrayEnd = trimmed.lastIndexOf("]");
  if (arrayStart >= 0 && arrayEnd > arrayStart) {
    candidates.push(trimmed.slice(arrayStart, arrayEnd + 1).trim());
  }

  const objectStart = trimmed.indexOf("{");
  const objectEnd = trimmed.lastIndexOf("}");
  if (objectStart >= 0 && objectEnd > objectStart) {
    candidates.push(trimmed.slice(objectStart, objectEnd + 1).trim());
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      continue;
    }
  }

  throw new Error("Claude Agent SDK returned success but no parseable JSON payload");
}

export async function runClaudeAgentSdkStructuredPrompt<T>({
  prompt,
  schema,
  model,
  clientApp,
  allowedTools,
  maxBudgetUsd = 3,
  maxTurns = 16,
}: {
  prompt: string;
  schema: ZodType<T>;
  model: string;
  clientApp: string;
  allowedTools: string[];
  maxBudgetUsd?: number;
  maxTurns?: number;
}): Promise<T> {
  const schemaPrompt = `${prompt}

Return JSON only. The JSON must match this schema:
${JSON.stringify(zodToJsonSchema(schema), null, 2)}

Do not include markdown fences or explanatory text.`;
  const result = await runClaudeViaCli({
    prompt: schemaPrompt,
    model,
    env: buildClaudeAgentSdkEnv(clientApp),
    allowedTools,
    maxBudgetUsd,
  });
  void maxTurns;
  const resultRecord = result as { errors?: string[]; result?: string };

  if (result.is_error) {
    throw new Error(
      `Claude Agent SDK did not return structured success output (${
        Array.isArray(resultRecord.errors) && resultRecord.errors.length > 0
          ? resultRecord.errors.join("; ")
          : "unknown error"
      })`
    );
  }

  const resultText =
    typeof resultRecord.result === "string" ? resultRecord.result : null;
  const payload = resultText ? extractStructuredJsonFromText(resultText) : null;
  if (payload === null) {
    throw new Error("Claude Agent SDK returned success without structured output or JSON result text");
  }

  return schema.parse(payload);
}
