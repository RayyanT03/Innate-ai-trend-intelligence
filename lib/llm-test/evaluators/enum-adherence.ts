/**
 * Enum Adherence Evaluator
 *
 * Walks a Zod schema to discover z.enum() fields and their allowed values,
 * then checks the actual data at each path for compliance.
 */

import type { z } from "zod";
import type { EnumAdherenceMetrics } from "../types";

// ---------------------------------------------------------------------------
// Internal types
// ---------------------------------------------------------------------------

interface EnumConstraint {
  path: string;
  allowedValues: string[];
}

interface ZodInternalDef {
  type?: string;
  entries?: string[] | Record<string, string>;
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
 * Recursively walk a Zod schema and collect enum constraints.
 * Uses `schema._zod.def` for Zod v4 introspection.
 */
function collectEnumConstraints(
  schema: z.ZodType,
  currentPath: string,
): EnumConstraint[] {
  const def = (schema as ZodWithInternals)._zod?.def;
  if (!def) return [];

  const constraints: EnumConstraint[] = [];

  switch (def.type) {
    case "enum": {
      // Zod v4: entries is an object { dark: "dark", light: "light" }, not an array
      const raw = def.entries;
      const entries = raw
        ? Array.isArray(raw) ? raw : Object.values(raw) as string[]
        : undefined;
      if (entries && entries.length > 0) {
        constraints.push({ path: currentPath, allowedValues: [...entries] });
      }
      break;
    }

    case "object": {
      const shape = def.shape;
      if (shape && typeof shape === "object") {
        for (const [key, childSchema] of Object.entries(shape)) {
          const childPath = currentPath ? `${currentPath}.${key}` : key;
          constraints.push(
            ...collectEnumConstraints(childSchema as z.ZodType, childPath),
          );
        }
      }
      break;
    }

    case "array": {
      // Recurse into array element schema
      if (def.element) {
        constraints.push(
          ...collectEnumConstraints(def.element, `${currentPath}[]`),
        );
      }
      break;
    }

    case "optional":
    case "nullable":
    case "default":
    case "catch":
    case "readonly": {
      // Wrapper types: unwrap and recurse
      const inner = def.innerType ?? def.type_?.schema ?? def.schema;
      if (inner) {
        constraints.push(...collectEnumConstraints(inner, currentPath));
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
 * `[]` segments indicate array traversal -- every element is visited.
 */
function getValuesAtPath(data: unknown, path: string): unknown[] {
  if (!path) return [data];

  const segments = path.split(".");
  let current: unknown[] = [data];

  for (const seg of segments) {
    if (seg === "[]") {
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
        if (
          val != null &&
          typeof val === "object" &&
          seg in (val as Record<string, unknown>)
        ) {
          next.push((val as Record<string, unknown>)[seg]);
        }
      }
      current = next;
    }
  }

  return current;
}

/**
 * Split a path like "items[].status" into a data-access path "items"
 * and a suffix path "status", so we can iterate array elements and
 * then resolve the remaining path on each element.
 */
function splitAtArrayMarker(
  path: string,
): { before: string; after: string } | null {
  const idx = path.indexOf("[]");
  if (idx === -1) return null;

  const before = path.slice(0, idx);
  // Skip "[]" (2 chars) and an optional leading dot
  let after = path.slice(idx + 2);
  if (after.startsWith(".")) after = after.slice(1);

  return { before, after };
}

/**
 * Resolve all leaf values for a path that may contain `[]` markers,
 * expanding arrays at each level. Returns { value, resolvedPath } pairs.
 */
function resolveAllPaths(
  data: unknown,
  path: string,
  basePath: string = "",
): { value: unknown; resolvedPath: string }[] {
  const split = splitAtArrayMarker(path);

  if (!split) {
    // No array markers -- simple property access
    const values = getValuesAtPath(data, path);
    const fullPath = basePath ? `${basePath}.${path}` : path;
    return values.map((v) => ({ value: v, resolvedPath: fullPath }));
  }

  // Get the array at `before`
  const arrays = getValuesAtPath(data, split.before);
  const results: { value: unknown; resolvedPath: string }[] = [];
  const prefix = basePath
    ? split.before
      ? `${basePath}.${split.before}`
      : basePath
    : split.before;

  for (const arr of arrays) {
    if (!Array.isArray(arr)) continue;
    for (let i = 0; i < arr.length; i++) {
      const elemPath = `${prefix}[${i}]`;
      if (split.after) {
        results.push(...resolveAllPaths(arr[i], split.after, elemPath));
      } else {
        results.push({ value: arr[i], resolvedPath: elemPath });
      }
    }
  }

  return results;
}

// ---------------------------------------------------------------------------
// Public evaluator
// ---------------------------------------------------------------------------

export function evaluateEnumAdherence(
  data: unknown,
  schema: z.ZodType,
): EnumAdherenceMetrics {
  const constraints = collectEnumConstraints(schema, "");
  const violations: EnumAdherenceMetrics["violations"] = [];
  let totalEnumFields = 0;
  let compliantFields = 0;

  for (const constraint of constraints) {
    const resolved = resolveAllPaths(data, constraint.path);

    for (const { value, resolvedPath } of resolved) {
      // Skip null/undefined (optional fields that are absent)
      if (value === null || value === undefined) continue;

      totalEnumFields++;

      const strValue = String(value);
      if (constraint.allowedValues.includes(strValue)) {
        compliantFields++;
      } else {
        violations.push({
          path: resolvedPath,
          expected: constraint.allowedValues,
          actual: strValue,
        });
      }
    }
  }

  return {
    totalEnumFields,
    compliantFields,
    adherenceRate: totalEnumFields > 0 ? compliantFields / totalEnumFields : 1,
    violations,
  };
}
