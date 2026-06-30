/**
 * Array Compliance Evaluator
 *
 * Walks a Zod schema to discover z.array() fields with length constraints
 * (.length(), .min(), .max()), then checks the actual data at each path
 * against those constraints.
 */

import type { z } from "zod";
import type { ArrayComplianceMetrics } from "../types";

// ---------------------------------------------------------------------------
// Internal types for collected constraints
// ---------------------------------------------------------------------------

interface ArrayConstraint {
  path: string;
  minLength?: number;
  maxLength?: number;
  exactLength?: number;
}

interface ZodInternalDef {
  type?: string;
  checks?: Array<{ _zod?: { def?: Record<string, unknown> }; def?: Record<string, unknown> }>;
  element?: z.ZodType;
  shape?: Record<string, z.ZodType>;
  innerType?: z.ZodType;
  type_?: { schema?: z.ZodType };
  schema?: z.ZodType;
}

type ZodWithInternals = z.ZodType & {
  _zod?: { def?: ZodInternalDef };
};

// ---------------------------------------------------------------------------
// Schema introspection (Zod v4)
// ---------------------------------------------------------------------------

/**
 * Recursively walk a Zod schema and collect array length constraints.
 * Uses `schema._zod.def` for Zod v4 introspection.
 */
function collectArrayConstraints(
  schema: z.ZodType,
  currentPath: string,
): ArrayConstraint[] {
  const def = (schema as ZodWithInternals)._zod?.def;
  if (!def) return [];

  const constraints: ArrayConstraint[] = [];

  switch (def.type) {
    case "array": {
      const constraint: ArrayConstraint = { path: currentPath };

      // Zod v4: array length constraints are in checks[]._zod.def
      // { check: "length_equals", length: N }
      // { check: "min_length", minimum: N }
      // { check: "max_length", maximum: N }
      if (def.checks && Array.isArray(def.checks)) {
        for (const check of def.checks) {
          const checkDef = check._zod?.def ?? check.def;
          if (!checkDef) continue;
          const exactLength =
            typeof checkDef.length === "number" ? checkDef.length : undefined;
          const minimum =
            typeof checkDef.minimum === "number" ? checkDef.minimum : undefined;
          const maximum =
            typeof checkDef.maximum === "number" ? checkDef.maximum : undefined;

          if (checkDef.check === "length_equals" && exactLength != null) {
            constraint.minLength = exactLength;
            constraint.maxLength = exactLength;
            constraint.exactLength = exactLength;
          } else if (checkDef.check === "min_length" && minimum != null) {
            constraint.minLength = minimum;
          } else if (checkDef.check === "max_length" && maximum != null) {
            constraint.maxLength = maximum;
          }
        }
      }

      // Only track arrays that have at least one length constraint
      if (
        constraint.minLength != null ||
        constraint.maxLength != null
      ) {
        constraints.push(constraint);
      }

      // Recurse into the array's element schema with a wildcard index
      if (def.element) {
        constraints.push(
          ...collectArrayConstraints(def.element, `${currentPath}[]`),
        );
      }
      break;
    }

    case "object": {
      const shape = def.shape;
      if (shape && typeof shape === "object") {
        for (const [key, childSchema] of Object.entries(shape)) {
          const childPath = currentPath ? `${currentPath}.${key}` : key;
          constraints.push(
            ...collectArrayConstraints(childSchema as z.ZodType, childPath),
          );
        }
      }
      break;
    }

    case "optional":
    case "nullable":
    case "default":
    case "catch":
    case "readonly": {
      // Wrapper types: unwrap and recurse into the inner schema
      const inner = def.innerType ?? def.type_?.schema ?? def.schema;
      if (inner) {
        constraints.push(...collectArrayConstraints(inner, currentPath));
      }
      break;
    }

    default:
      break;
  }

  return constraints;
}

// ---------------------------------------------------------------------------
// Data extraction helpers
// ---------------------------------------------------------------------------

/**
 * Retrieve all values in `data` at a given dot-separated path.
 * The path may contain `[]` segments to indicate array traversal,
 * in which case every element is visited.
 */
function getValuesAtPath(data: unknown, path: string): unknown[] {
  if (!path) return [data];

  const segments = path.split(".");
  let current: unknown[] = [data];

  for (const seg of segments) {
    if (seg === "[]") {
      // Expand each current value that is an array into its elements
      const next: unknown[] = [];
      for (const val of current) {
        if (Array.isArray(val)) {
          next.push(...val);
        }
      }
      current = next;
    } else {
      const next: unknown[] = [];
      for (const val of current) {
        if (val != null && typeof val === "object" && seg in (val as Record<string, unknown>)) {
          next.push((val as Record<string, unknown>)[seg]);
        }
      }
      current = next;
    }
  }

  return current;
}

// ---------------------------------------------------------------------------
// Public evaluator
// ---------------------------------------------------------------------------

export function evaluateArrayCompliance(
  data: unknown,
  schema: z.ZodType,
): ArrayComplianceMetrics {
  const constraints = collectArrayConstraints(schema, "");
  const violations: ArrayComplianceMetrics["violations"] = [];
  let totalArrays = 0;
  let compliantArrays = 0;

  for (const constraint of constraints) {
    // Strip leading [] segments to get the data path
    const dataPath = constraint.path.replace(/\[\]\.?/g, "");
    const values = getValuesAtPath(data, dataPath);

    for (const value of values) {
      if (!Array.isArray(value)) continue;

      totalArrays++;
      const actual = value.length;
      let compliant = true;

      if (constraint.exactLength != null && actual !== constraint.exactLength) {
        compliant = false;
        violations.push({
          path: constraint.path || "(root)",
          expected: constraint.exactLength,
          actual,
        });
      } else if (constraint.exactLength == null) {
        if (constraint.minLength != null && actual < constraint.minLength) {
          compliant = false;
          violations.push({
            path: constraint.path || "(root)",
            expected: constraint.minLength,
            actual,
          });
        }
        if (constraint.maxLength != null && actual > constraint.maxLength) {
          compliant = false;
          violations.push({
            path: constraint.path || "(root)",
            expected: constraint.maxLength,
            actual,
          });
        }
      }

      if (compliant) compliantArrays++;
    }
  }

  return {
    totalArrays,
    compliantArrays,
    complianceRate: totalArrays > 0 ? compliantArrays / totalArrays : 1,
    violations,
  };
}
