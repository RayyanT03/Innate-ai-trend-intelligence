/**
 * Schema Converter — Zod to JSON Schema
 *
 * Converts Zod v4 schemas to JSON Schema format for structured outputs mode.
 * Also creates chain-of-thought wrapped and relaxed schema variants.
 *
 * OpenAI structured outputs requirements:
 * - additionalProperties: false on all objects
 * - All properties must be in "required" array
 * - Optional fields use type: ["<type>", "null"] instead of being omitted from required
 */

import { z } from "zod";

// ---------------------------------------------------------------------------
// Zod v4 → JSON Schema conversion
// ---------------------------------------------------------------------------

/**
 * Convert a Zod v4 schema to a JSON Schema object.
 *
 * Uses Zod v4's `_zod.def` introspection API. Handles the types used in
 * our generation schemas: object, array, string, number, boolean, enum,
 * optional, nullable, url.
 */
export function zodToJsonSchema(
  schema: z.ZodType
): Record<string, unknown> {
  const def = (schema as unknown as { _zod: { def: ZodDef } })._zod.def;
  return convertDef(def);
}

/**
 * Internal Zod v4 definition shape (only the fields we use).
 *
 * In Zod v4, array constraints are stored in `checks[]._zod.def`
 * with shapes like { check: "length_equals", length: 5 },
 * { check: "min_length", minimum: 3 }, { check: "max_length", maximum: 10 }.
 *
 * Enum entries are stored as an object { dark: "dark", light: "light" },
 * not as an array.
 *
 * String URL format is accessed via the schema instance's `format` property
 * or via checks[].def.format.
 */
interface ZodDef {
  type: string;
  shape?: Record<string, z.ZodType>;
  element?: z.ZodType;
  entries?: Record<string, string> | string[];
  values?: Record<string, string> | string[];
  format?: string;
  innerType?: z.ZodType;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  checks?: any[];
}

function convertDef(def: ZodDef): Record<string, unknown> {
  switch (def.type) {
    case "string":
      return convertString(def);

    case "number":
      return { type: "number" };

    case "boolean":
      return { type: "boolean" };

    case "object":
      return convertObject(def);

    case "array":
      return convertArray(def);

    case "enum":
      return convertEnum(def);

    case "optional":
      return convertOptional(def);

    case "nullable":
      return convertNullable(def);

    case "default":
    case "catch":
    case "readonly":
      // These wrap an inner type — unwrap and recurse
      if (def.innerType) {
        return zodToJsonSchema(def.innerType);
      }
      return {};

    default:
      // Fallback for unhandled types
      return {};
  }
}

function convertString(_def: ZodDef): Record<string, unknown> {
  // Note: we intentionally omit format: "uri" even for z.string().url() fields.
  // OpenAI structured outputs rejects format: "uri" as invalid.
  // URL validation happens at Zod level after parsing.
  return { type: "string" };
}

function convertObject(def: ZodDef): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];

  if (def.shape) {
    for (const [key, value] of Object.entries(def.shape)) {
      properties[key] = zodToJsonSchema(value);
      required.push(key);
    }
  }

  return {
    type: "object",
    properties,
    required,
    additionalProperties: false,
  };
}

function convertArray(def: ZodDef): Record<string, unknown> {
  const result: Record<string, unknown> = {
    type: "array",
  };

  if (def.element) {
    result.items = zodToJsonSchema(def.element);
  }

  // Zod v4: array length constraints are in checks[]._zod.def
  // { check: "length_equals", length: N }
  // { check: "min_length", minimum: N }
  // { check: "max_length", maximum: N }
  if (def.checks) {
    for (const check of def.checks) {
      const checkDef = check._zod?.def ?? check.def;
      if (!checkDef) continue;

      if (checkDef.check === "length_equals" && checkDef.length != null) {
        result.minItems = checkDef.length;
        result.maxItems = checkDef.length;
      } else if (checkDef.check === "min_length" && checkDef.minimum != null) {
        result.minItems = checkDef.minimum;
      } else if (checkDef.check === "max_length" && checkDef.maximum != null) {
        result.maxItems = checkDef.maximum;
      }
    }
  }

  return result;
}

function convertEnum(def: ZodDef): Record<string, unknown> {
  // Zod v4: entries is an object { dark: "dark", light: "light" }, not an array
  const raw = def.entries ?? def.values ?? [];
  const values = Array.isArray(raw) ? raw : Object.values(raw);
  return {
    type: "string",
    enum: values,
  };
}

function convertOptional(def: ZodDef): Record<string, unknown> {
  if (!def.innerType) return {};

  // OpenAI structured outputs: optional → type union with null
  const inner = zodToJsonSchema(def.innerType);
  const innerType = inner.type as string | string[] | undefined;

  if (innerType && !Array.isArray(innerType)) {
    return { ...inner, type: [innerType, "null"] };
  }

  // If inner type is already an array or missing, wrap with anyOf
  return {
    anyOf: [inner, { type: "null" }],
  };
}

function convertNullable(def: ZodDef): Record<string, unknown> {
  if (!def.innerType) return {};

  // Same approach as optional — allow null
  const inner = zodToJsonSchema(def.innerType);
  const innerType = inner.type as string | string[] | undefined;

  if (innerType && !Array.isArray(innerType)) {
    return { ...inner, type: [innerType, "null"] };
  }

  return {
    anyOf: [inner, { type: "null" }],
  };
}

// ---------------------------------------------------------------------------
// Chain-of-Thought wrapper
// ---------------------------------------------------------------------------

/**
 * Wrap a JSON Schema with a `_reasoning` string property at the beginning.
 * Returns a new schema with `_reasoning` first, then all original properties.
 *
 * Only applies to object-type schemas. Non-object schemas are returned as-is.
 */
export function wrapWithCoT(
  jsonSchema: Record<string, unknown>
): Record<string, unknown> {
  if (jsonSchema.type !== "object") return { ...jsonSchema };

  const originalProperties = (jsonSchema.properties ?? {}) as Record<
    string,
    unknown
  >;
  const originalRequired = (jsonSchema.required ?? []) as string[];

  return {
    ...jsonSchema,
    properties: {
      _reasoning: {
        type: "string",
        description:
          "Step-by-step analytical reasoning before producing the structured output.",
      },
      ...originalProperties,
    },
    required: ["_reasoning", ...originalRequired],
  };
}

// ---------------------------------------------------------------------------
// Gemini-compatible schema conversion (Phase 5g)
// ---------------------------------------------------------------------------

/**
 * Convert a JSON Schema to Gemini's OpenAPI-style format.
 *
 * Gemini structured outputs requires:
 * - No `additionalProperties` field (Gemini rejects it)
 * - `propertyOrdering` array instead of relying on object key order
 * - No `minItems` / `maxItems` (Gemini ignores them, but they don't cause errors)
 * - Enum values as flat arrays
 *
 * This operates on an already-converted JSON Schema (from zodToJsonSchema).
 */
export function toGeminiSchema(
  jsonSchema: Record<string, unknown>
): Record<string, unknown> {
  return convertGeminiNode(jsonSchema) as Record<string, unknown>;
}

function convertGeminiNode(node: unknown): unknown {
  if (typeof node !== "object" || node === null) return node;
  if (Array.isArray(node)) return node.map(convertGeminiNode);

  const obj = { ...(node as Record<string, unknown>) };

  // Strip additionalProperties everywhere — Gemini rejects this field at any depth
  delete obj.additionalProperties;

  // Strip description field — Gemini sometimes chokes on description in OpenAPI schema
  // (keep it only at root level if needed)

  // For objects, add propertyOrdering from existing properties
  if (obj.type === "object" && obj.properties && typeof obj.properties === "object") {
    const props = obj.properties as Record<string, unknown>;
    obj.propertyOrdering = Object.keys(props);

    // Recurse into each property
    const convertedProps: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(props)) {
      convertedProps[key] = convertGeminiNode(value);
    }
    obj.properties = convertedProps;
  }

  // Recurse into array items — this is critical for nested objects in arrays
  if (obj.items) {
    obj.items = convertGeminiNode(obj.items);
  }

  // Handle enums: Gemini rejects empty string values in enums
  if (Array.isArray(obj.enum)) {
    const hasEmpty = (obj.enum as unknown[]).some((v) => v === "");
    if (hasEmpty) {
      // If any enum value is empty string, drop the enum constraint entirely.
      // Gemini cannot handle empty strings in enums, and the empty string typically
      // means "no value" (e.g., staggerClass: ""). Just let it be a free string.
      delete obj.enum;
    }
  }

  // Handle optional fields: Gemini uses nullable instead of type arrays
  // Convert type: ["string", "null"] → type: "string", nullable: true
  if (Array.isArray(obj.type) && obj.type.length === 2 && obj.type.includes("null")) {
    const realType = obj.type.find((t: string) => t !== "null");
    obj.type = realType;
    obj.nullable = true;
  }

  // Recurse into anyOf / oneOf / allOf
  for (const combinator of ["anyOf", "oneOf", "allOf"] as const) {
    if (Array.isArray(obj[combinator])) {
      // For Gemini, convert anyOf: [type, {type: "null"}] → nullable
      const variants = obj[combinator] as Record<string, unknown>[];
      if (variants.length === 2) {
        const nullVariant = variants.find((v) => v.type === "null");
        const realVariant = variants.find((v) => v.type !== "null");
        if (nullVariant && realVariant) {
          // Replace the anyOf with the real variant + nullable
          const converted = convertGeminiNode(realVariant) as Record<string, unknown>;
          delete obj[combinator];
          return { ...converted, nullable: true };
        }
      }
      obj[combinator] = variants.map(convertGeminiNode);
    }
  }

  return obj;
}

// ---------------------------------------------------------------------------
// Relaxed schema variant
// ---------------------------------------------------------------------------

/**
 * Create a relaxed version of a JSON Schema:
 * - Removes minItems / maxItems constraints from arrays
 * - Removes enum restrictions (replaces with plain string type)
 *
 * Operates recursively on the full schema tree.
 */
export function relaxSchema(
  jsonSchema: Record<string, unknown>
): Record<string, unknown> {
  return relaxNode(jsonSchema) as Record<string, unknown>;
}

function relaxNode(node: unknown): unknown {
  if (typeof node !== "object" || node === null) return node;
  if (Array.isArray(node)) return node.map(relaxNode);

  const obj = { ...(node as Record<string, unknown>) };

  // Remove array constraints
  if (obj.type === "array") {
    delete obj.minItems;
    delete obj.maxItems;
    if (obj.items) {
      obj.items = relaxNode(obj.items);
    }
  }

  // Remove enum restrictions — convert to plain string
  if (obj.enum !== undefined) {
    delete obj.enum;
    // Ensure type is set to string if it was an enum
    if (!obj.type) {
      obj.type = "string";
    }
  }

  // Recurse into object properties
  if (obj.properties && typeof obj.properties === "object") {
    const relaxedProps: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(
      obj.properties as Record<string, unknown>
    )) {
      relaxedProps[key] = relaxNode(value);
    }
    obj.properties = relaxedProps;
  }

  // Recurse into anyOf / oneOf / allOf
  for (const combinator of ["anyOf", "oneOf", "allOf"] as const) {
    if (Array.isArray(obj[combinator])) {
      obj[combinator] = (obj[combinator] as unknown[]).map(relaxNode);
    }
  }

  return obj;
}
