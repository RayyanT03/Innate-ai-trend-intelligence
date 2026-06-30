/**
 * Schema Validator Evaluator
 *
 * Runs Zod safeParse against LLM-generated data and returns
 * pass/fail with detailed error tracking.
 */

import { z } from "zod";
import type { SchemaMetrics } from "../types";

export function evaluateSchema(data: unknown, schema: z.ZodType): SchemaMetrics {
  const result = schema.safeParse(data);

  if (result.success) {
    return { pass: true, issueCount: 0, issues: [] };
  }

  const issues = result.error.issues.map(
    (i) => `${i.path.join(".")}: ${i.message}`
  );

  return { pass: false, issueCount: issues.length, issues };
}
